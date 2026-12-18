import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStatus, DocumentType, Role, TransportMode } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { lineLabel } from './line-label.js';
import { DocumentsService } from './documents.service.js';
import type { CreatePosSaleDto } from './dto/pos-sale.dto.js';
import { settlePayments } from './payments.js';

/** The POS till: checkout (including offline sales synced later) and held (suspended) orders. */
@Injectable()
export class PosSalesService {
  constructor(
    private prisma: PrismaService,
    private inventory: InventoryService,
    private audit: AuditService,
    private settings: SettingsService,
    private documents: DocumentsService,
  ) {}

  private async findPosSaleByClientId(clientId: string) {
    return this.prisma.document.findUnique({
      where: { clientId },
      include: { items: { include: { product: true } }, payments: true, customer: true, createdBy: { select: { name: true } } },
    });
  }

  // The device clock is only trusted within sensible bounds, so a wrong clock can't back-date or post-date
  // a sale far from when it was really rung up.
  private validOccurredAt(raw?: string): Date {
    const at = raw ? new Date(raw) : new Date();
    const now = Date.now();
    if (Number.isNaN(at.getTime())) return new Date();
    if (at.getTime() > now + 5 * 60_000) return new Date(now);
    if (at.getTime() < now - 30 * 86_400_000) throw new BadRequestException('This offline sale is more than 30 days old; check it with an admin before recording it');
    return at;
  }

