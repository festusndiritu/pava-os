import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { FollowUpReminderService } from '../notifications/follow-up-reminder.service.js';
import { AddInteractionDto, CreateLeadDto, SetFollowUpDto, UpdateLeadDto } from './dto/lead.dto.js';

const byAuthor = { createdBy: { select: { name: true } } };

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

  // Everyone with Leads access sees every lead. Each row carries its latest touch for the list.
  findAll(params: { status?: 'active' | 'archived' | 'all' } = {}) {
    const { status = 'active' } = params;
    return this.prisma.lead.findMany({
      where: status === 'all' ? {} : { active: status !== 'archived' },
      orderBy: [{ followUpAt: { sort: 'asc', nulls: 'last' } }, { lastContactAt: 'asc' }],
      include: {
        assignedTo: { select: { id: true, name: true } },
        interactions: { orderBy: { createdAt: 'desc' }, take: 1, include: byAuthor },
      },
    });
  }

  async findOne(id: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id },
      include: {
        ...byAuthor,
        assignedTo: { select: { id: true, name: true } },
        convertedCustomer: true,
        interactions: { orderBy: { createdAt: 'desc' }, include: byAuthor },
      },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    return lead;
  }

  async create(createdById: string, data: CreateLeadDto) {
    const { note, touchType, followUpAt, followUpHint, ...rest } = data;
    const text = note?.trim();
    const id = await this.prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          ...rest,
          followUpAt: followUpAt ? new Date(followUpAt) : undefined,
          followUpHint: followUpAt ? followUpHint : undefined,
          createdById,
        },
      });
      if (text) await tx.leadInteraction.create({ data: { leadId: lead.id, type: touchType ?? 'VISIT', note: text, createdById } });
      return lead.id;
    });
    this.noteFollowUp(followUpAt);
    return this.findOne(id);
  }

  async update(id: string, data: UpdateLeadDto) {
    await this.prisma.lead.update({ where: { id }, data });
    return this.findOne(id);
  }

  // Logs a touch (visit, call, WhatsApp, prices sent). Optionally moves the next follow-up in the
  // same step, and brings a dormant lead back to life.
  async addInteraction(id: string, userId: string, dto: AddInteractionDto) {
    const lead = await this.findOne(id);
    const { type, note, changeFollowUp, followUpAt, followUpHint } = dto;
    const setsDate = changeFollowUp && followUpAt;
    await this.prisma.$transaction([
      this.prisma.leadInteraction.create({ data: { leadId: id, type, note: note?.trim() || undefined, createdById: userId } }),
      this.prisma.lead.update({
        where: { id },
        data: {
          lastContactAt: new Date(),
          ...(lead.status === 'DORMANT' ? { status: 'PROSPECT' as const } : {}),
          ...(changeFollowUp ? { followUpAt: followUpAt ? new Date(followUpAt) : null, followUpHint: followUpAt ? (followUpHint ?? 'DATE') : null } : {}),
        },
      }),
    ]);
    if (setsDate) this.noteFollowUp(followUpAt);
    return this.findOne(id);
  }

  async setFollowUp(id: string, dto: SetFollowUpDto) {
    const lead = await this.findOne(id);
    const { followUpAt } = dto;
    await this.prisma.lead.update({
      where: { id },
      data: {
        followUpAt: followUpAt ? new Date(followUpAt) : null,
        followUpHint: followUpAt ? (dto.followUpHint ?? 'DATE') : null,
        ...(followUpAt && lead.status === 'DORMANT' ? { status: 'PROSPECT' as const } : {}),
      },
    });
    this.noteFollowUp(followUpAt);
    return this.findOne(id);
  }

  async setStatus(id: string, status: 'PROSPECT' | 'DORMANT') {
    const lead = await this.findOne(id);
    // A customer stays a customer; dormant/active only applies to people who haven't bought.
    if (lead.status === 'CUSTOMER') throw new BadRequestException('This lead is already a customer');
    await this.prisma.lead.update({ where: { id }, data: { status } });
    return this.findOne(id);
  }

  async removeInteraction(id: string, interactionId: string, actor: { id: string; role?: string }) {
    const entry = await this.prisma.leadInteraction.findFirst({ where: { id: interactionId, leadId: id } });
    if (!entry) throw new NotFoundException('Entry not found');
    if (entry.createdById !== actor.id && actor.role !== 'ADMIN') throw new ForbiddenException('You can only remove your own entries');
    await this.prisma.leadInteraction.delete({ where: { id: interactionId } });
    return this.findOne(id);
  }

  // A lead that bought becomes a customer record; the lead and its history stay.
  async convertToCustomer(id: string, actorId: string) {
    const lead = await this.findOne(id);
    if (lead.convertedCustomerId) {
      throw new BadRequestException('This lead has already been converted');
    }

    const customer = await this.prisma.customer.create({
      data: { name: lead.company || lead.name, businessName: lead.company ? lead.name : undefined, phone: lead.phone, notes: lead.location ? `Location: ${lead.location}` : undefined },
    });

    await this.prisma.$transaction([
      this.prisma.lead.update({ where: { id }, data: { status: 'CUSTOMER', convertedCustomerId: customer.id } }),
      this.prisma.leadInteraction.create({ data: { leadId: id, type: 'OTHER', note: 'Became a customer', createdById: actorId } }),
    ]);

    await this.audit.log({ actorId, action: 'lead.converted', entityType: 'Lead', entityId: id, metadata: { customerId: customer.id } });

    return { lead: await this.findOne(id), customer };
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
  // below), and only once nothing references it. Its log goes with it.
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
