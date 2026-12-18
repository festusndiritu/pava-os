import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { FollowUpReminderService } from '../notifications/follow-up-reminder.service.js';

interface LeadInput {
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  location?: string;
  source?: string;
  stage?: string;
  expectedValue?: number;
  notes?: string;
  followUpAt?: string | null;
  assignedToId?: string;
}

@Injectable()
export class LeadsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private followUps: FollowUpReminderService,
  ) {}

  // The daily summary no longer polls, so a follow-up set for today after the summary hour asks for
  // a (debounced) check instead of waiting for the next day.
  private noteFollowUp(followUpAt?: string | null) {
    if (followUpAt && new Date(followUpAt).getTime() < Date.now() + 86_400_000) this.followUps.requestCheck();
  }

  findAll(params: { stage?: string; assignedToId?: string; status?: 'active' | 'archived' | 'all' } = {}) {
    const { status = 'active' } = params;
    return this.prisma.lead.findMany({
      where: {
        ...(status === 'all' ? {} : { active: status === 'archived' ? false : true }),
        ...(params.stage ? { stage: params.stage as any } : {}),
        ...(params.assignedToId ? { assignedToId: params.assignedToId } : {}),
      },
      orderBy: [{ followUpAt: 'asc' }, { createdAt: 'desc' }],
      include: { createdBy: { select: { name: true } }, assignedTo: { select: { id: true, name: true } } },
    });
  }

  async findOne(id: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id },
      include: { createdBy: { select: { name: true } }, assignedTo: { select: { id: true, name: true } }, convertedCustomer: true },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async create(createdById: string, data: LeadInput) {
    const { followUpAt, ...rest } = data;
    const lead = await this.prisma.lead.create({
      data: { ...rest, followUpAt: followUpAt ? new Date(followUpAt) : undefined, createdById } as any,
    });
    this.noteFollowUp(followUpAt);
    return lead;
  }

  async update(id: string, data: Partial<LeadInput>) {
    const { followUpAt, ...rest } = data;
    const lead = await this.prisma.lead.update({
      where: { id },
      data: { ...rest, ...(followUpAt === null ? { followUpAt: null } : followUpAt ? { followUpAt: new Date(followUpAt) } : {}) } as any,
    });
    this.noteFollowUp(followUpAt);
    return lead;
  }

  // Closes the loop brief §31 describes: Lead -> Quote -> Customer -> Sale.
  async convertToCustomer(id: string, actorId: string) {
    const lead = await this.findOne(id);
    if (lead.convertedCustomerId) {
      throw new BadRequestException('This lead has already been converted');
    }

    const customer = await this.prisma.customer.create({
      data: { name: lead.company || lead.name, businessName: lead.company ? lead.name : undefined, phone: lead.phone, notes: lead.location ? `Location: ${lead.location}` : undefined },
    });

    const updated = await this.prisma.lead.update({
      where: { id },
      data: { stage: 'WON', convertedCustomerId: customer.id },
    });

    await this.audit.log({ actorId, action: 'lead.converted', entityType: 'Lead', entityId: id, metadata: { customerId: customer.id } });

    return { lead: updated, customer };
  }

  // Soft delete — same convention as Customer/Product.
  async archive(id: string, actorId: string) {
    const lead = await this.findOne(id);
    const updated = await this.prisma.lead.update({ where: { id }, data: { active: false } });
    await this.audit.log({ actorId, action: 'lead.archived', entityType: 'Lead', entityId: id, metadata: { name: lead.name } });
    return updated;
  }

  async restore(id: string, actorId: string) {
    const updated = await this.prisma.lead.update({ where: { id }, data: { active: true } });
    await this.audit.log({ actorId, action: 'lead.restored', entityType: 'Lead', entityId: id, metadata: {} });
    return updated;
  }

  // Permanent — only ever called on an already-archived lead (enforced by the controller/guard
  // below), and only once nothing references it.
  async hardDelete(id: string, actorId: string) {
    const lead = await this.findOne(id);
    if (lead.active) throw new BadRequestException('Archive this lead before deleting it permanently');
    if (lead.convertedCustomerId) {
      throw new BadRequestException('This lead was converted to a customer and cannot be permanently deleted');
    }
    await this.prisma.lead.delete({ where: { id } });
    await this.audit.log({ actorId, action: 'lead.deleted_permanently', entityType: 'Lead', entityId: id, metadata: { name: lead.name } });
    return { deleted: true };
  }
}