  // The POS checkout path (brief §14-17, §27, §59).
  async posSale(actorId: string, actorRole: Role, input: CreatePosSaleDto) {
    // A sale rung up offline arrives with the device's own id. If that sale is already recorded (a retry, a
    // double tap, a connection that dropped after the server committed), hand back the existing one.
    const offline = !!input.offline;
    if (offline && !input.clientId) throw new BadRequestException('An offline sale needs its clientId');
    if (input.clientId) {
      const already = await this.findPosSaleByClientId(input.clientId);
      if (already) return already;
    }
    const occurredAt = offline ? this.validOccurredAt(input.occurredAt) : undefined;

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds } }, include: { brand: true } });
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const id of productIds) {
      if (!productMap.has(id)) throw new NotFoundException(`Product ${id} not found`);
    }

    // --- Discount limit (brief §24 — enforced here, never trusted from the frontend) ---
    const actor = actorRole !== Role.ADMIN ? await this.prisma.user.findUnique({ where: { id: actorId } }) : null;

    // An offline sale has already happened: the goods left the shop. It is recorded even if the shelf count
    // has since moved, and any shortfall is flagged in the audit log (document.stock_override_used) for review.
    const allowNegative = offline;
    // Only the part leaving the shop's own stock has to be on the shelf.
    const fulfilment = this.documents.resolveFulfilment(
      input.items.map((i) => ({ productId: i.productId, qty: i.qty, description: productMap.get(i.productId) ? lineLabel(productMap.get(i.productId)!) : undefined })),
      input.items,
    );
    if (!allowNegative) {
      const missing = await this.documents.findShortfalls(input.items.map((i, idx) => ({ productId: i.productId, qty: fulfilment[idx].stockQty ?? i.qty })));
      if (missing.length > 0) throw this.documents.insufficientStock(missing);
    }

    // --- Customer --- The till settles in full, by M-Pesa Paybill or cash.
    const balanceCollected = input.balanceCollected ?? 0;
    if (input.customerId) {
      const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
      if (!customer) throw new NotFoundException('Customer not found');
      if (balanceCollected > customer.creditBalance) {
        throw new BadRequestException(`This customer owes KSh ${Math.max(0, customer.creditBalance)}, which is less than the KSh ${balanceCollected} being added to this sale`);
      }
    } else if (balanceCollected > 0) {
      throw new BadRequestException('Select a customer to add their earlier balance');
    }

    // --- Per-line pricing: negotiated price -> (+transport if folded) -> commercial rounding
    // (brief §14-17, §59) --
    const businessSettings = await this.settings.get();
    const roundingIncrement = input.roundingIncrement || businessSettings.roundingIncrement;
    const {
      lines: computedLines,
      subtotalAtNegotiatedPrice: subtotal,
      subtotalAtListPrice,
      impliedDiscountTotal,
      roundingAdjustmentTotal,
      total: totalBeforeDiscount,
      transportMode,
    } = this.documents.priceDocumentLines(
      input.items,
      productMap,
      {
        amount: input.transportAmount || 0,
        fold: input.foldTransportIntoPrices !== false,
        allocation: input.transportAllocation,
        applyTo: input.transportApplyTo,
        manualAllocations: input.manualAllocations,
      },
      roundingIncrement,
    );

    const { total, discount } = this.documents.applyTotalDiscount(
      { total: totalBeforeDiscount, subtotalAtListPrice, impliedDiscountTotal },
      input.discount,
      actorRole,
      actor,
    );

    const saleShortfalls: { productId: string; name: string; shortfall: number }[] = [];
    if (input.settleLater && input.creditApplied) {
      throw new BadRequestException('Credit can’t be used on a pay-later sale — settle it from the invoice instead');
    }
    if (balanceCollected > 0 && input.settleLater) {
      throw new BadRequestException('An earlier balance can’t be added to a pay-later sale — collect it when the sale is paid');
    }
    if (input.leaveBalance && input.settleLater) {
      throw new BadRequestException('A pay-later sale is already left unpaid — leave a balance only when part of it was paid');
    }
    if (balanceCollected > 0 && input.creditApplied) {
      throw new BadRequestException('A customer who owes money has no credit to spend');
    }
    // What the customer hands over covers the bill and the earlier balance together; only the bill
    // is a sale.
    const settled = input.settleLater
      ? null
      : settlePayments(total + balanceCollected, input.payments, input.paymentMethod, input.changeAction, !!input.customerId, input.creditApplied, !!input.leaveBalance);
    const balanceLeft = settled?.shortfall ?? 0;
    const settleLater = !!input.settleLater;
    const type = settleLater ? DocumentType.INVOICE : DocumentType.RECEIPT;
    const status = settleLater ? DocumentStatus.INVOICED : DocumentStatus.PAID;
    const now = occurredAt ?? new Date();

    let doc;
    try {
      doc = await this.prisma.$transaction(async (tx) => {
      const number = settleLater ? await this.settings.nextNumber('INVOICE', tx) : await this.settings.nextNumber('RECEIPT', tx);

      const created = await tx.document.create({
        data: {
          ...(input.clientId ? { clientId: input.clientId } : {}),
          ...(offline ? { offlineNumber: input.offlineNumber, createdAt: now } : {}),
          type,
          status,
          customerId: input.customerId,
          customerName: input.customerName,
          createdById: actorId,
          transportMode,
          transportAmount: input.transportAmount || 0,
          roundingAdjustment: roundingAdjustmentTotal,
          paymentMethod: settled ? settled.paymentMethod : null,
          changeGiven: settled?.changeGiven ?? 0,
          changeToCredit: settled?.changeToCredit ?? 0,
          creditApplied: settled?.creditApplied ?? 0,
          balanceCollected,
          balanceLeft,
          payments: settled ? { create: settled.rows } : undefined,
          subtotal,
          discount,
          total,
          notes: input.notes,
          invoicedAt: settleLater ? now : undefined,
          paidAt: settleLater ? undefined : now,
          invoiceNumber: settleLater ? number : undefined,
          receiptNumber: settleLater ? undefined : number,
          items: { create: computedLines.map((l, i) => ({ ...l, stockQty: fulfilment[i].stockQty, supplierSource: fulfilment[i].supplierSource })) },
        },
      });

      // Consume real stock, oldest cost lot first — inside this same transaction.
      for (const [idx, line] of computedLines.entries()) {
        const fromShop = fulfilment[idx].stockQty ?? 0;
        if (!line.productId || fromShop <= 0) continue;
        const { shortfall } = await this.inventory.consumeFifo(line.productId, fromShop, 'SALE', actorId, `Sale ${created.id}`, allowNegative, tx);
        if (shortfall > 0) {
          saleShortfalls.push({ productId: line.productId, name: line.description, shortfall });
        }
      }

      if (settled && input.customerId) {
        await this.documents.spendCredit(tx, input.customerId, settled.creditApplied, created.id, actorId);
        await this.documents.depositChange(tx, input.customerId, settled.changeToCredit, created.id, actorId, settled.surplusDetail);
        await this.documents.collectBalance(tx, input.customerId, balanceCollected, created.id, actorId);
        await this.documents.leaveOwing(tx, input.customerId, balanceLeft, created.id, actorId);
      }

      if (input.suspendedFromId) {
        const held = await tx.document.findUnique({ where: { id: input.suspendedFromId } });
        if (held && held.status === DocumentStatus.SUSPENDED) {
          await tx.documentItem.deleteMany({ where: { documentId: held.id } });
          await tx.document.delete({ where: { id: held.id } });
        }
      }

      return tx.document.findUnique({
        where: { id: created.id },
        include: { items: { include: { product: true } }, payments: true, customer: true, createdBy: { select: { name: true } } },
      });
      });
    } catch (err) {
      // Two syncs of the same sale racing each other: the second one finds the first's record.
      if (input.clientId && (err as { code?: string })?.code === 'P2002') {
        const existing = await this.findPosSaleByClientId(input.clientId!);
        if (existing) return existing;
      }
      throw err;
    }

    await this.audit.log({
      actorId,
      action: 'documents.pos_sale',
      entityType: 'Document',
      entityId: doc!.id,
      metadata: {
        total,
        paymentMethod: settled ? settled.paymentMethod : 'SETTLE_LATER',
        payments: settled?.rows,
        changeGiven: settled?.changeGiven,
        changeToCredit: settled?.changeToCredit,
        creditApplied: settled?.creditApplied,
        balanceCollected: balanceCollected || undefined,
        balanceLeft: balanceLeft || undefined,
        itemCount: input.items.length,
        ...(input.clientId ? { clientId: input.clientId } : {}),
        ...(offline
          ? {
              source: 'offline',
              offlineNumber: input.offlineNumber,
              occurredAt: occurredAt?.toISOString(),
              syncedAt: new Date().toISOString(),
              // Printed at the till while offline vs what the server worked out; a difference is worth a look.
              clientTotal: input.clientTotal,
              totalDiffersFromReceipt: input.clientTotal !== undefined && input.clientTotal !== total ? true : undefined,
            }
          : {}),
      },
    });

    if (saleShortfalls.length > 0) {
      await this.audit.log({
        actorId,
        action: 'document.stock_override_used',
        entityType: 'Document',
        entityId: doc!.id,
        metadata: { shortfalls: saleShortfalls },
      });
    }

    await this.documents.auditExternalSupply(actorId, doc!.id, computedLines, fulfilment);

    return doc;
  }

  // --- Suspended (parked) POS orders ------------------------------------- Reuses the existing
  // Document record rather than a parallel order table: same items, same customer, same transport
  // figure.
  async suspendOrder(
    actorId: string,
    input: {
      customerId?: string;
      customerName?: string;
      label?: string;
      items: { productId: string; qty: number; unitPrice: number }[];
      transportAmount?: number;
      foldTransportIntoPrices?: boolean;
    },
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException('There is nothing to hold');
    }

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds } }, include: { brand: true } });
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const id of productIds) {
      if (!productMap.has(id)) throw new NotFoundException(`Product ${id} not found`);
    }

    const transportAmount = input.transportAmount || 0;
    const doc = await this.prisma.document.create({
      data: {
        type: DocumentType.QUOTE,
        status: DocumentStatus.SUSPENDED,
        customerId: input.customerId,
        customerName: input.customerName,
        createdById: actorId,
        // Only the amount and whether it folds survive a suspend; the precise per-line allocation
        // is recalculated at checkout anyway.
        transportMode: transportAmount > 0 ? (input.foldTransportIntoPrices === false ? TransportMode.ITEMIZED : TransportMode.DISTRIBUTED) : TransportMode.NONE,
        transportAmount,
        subtotal: input.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0),
        total: input.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0) + transportAmount,
        notes: input.label,
        items: {
          create: input.items.map((i) => {
            const product = productMap.get(i.productId)!;
            return {
              productId: i.productId,
              description: lineLabel(product),
              qty: i.qty,
              basePrice: product.basePrice,
              unitPrice: i.unitPrice,
              lineTotal: i.qty * i.unitPrice,
            };
          }),
        },
      },
      include: { items: { include: { product: { include: { unit: true } } } }, customer: true, createdBy: { select: { name: true } } },
    });

    await this.audit.log({
      actorId,
      action: 'documents.order_suspended',
      entityType: 'Document',
      entityId: doc.id,
      metadata: { itemCount: input.items.length, label: input.label },
    });

    return doc;
  }

  listSuspended() {
    return this.prisma.document.findMany({
      where: { status: DocumentStatus.SUSPENDED },
      include: { items: { include: { product: { include: { unit: true } } } }, customer: true, createdBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async discardSuspended(id: string, actorId: string) {
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('Held order not found');
    if (doc.status !== DocumentStatus.SUSPENDED) {
      throw new BadRequestException('Only a held order can be discarded');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.documentItem.deleteMany({ where: { documentId: id } });
      await tx.document.delete({ where: { id } });
    });

    await this.audit.log({
      actorId,
      action: 'documents.suspended_order_discarded',
      entityType: 'Document',
      entityId: id,
      metadata: { total: doc.total },
    });

    return { id };
  }
}
