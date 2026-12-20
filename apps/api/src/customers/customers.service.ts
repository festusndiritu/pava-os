import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LedgerEntryType, Role } from '../../generated/prisma/client.js';
import { normalizePhoneSearch } from '../common/validation/phone.validator.js';
import { nullsLast, parseSort, type SortDir } from '../common/paging.js';

interface CustomerInput {
  name: string;
  businessName?: string;
  phone?: string;
  altPhone?: string;
  kraPin?: string;
  notes?: string;
}

// What a table header can sort customers by (`field:dir`, see parseSort).
const SORT_FIELDS: Record<string, (dir: SortDir) => object> = {
  name: (d) => ({ name: d }),
  phone: (d) => ({ phone: nullsLast(d) }),
};

function orderByFor(raw?: string): any[] {
  const sort = parseSort(raw);
  const make = sort && SORT_FIELDS[sort.field];
  return [...(make && sort ? [make(sort.dir)] : []), ...(sort?.field === 'name' && make ? [] : [{ name: 'asc' }]), { id: 'asc' }];
}

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async findAll(params: Parameters<CustomersService['findPage']>[0] = {}) {
    return (await this.findPage(params)).rows;
  }

  async findPage(params: { search?: string; status?: 'active' | 'archived' | 'all'; sort?: string; limit?: number; offset?: number } = {}) {
    const { search, status = 'active', sort, limit, offset } = params;
    const where = {
      ...(status === 'all' ? {} : { active: status === 'archived' ? false : true }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { businessName: { contains: search, mode: 'insensitive' as const } },
              { kraPin: { contains: search, mode: 'insensitive' as const } },
              { phone: { contains: normalizePhoneSearch(search) } },
            ],
          }
        : {}),
    };
    const [rows, counted] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: orderByFor(sort),
        ...(limit ? { take: limit, skip: offset ?? 0 } : {}),
      }),
      limit ? this.prisma.customer.count({ where }) : Promise.resolve(null),
    ]);
    return { rows, total: counted ?? rows.length };
  }

  async findOne(id: string) {
    const customer = await this.prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  create(data: CustomerInput) {
    return this.prisma.customer.create({ data });
  }

  update(id: string, data: Partial<CustomerInput>) {
    return this.prisma.customer.update({ where: { id }, data });
  }

  // Soft delete — a customer's documents and ledger entries reference them by id, so removing the
  // row would either cascade-destroy real sales history or fail the foreign key.
  async archive(id: string, actorId: string) {
    const customer = await this.findOne(id);
    const updated = await this.prisma.customer.update({ where: { id }, data: { active: false } });
    await this.audit.log({
      actorId,
      action: 'customer.archived',
      entityType: 'Customer',
      entityId: id,
      metadata: { name: customer.businessName || customer.name, hadBalance: customer.creditBalance },
    });
    return updated;
  }

  async restore(id: string, actorId: string) {
    const updated = await this.prisma.customer.update({ where: { id }, data: { active: true } });
    await this.audit.log({ actorId, action: 'customer.restored', entityType: 'Customer', entityId: id, metadata: {} });
    return updated;
  }

  // Permanent — only once archived, and only once nothing real would be lost: any document raised
  // for this customer, any ledger entry (a payment, an opening balance, a write-off), or any lead
  // that converted into it.
  async hardDelete(id: string, actorId: string) {
    const customer = await this.findOne(id);
    if (customer.active) throw new BadRequestException('Archive this customer before deleting it permanently');
    const [documentCount, ledgerCount, convertedLeadCount] = await Promise.all([
      this.prisma.document.count({ where: { customerId: id } }),
      this.prisma.customerLedgerEntry.count({ where: { customerId: id } }),
      this.prisma.lead.count({ where: { convertedCustomerId: id } }),
    ]);
    if (documentCount > 0 || ledgerCount > 0 || convertedLeadCount > 0) {
      throw new BadRequestException(
        'This customer has sales, ledger, or lead history and cannot be permanently deleted',
      );
    }
    await this.prisma.customer.delete({ where: { id } });
    await this.audit.log({
      actorId,
      action: 'customer.deleted_permanently',
      entityType: 'Customer',
      entityId: id,
      metadata: { name: customer.businessName || customer.name },
    });
    return { deleted: true };
  }

  ledger(customerId: string) {
    return this.prisma.customerLedgerEntry.findMany({
      where: { customerId },
      include: { createdBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Customers no longer have an account with the shop, but an old balance (owed or held) may still sit
  // on a few of them from before. This is the one way to close it: admin only, with a note, written to
  // the ledger so the history still adds up to zero, and to the audit log.
  async clearOldBalance(customerId: string, note: string, actorId: string, actorRole: Role) {
    if (actorRole !== Role.ADMIN) throw new ForbiddenException('Only an admin can clear an old balance');
    const customer = await this.findOne(customerId);
    const balance = customer.creditBalance;
    if (balance === 0) throw new BadRequestException('This customer has no old balance to clear');

    const entry = await this.prisma.$transaction(async (tx) => {
      // Only goes through if the balance is still what was seen, so two clicks can't clear it twice.
      const moved = await tx.customer.updateMany({ where: { id: customerId, creditBalance: balance }, data: { creditBalance: 0 } });
      if (moved.count === 0) throw new BadRequestException('This balance just changed — reopen the customer and try again');
      return tx.customerLedgerEntry.create({
        data: { customerId, type: LedgerEntryType.ADJUSTMENT, amount: -balance, note: `Old balance cleared — ${note.trim()}`, createdById: actorId },
      });
    });
    await this.audit.log({
      actorId,
      action: 'customer.old_balance_cleared',
      entityType: 'Customer',
      entityId: customerId,
      metadata: { balance, note },
    });
    return entry;
  }
}
