import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStatus, DocumentType, PaymentMethod } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { CreateReturnDto } from './dto/return.dto.js';

/** A return never mutates the sale it came from. */
@Injectable()
export class ReturnsService {
  constructor(
    private prisma: PrismaService,
    private inventory: InventoryService,
    private audit: AuditService,
    private settings: SettingsService,
  ) {}

  private refundFactor(doc: { discount: number; items: { lineTotal: number }[] }) {
    const gross = doc.items.reduce((s, i) => s + i.lineTotal, 0);
    return doc.discount > 0 && gross > 0 ? Math.max(0, (gross - doc.discount) / gross) : 1;
  }

  /** The document's lines with sold / already-returned / still-returnable quantities — what the POS return screen is built from. */
  async returnable(documentId: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        items: { include: { product: { include: { unit: true } } } },
        customer: true,
        returns: { include: { items: true } },
      },
    });
    if (!doc) throw new NotFoundException('Sale not found');
    if (doc.type === DocumentType.DELIVERY_NOTE) {
      throw new BadRequestException('A delivery note is not a sale — open the invoice or receipt it came from');
    }
    if (doc.status !== DocumentStatus.PAID && doc.status !== DocumentStatus.INVOICED) {
      throw new BadRequestException('Only a completed sale can be returned against');
    }
    if (doc.mergedIntoId) throw new BadRequestException('This invoice is part of a merged invoice — unmerge it first');

    const returnedByItem = new Map<string, number>();
    for (const ret of doc.returns) {
      for (const line of ret.items) {
        returnedByItem.set(line.documentItemId, (returnedByItem.get(line.documentItemId) || 0) + line.qty);
      }
    }

    return {
      id: doc.id,
      type: doc.type,
      status: doc.status,
      receiptNumber: doc.receiptNumber,
      invoiceNumber: doc.invoiceNumber,
      paymentMethod: doc.paymentMethod,
      customerId: doc.customerId,
      customerLabel: doc.customer?.businessName || doc.customer?.name || doc.customerName || 'Walk-in customer',
      createdAt: doc.createdAt,
      total: doc.total,
      // Share of a line's price actually paid once the whole-bill discount is spread over the lines.
      refundFactor: this.refundFactor(doc),
      items: doc.items.map((item) => {
        const returned = returnedByItem.get(item.id) || 0;
        return {
          documentItemId: item.id,
          productId: item.productId,
          description: item.description,
          unit: item.product?.unit?.symbol ?? null,
          unitPrice: item.unitPrice,
          qtySold: item.qty,
          qtyReturned: returned,
          qtyReturnable: Math.max(0, item.qty - returned),
          // Returns always come back to the shop, even goods that were supplied from elsewhere:
          // there is no way to know whether a supplier's driver took them back, so the shop's shelf
          // is the single place a return lands.
          qtyRestockable: Math.max(0, item.qty - returned),
        };
      }),
      returns: doc.returns.map((r) => ({
        id: r.id,
        returnNumber: r.returnNumber,
        total: r.total,
        refundMethod: r.refundMethod,
        createdAt: r.createdAt,
        itemCount: r.items.length,
      })),
    };
  }

  async create(documentId: string, actorId: string, input: CreateReturnDto) {
    const snapshot = await this.returnable(documentId);

    const lines = (input.items || []).filter((line) => line.qty > 0);
    if (lines.length === 0) throw new BadRequestException('Select at least one item to return');

    const byItemId = new Map(snapshot.items.map((i) => [i.documentItemId, i]));
    // Guard the sum, not each line on its own — the same document line can only be listed once, and
    // never beyond what is still returnable.
    const requested = new Map<string, number>();
    for (const line of lines) {
      const item = byItemId.get(line.documentItemId);
      if (!item) throw new BadRequestException('That item is not part of this sale');
      requested.set(line.documentItemId, (requested.get(line.documentItemId) || 0) + line.qty);
    }
    for (const [documentItemId, qty] of requested) {
      const item = byItemId.get(documentItemId)!;
      if (qty > item.qtyReturnable + 0.0001) {
        throw new BadRequestException(
          `${item.description}: only ${item.qtyReturnable} of ${item.qtySold} can still be returned`,
        );
      }
    }

    const returnLines = [...requested.entries()].map(([documentItemId, qty]) => {
      const item = byItemId.get(documentItemId)!;
      return {
        documentItemId,
        productId: item.productId,
        description: item.description,
        qty,
        restockedQty: item.productId ? Math.min(qty, item.qtyRestockable) : 0,
        unitPrice: item.unitPrice,
        lineTotal: Math.round(qty * item.unitPrice * snapshot.refundFactor),
      };
    });
    const total = returnLines.reduce((sum, l) => sum + l.lineTotal, 0);

    // Refunded by the route the sale was paid; a mixed (or older account) sale has no single way back, so cash unless told.
    const paidBy = snapshot.paymentMethod === PaymentMethod.CASH || snapshot.paymentMethod === PaymentMethod.MPESA ? (snapshot.paymentMethod as PaymentMethod) : null;
    const refundMethod = (input.refundMethod as PaymentMethod) ?? paidBy ?? PaymentMethod.CASH;

    const created = await this.prisma.$transaction(async (tx) => {
      const returnNumber = await this.settings.nextNumber('RETURN', tx);
      const record = await tx.return.create({
        data: {
          returnNumber,
          documentId,
          total,
          refundMethod,
          reason: input.reason,
          createdById: actorId,
          items: { create: returnLines },
        },
        include: { items: true },
      });

      for (const line of returnLines) {
        if (!line.productId || line.restockedQty <= 0) continue;
        await this.inventory.restock(line.productId, line.restockedQty, actorId, `Return ${returnNumber}`, tx);
      }

      return record;
    });

    await this.audit.log({
      actorId,
      action: 'documents.return_created',
      entityType: 'Document',
      entityId: documentId,
      metadata: { returnNumber: created.returnNumber, total, itemCount: returnLines.length, refundMethod },
    });

    return created;
  }

  findOne(id: string) {
    return this.prisma.return.findUnique({
      where: { id },
      include: { items: true, document: { include: { customer: true } }, createdBy: { select: { name: true } } },
    });
  }

  list(limit = 50) {
    return this.prisma.return.findMany({
      include: { items: true, document: { select: { id: true, receiptNumber: true, invoiceNumber: true } }, createdBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}