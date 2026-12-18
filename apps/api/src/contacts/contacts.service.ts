import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { normalizePhoneSearch } from '../common/validation/phone.validator.js';
import { nullsLast, parseSort, type SortDir } from '../common/paging.js';

interface ContactInput {
  name: string;
  company?: string;
  roleIds?: string[];
  phone?: string;
  altPhone?: string;
  notes?: string;
}

// What a table header can sort contacts by (`field:dir`, see parseSort).
const SORT_FIELDS: Record<string, (dir: SortDir) => object> = {
  name: (d) => ({ name: d }),
  company: (d) => ({ company: nullsLast(d) }),
  phone: (d) => ({ phone: nullsLast(d) }),
};

function orderByFor(raw?: string): any[] {
  const sort = parseSort(raw);
  const make = sort && SORT_FIELDS[sort.field];
  return [...(make && sort ? [make(sort.dir)] : []), ...(sort?.field === 'name' && make ? [] : [{ name: 'asc' }]), { id: 'asc' }];
}

@Injectable()
export class ContactsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async findAll(search?: string, status: 'active' | 'archived' | 'all' = 'active', paging: { sort?: string; limit?: number; offset?: number; roleId?: string } = {}) {
    return (await this.findPage(search, status, paging)).rows;
  }

  async findPage(search?: string, status: 'active' | 'archived' | 'all' = 'active', paging: { sort?: string; limit?: number; offset?: number; roleId?: string } = {}) {
    const where = {
      ...(status === 'all' ? {} : { active: status === 'archived' ? false : true }),
      ...(paging.roleId ? { roles: { some: { id: paging.roleId } } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { company: { contains: search, mode: 'insensitive' as const } },
              { roles: { some: { name: { contains: search, mode: 'insensitive' as const } } } },
              { phone: { contains: normalizePhoneSearch(search) } },
            ],
          }
        : {}),
    };
    const [rows, counted] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        include: { roles: { orderBy: { name: 'asc' as const } } },
        orderBy: orderByFor(paging.sort),
        ...(paging.limit ? { take: paging.limit, skip: paging.offset ?? 0 } : {}),
      }),
      paging.limit ? this.prisma.contact.count({ where }) : Promise.resolve(null),
    ]);
    return { rows, total: counted ?? rows.length };
  }

  async findOne(id: string) {
    const contact = await this.prisma.contact.findUnique({ where: { id }, include: { roles: { orderBy: { name: 'asc' } } } });
    if (!contact) throw new NotFoundException('Contact not found');
    return contact;
  }

  create(createdById: string, data: ContactInput) {
    const { roleIds, ...rest } = data;
    return this.prisma.contact.create({
      data: { ...rest, createdById, ...(roleIds ? { roles: { connect: roleIds.map((id) => ({ id })) } } : {}) },
      include: { roles: true },
    });
  }

  update(id: string, data: Partial<ContactInput>) {
    const { roleIds, ...rest } = data;
    return this.prisma.contact.update({
      where: { id },
      data: { ...rest, ...(roleIds ? { roles: { set: roleIds.map((rid) => ({ id: rid })) } } : {}) },
      include: { roles: true },
    });
  }

  // --- The editable list of roles ---------------------------------------------------------------
  listRoles() {
    return this.prisma.contactRole.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, _count: { select: { contacts: { where: { active: true } } } } },
    });
  }

  private async assertRoleNameFree(name: string, exceptId?: string) {
    const clash = await this.prisma.contactRole.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw new BadRequestException(`There is already a role called "${clash.name}"`);
  }

  async createRole(name: string) {
    const trimmed = name.trim();
    if (!trimmed) throw new BadRequestException('Give the role a name');
    await this.assertRoleNameFree(trimmed);
    return this.prisma.contactRole.create({ data: { name: trimmed } });
  }

  async renameRole(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) throw new BadRequestException('Give the role a name');
    const role = await this.prisma.contactRole.findUnique({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    await this.assertRoleNameFree(trimmed, id);
    return this.prisma.contactRole.update({ where: { id }, data: { name: trimmed } });
  }

  // Deleting a role only takes it off the contacts that had it; the contacts stay.
  async deleteRole(id: string) {
    const role = await this.prisma.contactRole.findUnique({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    await this.prisma.contactRole.delete({ where: { id } });
    return { deleted: true };
  }

  async archive(id: string, actorId: string) {
    const contact = await this.findOne(id);
    const updated = await this.prisma.contact.update({ where: { id }, data: { active: false } });
    await this.audit.log({ actorId, action: 'contact.archived', entityType: 'Contact', entityId: id, metadata: { name: contact.name } });
    return updated;
  }

  async restore(id: string, actorId: string) {
    const updated = await this.prisma.contact.update({ where: { id }, data: { active: true } });
    await this.audit.log({ actorId, action: 'contact.restored', entityType: 'Contact', entityId: id, metadata: {} });
    return updated;
  }

  // Permanent — a Contact is a phone-book entry with nothing keyed off it (no document, ledger or
  // FK anywhere references one), so once archived there's no dependent data to check before
  // removing it for good.
  async hardDelete(id: string, actorId: string) {
    const contact = await this.findOne(id);
    if (contact.active) throw new BadRequestException('Archive this contact before deleting it permanently');
    await this.prisma.contact.delete({ where: { id } });
    await this.audit.log({ actorId, action: 'contact.deleted_permanently', entityType: 'Contact', entityId: id, metadata: { name: contact.name } });
    return { deleted: true };
  }
}
