import { lineLabel } from './line-label.js';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStatus, DocumentType, LedgerEntryType, PaymentMethod, Role, TransportMode } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { roundMoney } from '../common/money.js';
import { nullsLast, parseSort, type SortDir } from '../common/paging.js';
import { settlePayments, type TenderInput } from './payments.js';

function endOfDay(date: string) {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return new Date(end.getTime() + 1);
}

type ItemInput = {
  productId?: string;
  description?: string;
  qty: number;
  unitPrice: number;
};

type CreateDocumentInput = {
  customerId?: string;
  customerName?: string;
  items: ItemInput[];
  transportAmount?: number;
  transportAllocation?: 'QUANTITY' | 'VALUE' | 'MANUAL';
  transportApplyTo?: string[];
  manualAllocations?: { productId: string; amount: number }[];
  foldTransportIntoPrices?: boolean;
  roundingIncrement?: number;
  discount?: number;
  notes?: string;
};

// What a table header can sort documents by (`field:dir`, see parseSort).
const SORT_FIELDS: Record<string, (dir: SortDir) => object> = {
  quoteNumber: (d) => ({ quoteNumber: nullsLast(d) }),
  invoiceNumber: (d) => ({ invoiceNumber: nullsLast(d) }),
  deliveryNoteNumber: (d) => ({ deliveryNoteNumber: nullsLast(d) }),
  customer: (d) => ({ customer: { name: d } }),
  created: (d) => ({ createdAt: d }),
  invoiced: (d) => ({ invoicedAt: nullsLast(d) }),
  status: (d) => ({ status: d }),
  total: (d) => ({ total: d }),
};

function orderByFor(raw?: string): any[] {
  const sort = parseSort(raw);
  const make = sort && SORT_FIELDS[sort.field];
  return [...(make && sort ? [make(sort.dir)] : []), ...(sort?.field === 'created' && make ? [] : [{ createdAt: 'desc' }]), { id: 'desc' }];
}

@Injectable()
export class DocumentsService {
  constructor(
    private prisma: PrismaService,
    private inventory: InventoryService,
    private audit: AuditService,
    private settings: SettingsService,
  ) {}

  // Shared by posSale() and create() (quotes) so both price a line the same way (brief step 5): qty
  // × unit price = line total, always — where "unit price" is whatever the operator negotiated
  // directly, not a list price with a discount subtracted from it (brief step 4, rule #1).
  priceDocumentLines(
    items: { productId?: string | null; description?: string; qty: number; unitPrice: number }[],
    productMap: Map<string, { name: string; displayName: string | null; basePrice: number; brand?: { name: string } | null }>,
    transport: {
      amount: number;
      fold: boolean;
      allocation?: 'QUANTITY' | 'VALUE' | 'MANUAL';
      applyTo?: string[];
      manualAllocations?: { productId: string; amount: number }[];
    },
    roundingIncrement: number,
  ) {
    const transportAmount = transport.amount || 0;
    const fold = transport.fold;
    const transportMode = transportAmount > 0 ? (fold ? TransportMode.DISTRIBUTED : TransportMode.ITEMIZED) : TransportMode.NONE;

    const negotiatedValues = items.map((i) => i.qty * i.unitPrice);
    const targetIdxs = transport.applyTo?.length
      ? items.reduce<number[]>((acc, i, idx) => (i.productId && transport.applyTo!.includes(i.productId) ? [...acc, idx] : acc), [])
      : items.map((_, idx) => idx);

    const allocations: number[] = items.map(() => 0);
    if (transportAmount > 0) {
      if (targetIdxs.length === 0) throw new BadRequestException('No lines selected to apply transport to');
      if (transport.allocation === 'MANUAL') {
        const manualMap = new Map((transport.manualAllocations || []).map((m) => [m.productId, m.amount]));
        const manualSum = [...manualMap.values()].reduce((a, b) => a + b, 0);
        if (Math.abs(manualSum - transportAmount) > 0.01) {
          throw new BadRequestException('Manual transport allocations must sum to the transport amount');
        }
        items.forEach((line, idx) => {
          allocations[idx] = (line.productId && manualMap.get(line.productId)) || 0;
        });
      } else {
        const byValue = transport.allocation === 'VALUE';
        const basis = targetIdxs.reduce((s, idx) => s + (byValue ? negotiatedValues[idx] : items[idx].qty), 0) || 1;
        for (const idx of targetIdxs) {
          const weight = byValue ? negotiatedValues[idx] : items[idx].qty;
          allocations[idx] = roundMoney(transportAmount * (weight / basis));
        }
      }
    }

    const roundUp = (v: number) => Math.ceil(v / roundingIncrement) * roundingIncrement;

    let roundingAdjustmentTotal = 0;
    let subtotalAtNegotiatedPrice = 0;
    let subtotalAtListPrice = 0;
    let impliedDiscountTotal = 0;

    const lines = items.map((line, idx) => {
      const product = line.productId ? productMap.get(line.productId) : undefined;
      // Manual lines (no productId — a one-off labour/service charge) have no list price to compare
      // against, so they never register as "discounted".
      const listPrice = product?.basePrice ?? line.unitPrice;
      const negotiated = roundMoney(negotiatedValues[idx]);
      subtotalAtNegotiatedPrice += negotiated;
      subtotalAtListPrice += roundMoney(listPrice * line.qty);
      const impliedDiscount = roundMoney(Math.max(0, listPrice * line.qty - negotiated));
      impliedDiscountTotal += impliedDiscount;

      const allocated = allocations[idx];
      let finalUnitPrice = line.unitPrice;
      let lineRoundingAdjustment = 0;
      let lineTotal = negotiated;

      if (fold && transportAmount > 0) {
        const perUnitWithTransport = (negotiated + allocated) / line.qty;
        finalUnitPrice = roundUp(perUnitWithTransport);
        lineTotal = roundMoney(finalUnitPrice * line.qty);
        lineRoundingAdjustment = roundMoney(lineTotal - (negotiated + allocated));
        roundingAdjustmentTotal += lineRoundingAdjustment;
      }

      return {
        productId: line.productId ?? null,
        description: line.description || (product ? lineLabel(product) : 'Item'),
        qty: line.qty,
        basePrice: listPrice,
        unitPrice: finalUnitPrice,
        discount: impliedDiscount,
        lineTotal,
        transportAllocated: allocated,
        roundingAdjustment: lineRoundingAdjustment,
      };
    });

    let total = lines.reduce((s, l) => s + l.lineTotal, 0);
    if (!fold && transportAmount > 0) total += transportAmount;

    return {
      lines,
      subtotalAtNegotiatedPrice: roundMoney(subtotalAtNegotiatedPrice),
      subtotalAtListPrice: roundMoney(subtotalAtListPrice),
      impliedDiscountTotal: roundMoney(impliedDiscountTotal),
      roundingAdjustmentTotal: roundMoney(roundingAdjustmentTotal),
      total: roundMoney(total),
      transportMode,
    };
  }

  // Brief §24 — enforced here, never trusted from the frontend.
  private assertDiscountWithinLimit(actorRole: Role, actor: { maxDiscountPercent: number } | null, subtotalAtListPrice: number, impliedDiscountTotal: number) {
    if (actorRole === Role.ADMIN || impliedDiscountTotal <= 0.01) return;
    const allowed = subtotalAtListPrice * ((actor?.maxDiscountPercent || 0) / 100);
    if (impliedDiscountTotal > allowed + 0.01) {
      throw new ForbiddenException(
        `This discount (KSh ${impliedDiscountTotal.toFixed(2)}) exceeds your limit of ${actor?.maxDiscountPercent ?? 0}% (KSh ${allowed.toFixed(2)})`,
      );
    }
  }

  // The whole-bill discount sits on top of the per-line prices: the total drops by it, and it counts
  // toward the same discount limit as any line discount.
  applyTotalDiscount<T extends { total: number; subtotalAtListPrice: number; impliedDiscountTotal: number }>(
    priced: T,
    discount: number | undefined,
    actorRole: Role,
    actor: { maxDiscountPercent: number } | null,
  ) {
    const amount = discount ?? 0;
    if (amount > 0 && amount >= priced.total) throw new BadRequestException('The discount must be less than the total');
    this.assertDiscountWithinLimit(actorRole, actor, priced.subtotalAtListPrice, priced.impliedDiscountTotal + amount);
    return { ...priced, discount: amount, total: roundMoney(priced.total - amount) };
  }

  // One shape of error for every "not enough stock" refusal, so the POS and the quote->invoice
  // screen can both render a proper confirmation dialog (product, requested, available, short by)
  // instead of parsing a sentence.
  insufficientStock(shortfalls: { productId: string; name: string; requested: number; available: number; shortfall: number }[]) {
    return new BadRequestException({
      statusCode: 400,
      code: 'INSUFFICIENT_STOCK',
      message: `Insufficient stock: ${shortfalls.map((s) => `${s.name} (need ${s.requested}, have ${s.available})`).join(', ')}`,
      shortfalls,
    });
  }

  // Turns what the operator said about where each line comes from into the figures stored on it.
  resolveFulfilment(
    lines: { productId: string | null; qty: number; description?: string }[],
    requested: ({ stockQty?: number; supplierSource?: string } | undefined)[],
  ) {
    return lines.map((line, i) => {
      if (!line.productId) return { stockQty: null as number | null, supplierSource: null as string | null };
      const want = requested[i]?.stockQty;
      const stockQty = want ?? line.qty;
      if (!Number.isInteger(stockQty) || stockQty < 0 || stockQty > line.qty) {
        throw new BadRequestException(`${line.description ?? 'Item'}: from-shop quantity must be between 0 and ${line.qty}`);
      }
      const source = requested[i]?.supplierSource?.trim();
      return { stockQty, supplierSource: stockQty < line.qty && source ? source : null };
    });
  }

  // What can actually be sold is what sits in real inventory batches — that is what consumeFifo
  // draws from — so this checks the same thing, not product.stockQuantity.
  async findShortfalls(lines: { productId: string | null; qty: number; description?: string }[]) {
    const ids = [...new Set(lines.map((l) => l.productId).filter((id): id is string => !!id))];
    if (ids.length === 0) return [];
    const [products, batchSums] = await Promise.all([
      this.prisma.product.findMany({ where: { id: { in: ids } } }),
      this.prisma.inventoryBatch.groupBy({
        by: ['productId'],
        where: { productId: { in: ids }, remainingQuantity: { gt: 0 } },
        _sum: { remainingQuantity: true },
      }),
    ]);
    const byId = new Map(products.map((p) => [p.id, p]));
    const availableById = new Map(batchSums.map((b) => [b.productId, b._sum.remainingQuantity || 0]));
    const demand = new Map<string, number>();
    for (const line of lines) {
      if (!line.productId) continue;
      demand.set(line.productId, (demand.get(line.productId) || 0) + line.qty);
    }
    const shortfalls: { productId: string; name: string; requested: number; available: number; shortfall: number }[] = [];
    for (const [productId, requested] of demand) {
      const product = byId.get(productId);
      if (!product) continue;
      const available = availableById.get(productId) || 0;
      if (available < requested) {
        shortfalls.push({
          productId,
          name: product.displayName ?? product.name,
          requested,
          available,
          shortfall: requested - available,
        });
      }
    }
    return shortfalls;
  }

  // Change the customer left with the shop.
  async depositChange(tx: any, customerId: string, amount: number, documentId: string, actorId: string, detail?: string) {
    if (amount <= 0) return;
    await tx.customerLedgerEntry.create({
      data: { customerId, type: LedgerEntryType.CHANGE_DEPOSIT, amount: -amount, documentId, note: detail ? `Excess left with the shop (${detail})` : 'Change left with the shop', createdById: actorId },
    });
    await tx.customer.update({ where: { id: customerId }, data: { creditBalance: { decrement: amount } } });
  }

  // Spends credit the customer already left with the shop.
  async spendCredit(tx: any, customerId: string, amount: number, documentId: string, actorId: string) {
    if (amount <= 0) return;
    const taken = await tx.customer.updateMany({
      where: { id: customerId, creditBalance: { lte: -amount } },
      data: { creditBalance: { increment: amount } },
    });
    if (taken.count === 0) throw new BadRequestException('This customer does not have that much credit left');
    await tx.customerLedgerEntry.create({
      data: { customerId, type: LedgerEntryType.CREDIT_APPLIED, amount, documentId, note: 'Credit used on a sale', createdById: actorId },
    });
  }

  // Settles part (or all) of what a customer owed from earlier, as part of a sale. Only goes through
  // while they still owe that much, so two tills can't both collect the same balance.
  async collectBalance(tx: any, customerId: string, amount: number, documentId: string, actorId: string) {
    if (amount <= 0) return;
    const taken = await tx.customer.updateMany({
      where: { id: customerId, creditBalance: { gte: amount } },
      data: { creditBalance: { decrement: amount } },
    });
    if (taken.count === 0) throw new BadRequestException('This customer does not owe that much any more — reopen the customer and try again');
    await tx.customerLedgerEntry.create({
      data: { customerId, type: LedgerEntryType.PAYMENT, amount: -amount, documentId, note: 'Earlier balance settled with a new sale', createdById: actorId },
    });
  }

  // The part of a bill a customer didn't pay, left owing on their account. It is the same charge an
  // invoice to a credit customer makes, so it shows up in their balance and ledger like any other debt.
  async leaveOwing(tx: any, customerId: string, amount: number, documentId: string, actorId: string) {
    if (amount <= 0) return;
    await tx.customerLedgerEntry.create({
      data: { customerId, type: LedgerEntryType.INVOICE, amount, documentId, note: 'Unpaid part of a sale left on the account', createdById: actorId },
    });
    await tx.customer.update({ where: { id: customerId }, data: { creditBalance: { increment: amount } } });
  }

  // Leaves a trail of what was sold but not taken from the shop, since that part is invisible to inventory.
  async auditExternalSupply(
    actorId: string,
    documentId: string,
    lines: { productId: string | null; description: string; qty: number }[],
    fulfilment: { stockQty: number | null; supplierSource: string | null }[],
  ) {
    const external = lines
      .map((l, i) => ({ productId: l.productId, name: l.description, qty: l.qty - (fulfilment[i].stockQty ?? l.qty), source: fulfilment[i].supplierSource }))
      .filter((l) => l.productId && l.qty > 0);
    if (external.length === 0) return;
    await this.audit.log({
      actorId,
      action: 'document.supplied_externally',
      entityType: 'Document',
      entityId: documentId,
      metadata: { lines: external },
    });
  }

  async priceQuoteInput(actorId: string, actorRole: Role, input: CreateDocumentInput) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException('A document needs at least one item');
    }

    const productIds = [...new Set(input.items.map((i) => i.productId).filter((id): id is string => !!id))];
    const products = productIds.length ? await this.prisma.product.findMany({ where: { id: { in: productIds } }, include: { brand: true } }) : [];
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const id of productIds) {
      if (!productMap.has(id)) throw new NotFoundException(`Product ${id} not found`);
    }

    const actor = actorRole !== Role.ADMIN ? await this.prisma.user.findUnique({ where: { id: actorId } }) : null;

    const businessSettings = await this.settings.get();
    const priced = this.priceDocumentLines(
      input.items,
      productMap,
      {
        amount: input.transportAmount || 0,
        fold: input.foldTransportIntoPrices !== false,
        allocation: input.transportAllocation,
        applyTo: input.transportApplyTo,
        manualAllocations: input.manualAllocations,
      },
      input.roundingIncrement || businessSettings.roundingIncrement,
    );

    return this.applyTotalDiscount(priced, input.discount, actorRole, actor);
  }

  async create(createdById: string, actorRole: Role, input: CreateDocumentInput) {
    const { lines, subtotalAtNegotiatedPrice, roundingAdjustmentTotal, total, discount, transportMode } = await this.priceQuoteInput(createdById, actorRole, input);

    // Fixed now, from the setting as it stands today: changing the setting later never moves a quote
    // that has already been given to a customer.
    const { quoteValidityDays } = await this.settings.get();
    const validUntil = new Date();
    validUntil.setDate(validUntil.getDate() + quoteValidityDays);
    validUntil.setHours(23, 59, 59, 999); // the whole of the last day counts

    const doc = await this.prisma.$transaction(async (tx) => {
      const quoteNumber = await this.settings.nextNumber('QUOTE', tx);
      return tx.document.create({
        data: {
          type: DocumentType.QUOTE,
          status: DocumentStatus.QUOTED,
          customerId: input.customerId,
          customerName: input.customerName,
          createdById,
          transportMode,
          transportAmount: input.transportAmount || 0,
          roundingAdjustment: roundingAdjustmentTotal,
          subtotal: subtotalAtNegotiatedPrice,
          discount,
          total,
          notes: input.notes,
          quoteNumber,
          validUntil,
          items: { create: lines },
        },
        include: { items: true, customer: true, createdBy: { select: { name: true } } },
      });
    });

    await this.audit.log({
      actorId: createdById,
      action: 'document.quote_created',
      entityType: 'Document',
      entityId: doc.id,
      metadata: { quoteNumber: doc.quoteNumber, total, itemCount: input.items.length },
    });

    return doc;
  }

  // Edit a quote in place.
  async update(id: string, actorId: string, actorRole: Role, input: CreateDocumentInput) {
    const existing = await this.findOne(id);
    if (existing.type !== DocumentType.QUOTE) {
      throw new BadRequestException('Only quotes can be edited');
    }
    if (existing.status === DocumentStatus.CANCELLED) {
      throw new BadRequestException('A cancelled quote cannot be edited');
    }
    if (existing.status !== DocumentStatus.QUOTED) {
      throw new BadRequestException('Only a quote that has not been invoiced can be edited — cancel it and issue a new one instead');
    }

    const { lines, subtotalAtNegotiatedPrice, roundingAdjustmentTotal, total, discount, transportMode } = await this.priceQuoteInput(actorId, actorRole, input);

    await this.prisma.$transaction(async (tx) => {
      // The status condition is what makes this safe against a quote being converted or cancelled
      // in another tab between the check above and now: if it moved on, nothing matches and nothing
      // is written.
      const claimed = await tx.document.updateMany({
        where: { id, type: DocumentType.QUOTE, status: DocumentStatus.QUOTED },
        data: {
          customerId: input.customerId || null,
          customerName: input.customerName?.trim() || null,
          transportMode,
          transportAmount: input.transportAmount || 0,
          roundingAdjustment: roundingAdjustmentTotal,
          subtotal: subtotalAtNegotiatedPrice,
          discount,
          total,
          notes: input.notes?.trim() || null,
        },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('This quote was changed by someone else while you were editing — reopen it and try again');
      }
      await tx.documentItem.deleteMany({ where: { documentId: id } });
      await tx.documentItem.createMany({ data: lines.map((l) => ({ ...l, documentId: id })) });
    });

    const deliveryNotesIssued = await this.prisma.document.count({ where: { sourceDocumentId: id, type: DocumentType.DELIVERY_NOTE } });
    await this.audit.log({
      actorId,
      action: 'document.quote_edited',
      entityType: 'Document',
      entityId: id,
      metadata: {
        quoteNumber: existing.quoteNumber,
        previousTotal: existing.total,
        total,
        previousItemCount: existing.items.length,
        itemCount: lines.length,
        deliveryNotesIssued,
      },
    });

    return this.findOne(id);
  }

  async findOne(id: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: {
        items: { include: { product: { include: { unit: true } } } },
        payments: true,
        customer: true,
        createdBy: { select: { name: true } },
        sourceDocument: { select: { id: true, receiptNumber: true, invoiceNumber: true, quoteNumber: true } },
        mergedInto: { select: { id: true, invoiceNumber: true } },
        mergedChildren: { orderBy: [{ invoicedAt: 'asc' }, { createdAt: 'asc' }], include: { payments: true } },
      },
    });
    if (!doc) throw new NotFoundException('Document not found');
    // A merged invoice has no payments of its own: what it shows as paid is what its invoices have taken.
    if (doc.status === DocumentStatus.MERGED) doc.payments = doc.mergedChildren.flatMap((c) => c.payments);
    return doc;
  }

  // A delivery note is its own frozen document (brief step 7), not a live view of the invoice/quote
  // it came from — copies items/customer/transport at the moment it's created so it survives the
  // source document changing status later (e.g.
  async createDeliveryNote(sourceId: string, actorId: string, deliveryLocation?: string, deliveryPhone?: string) {
    const source = await this.findOne(sourceId);
    if (source.type === DocumentType.DELIVERY_NOTE) {
      throw new BadRequestException('Cannot create a delivery note from another delivery note');
    }
    if (source.status !== DocumentStatus.QUOTED && source.status !== DocumentStatus.INVOICED && source.status !== DocumentStatus.PAID) {
      throw new BadRequestException('A delivery note can only be created from a live quote or invoice');
    }

    const doc = await this.prisma.$transaction(async (tx) => {
      const deliveryNoteNumber = await this.settings.nextNumber('DELIVERY_NOTE', tx);
      return tx.document.create({
        data: {
          type: DocumentType.DELIVERY_NOTE,
          status: DocumentStatus.DRAFT, // delivery notes don't carry their own financial stage
          customerId: source.customerId,
          customerName: source.customerName,
          createdById: actorId,
          // A delivery note is a dispatch document: it carries what leaves the yard, never what it cost.
          transportMode: TransportMode.NONE,
          transportAmount: 0,
          roundingAdjustment: 0,
          subtotal: 0,
          total: 0,
          notes: source.notes,
          sourceDocumentId: source.id,
          deliveryNoteNumber,
          deliveryLocation: deliveryLocation?.trim() || null,
          deliveryPhone: deliveryPhone?.trim() || null,
          items: {
            create: source.items.map((i) => ({
              productId: i.productId,
              description: i.description,
              qty: i.qty,
              basePrice: 0,
              unitPrice: 0,
              discount: 0,
              lineTotal: 0,
              transportAllocated: 0,
              roundingAdjustment: 0,
              // What the driver collects where: carried over so the note says which part is loaded
              // here and which comes from elsewhere.
              stockQty: i.stockQty,
              supplierSource: i.supplierSource,
            })),
          },
        },
        include: { items: { include: { product: true } }, customer: true, createdBy: { select: { name: true } } },
      });
    });

    await this.audit.log({
      actorId,
      action: 'document.delivery_note_created',
      entityType: 'Document',
      entityId: doc.id,
      metadata: { deliveryNoteNumber: doc.deliveryNoteNumber, sourceDocumentId: source.id },
    });

    return doc;
  }

  async findAll(params: Parameters<DocumentsService['findPage']>[0]) {
    return (await this.findPage(params)).rows;
  }

  async findPage(params: { statuses?: DocumentStatus[]; type?: DocumentType; from?: string; to?: string; search?: string; sort?: string; limit?: number; offset?: number }) {
    const { statuses, type, from, to, search, sort, limit, offset } = params;
    const term = search?.trim();
    const where = {
      // Suspended orders are parked carts, not documents — they only ever surface through the POS
      // "on hold" list, never in quotes/invoices.
      ...(statuses && statuses.length > 0 ? { status: statuses.length === 1 ? statuses[0] : { in: statuses } } : { status: { not: DocumentStatus.SUSPENDED } }),
      ...(type ? { type } : {}),
      ...(term
        ? {
            OR: [
              { receiptNumber: { contains: term, mode: 'insensitive' as const } },
              { invoiceNumber: { contains: term, mode: 'insensitive' as const } },
              { quoteNumber: { contains: term, mode: 'insensitive' as const } },
              { customerName: { contains: term, mode: 'insensitive' as const } },
              { customer: { is: { name: { contains: term, mode: 'insensitive' as const } } } },
              { customer: { is: { businessName: { contains: term, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lt: endOfDay(to) } : {}),
            },
          }
        : {}),
    };
    const [rows, counted] = await Promise.all([
      this.prisma.document.findMany({
        where,
        include: { customer: true, createdBy: { select: { name: true } }, items: true, payments: { select: { amount: true } }, mergedChildren: { select: { payments: { select: { amount: true } } } } },
        orderBy: orderByFor(sort),
        ...(limit ? { take: limit, skip: offset ?? 0 } : {}),
      }),
      limit ? this.prisma.document.count({ where }) : Promise.resolve(null),
    ]);
    for (const r of rows) if (r.status === DocumentStatus.MERGED) r.payments = r.mergedChildren.flatMap((c) => c.payments);
    return { rows, total: counted ?? rows.length };
  }

  // Quote -> Invoice is a status change on the SAME record.
  async convertToInvoice(
    id: string,
    actorId: string,
    fulfilmentInput: { itemId: string; stockQty: number; supplierSource?: string }[] = [],
  ) {
    const doc = await this.findOne(id);
    if (doc.status !== DocumentStatus.QUOTED) {
      throw new BadRequestException('Only a quoted document can be converted to an invoice');
    }

    const itemIds = new Set(doc.items.map((i) => i.id));
    const byItem = new Map<string, { stockQty?: number; supplierSource?: string }>();
    for (const f of fulfilmentInput) {
      if (!itemIds.has(f.itemId)) throw new BadRequestException('That line is not part of this quote');
      byItem.set(f.itemId, f);
    }
    const fulfilment = this.resolveFulfilment(
      doc.items.map((i) => ({ productId: i.productId, qty: i.qty, description: i.description })),
      doc.items.map((i) => byItem.get(i.id)),
    );

    // Checked up front so the operator gets the same structured confirmation dialog the POS shows,
    // rather than a transaction blowing up mid-way.
    const missing = await this.findShortfalls(doc.items.map((i, idx) => ({ productId: i.productId, qty: fulfilment[idx].stockQty ?? i.qty, description: i.description })));
    if (missing.length > 0) throw this.insufficientStock(missing);

    const updated = await this.prisma.$transaction(async (tx) => {
      const invoiceNumber = await this.settings.nextNumber('INVOICE', tx);
      const result = await tx.document.update({
        where: { id },
        data: { type: DocumentType.INVOICE, status: DocumentStatus.INVOICED, invoicedAt: new Date(), invoiceNumber },
      });

      for (const [idx, item] of doc.items.entries()) {
        if (!item.productId) continue;
        const { stockQty, supplierSource } = fulfilment[idx];
        await tx.documentItem.update({ where: { id: item.id }, data: { stockQty, supplierSource } });
        if (!stockQty) continue;
        await this.inventory.consumeFifo(item.productId, stockQty, 'SALE', actorId, `Invoice ${doc.id}`, false, tx);
      }

      if (doc.customerId && doc.customer?.isCredit) {
        await tx.customerLedgerEntry.create({
          data: { customerId: doc.customerId, type: LedgerEntryType.INVOICE, amount: doc.total, documentId: doc.id, createdById: actorId },
        });
        await tx.customer.update({ where: { id: doc.customerId }, data: { creditBalance: { increment: doc.total } } });
      }

      return result;
    });

    await this.audit.log({
      actorId,
      action: 'document.quote_converted',
      entityType: 'Document',
      entityId: id,
      metadata: { invoiceNumber: updated.invoiceNumber, total: doc.total },
    });

    await this.auditExternalSupply(actorId, id, doc.items, fulfilment);

    return updated;
  }

  // Settling for less than the invoice: the discount is re-set against the pre-discount bill. A legacy
  // credit-account customer's ledger (already charged the old total) is corrected by the difference.
  // The new total can never drop below what has already been paid.
  private async applySettlementDiscount(doc: Awaited<ReturnType<DocumentsService['findOne']>>, actorId: string, actorRole: Role, requested?: number) {
    const id = doc.id;
    const previousDiscount = doc.discount;
    const newDiscount = requested ?? previousDiscount;
    if (newDiscount === previousDiscount) return doc;
    const paidSoFar = doc.payments.reduce((sum, p) => sum + p.amount, 0);
    const gross = doc.total + previousDiscount;
    const actor = actorRole !== Role.ADMIN ? await this.prisma.user.findUnique({ where: { id: actorId } }) : null;
    const priced = this.applyTotalDiscount(
      {
        total: gross,
        subtotalAtListPrice: doc.items.reduce((s, i) => s + i.basePrice * i.qty, 0),
        impliedDiscountTotal: doc.items.reduce((s, i) => s + i.discount, 0),
      },
      newDiscount,
      actorRole,
      actor,
    );
    if (priced.total < paidSoFar) throw new BadRequestException(`KSh ${paidSoFar} has already been paid on this invoice, so it can't be settled for less than that`);
    const change = priced.total - doc.total;
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.document.updateMany({
        where: { id, status: DocumentStatus.INVOICED, total: doc.total },
        data: { discount: newDiscount, total: priced.total },
      });
      if (moved.count === 0) throw new BadRequestException('This invoice changed while you were settling it — reopen it and try again');
      if (doc.customerId && doc.customer?.isCredit) {
        await tx.customerLedgerEntry.create({
          data: { customerId: doc.customerId, type: LedgerEntryType.ADJUSTMENT, amount: change, documentId: id, note: 'Discount on settlement', createdById: actorId },
        });
        await tx.customer.update({ where: { id: doc.customerId }, data: { creditBalance: { increment: change } } });
      }
    });
    await this.audit.log({
      actorId,
      action: 'document.settled_with_discount',
      entityType: 'Document',
      entityId: id,
      metadata: { previousTotal: doc.total, total: priced.total, discount: newDiscount },
    });
    return this.findOne(id);
  }

  // Writes payment rows on one invoice and, when they bring it to zero owing, closes it as a paid
  // receipt. `expectedPaid` is what the caller saw as paid, so two tills can't both take the same money.
  private async applyPaymentRows(
    tx: any,
    doc: { id: string; total: number; payments: { method: string }[] },
    rows: [('CASH' | 'MPESA'), number][],
    expectedPaid: number,
    actorId: string,
  ): Promise<boolean> {
    const now = await tx.documentPayment.aggregate({ where: { documentId: doc.id }, _sum: { amount: true } });
    if ((now._sum.amount ?? 0) !== expectedPaid) throw new BadRequestException('A payment was just recorded on this invoice — reopen it and try again');
    await tx.documentPayment.createMany({
      data: rows.map(([method, amt]) => ({ documentId: doc.id, method: method as PaymentMethod, amount: amt, createdById: actorId })),
    });
    const added = rows.reduce((sum, [, amt]) => sum + amt, 0);
    if (expectedPaid + added !== doc.total) return false;

    const methods = new Set<string>([...doc.payments.map((p) => p.method), ...rows.map(([m]) => m)]);
    const receiptNumber = await this.settings.nextNumber('RECEIPT', tx);
    const closed = await tx.document.updateMany({
      where: { id: doc.id, status: DocumentStatus.INVOICED },
      data: {
        type: DocumentType.RECEIPT,
        status: DocumentStatus.PAID,
        paidAt: new Date(),
        receiptNumber,
        paymentMethod: methods.size > 1 ? PaymentMethod.MIXED : ([...methods][0] as PaymentMethod),
      },
    });
    if (closed.count === 0) throw new BadRequestException('This invoice changed while you were taking payment — reopen it and try again');
    return true;
  }

  private tenders(input: TenderInput[]) {
    const byMethod = new Map<'CASH' | 'MPESA', number>();
    for (const t of input) {
      if (!Number.isInteger(t.amount) || t.amount <= 0) throw new BadRequestException('Each payment must be a whole amount above zero');
      byMethod.set(t.method, (byMethod.get(t.method) || 0) + t.amount);
    }
    return { byMethod, amount: [...byMethod.values()].reduce((a, b) => a + b, 0) };
  }

  // Takes one or more payments against an invoice that is waiting for payment. Paid so far is always
  // the sum of the payment rows; once nothing is owing the invoice becomes a paid receipt by itself.
  async recordPayment(id: string, actorId: string, actorRole: Role, input: { payments: TenderInput[]; discount?: number }) {
    let doc = await this.findOne(id);
    if (doc.status === DocumentStatus.MERGED) return this.recordMergedPayment(doc, actorId, input);
    if (doc.status !== DocumentStatus.INVOICED) {
      throw new BadRequestException('Payments can only be recorded on an invoice that is waiting for payment');
    }
    if (doc.customer?.isCredit) {
      throw new BadRequestException('This customer has a credit account from before; settle their invoices with Mark paid');
    }
    if (doc.mergedIntoId && input.discount !== undefined) {
      throw new BadRequestException('This invoice is part of a merged invoice, so it cannot be settled for a different amount');
    }

    const paidBefore = doc.payments.reduce((sum, p) => sum + p.amount, 0);
    doc = await this.applySettlementDiscount(doc, actorId, actorRole, input.discount);

    const { byMethod, amount } = this.tenders(input.payments);
    const owing = doc.total - paidBefore;
    if (amount > owing) throw new BadRequestException(`That is more than the KSh ${owing} still owing on this invoice`);

    const settles = await this.prisma.$transaction((tx) => this.applyPaymentRows(tx, doc, [...byMethod], paidBefore, actorId));
    const updated = await this.findOne(id);

    await this.audit.log({
      actorId,
      action: 'document.payment_recorded',
      entityType: 'Document',
      entityId: id,
      metadata: { amount, methods: Object.fromEntries(byMethod), paidTotal: paidBefore + amount, owing: owing - amount, settled: settles },
    });
    return updated;
  }

  // Money received on a merged invoice goes to the invoices it holds, oldest first, as ordinary
  // payments on each — so the merged invoice's balance can never drift from its invoices.
  private async recordMergedPayment(parent: Awaited<ReturnType<DocumentsService['findOne']>>, actorId: string, input: { payments: TenderInput[]; discount?: number }) {
    if (input.discount !== undefined) throw new BadRequestException('A merged invoice cannot be settled for a different amount');
    const open = parent.mergedChildren
      .filter((c) => c.status === DocumentStatus.INVOICED)
      .map((c) => {
        const paid = c.payments.reduce((sum, p) => sum + p.amount, 0);
        return { doc: c, paid, owing: c.total - paid };
      })
      .filter((c) => c.owing > 0);
    const owingTotal = open.reduce((sum, c) => sum + c.owing, 0);
    if (owingTotal <= 0) throw new BadRequestException('Everything on this merged invoice is already paid');

    const { byMethod, amount } = this.tenders(input.payments);
    if (amount > owingTotal) throw new BadRequestException(`That is more than the KSh ${owingTotal} still owing on this merged invoice`);

    const left = new Map(byMethod);
    const plan: { child: (typeof open)[number]; rows: [('CASH' | 'MPESA'), number][] }[] = [];
    for (const child of open) {
      let need = child.owing;
      const rows: [('CASH' | 'MPESA'), number][] = [];
      for (const method of ['CASH', 'MPESA'] as const) {
        const take = Math.min(need, left.get(method) ?? 0);
        if (take <= 0) continue;
        rows.push([method, take]);
        left.set(method, (left.get(method) ?? 0) - take);
        need -= take;
      }
      if (rows.length > 0) plan.push({ child, rows });
      if (need > 0) break; // the money ran out inside this invoice
    }

    await this.prisma.$transaction(async (tx) => {
      for (const { child, rows } of plan) await this.applyPaymentRows(tx, child.doc, rows, child.paid, actorId);
    });

    await this.audit.log({
      actorId,
      action: 'document.merged_payment_recorded',
      entityType: 'Document',
      entityId: parent.id,
      metadata: {
        amount,
        methods: Object.fromEntries(byMethod),
        owing: owingTotal - amount,
        allocations: plan.map(({ child, rows }) => ({ invoiceId: child.doc.id, amount: rows.reduce((sum, [, a]) => sum + a, 0) })),
      },
    });
    return this.findOne(parent.id);
  }

  // Gathers several of one customer's open invoices into one merged invoice. Nothing on the invoices
  // changes (stock was taken when each was issued); they are only held together and locked.
  async mergeInvoices(ids: string[], actorId: string) {
    const unique = [...new Set(ids)];
    if (unique.length < 2) throw new BadRequestException('Select at least two invoices to merge');
    const docs = await this.prisma.document.findMany({
      where: { id: { in: unique } },
      orderBy: [{ invoicedAt: 'asc' }, { createdAt: 'asc' }],
    });
    if (docs.length !== unique.length) throw new NotFoundException('One of those invoices no longer exists');
    const label = (d: { invoiceNumber: string | null; id: string }) => d.invoiceNumber ?? d.id;

    const customerId = docs[0].customerId;
    if (!customerId) throw new BadRequestException('Only invoices made out to a customer can be merged');
    for (const d of docs) {
      if (d.customerId !== customerId) throw new BadRequestException('Only invoices for the same customer can be merged');
      if (d.type !== DocumentType.INVOICE || d.status !== DocumentStatus.INVOICED) throw new BadRequestException(`${label(d)} is not waiting for payment, so it cannot be merged`);
      if (d.mergedIntoId) throw new BadRequestException(`${label(d)} is already part of a merged invoice`);
    }

    const total = docs.reduce((sum, d) => sum + d.total, 0);
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
    const parentId = await this.prisma.$transaction(async (tx) => {
      const invoiceNumber = await this.settings.nextNumber('INVOICE', tx);
      const parent = await tx.document.create({
        data: {
          type: DocumentType.INVOICE,
          status: DocumentStatus.MERGED,
          customerId,
          createdById: actorId,
          subtotal: total,
          total,
          invoiceNumber,
          invoicedAt: new Date(),
          items: { create: docs.map((d) => ({ description: `${label(d)} · ${day(d.invoicedAt ?? d.createdAt)}`, qty: 1, unitPrice: d.total, lineTotal: d.total })) },
        },
      });
      const held = await tx.document.updateMany({
        where: { id: { in: unique }, status: DocumentStatus.INVOICED, mergedIntoId: null },
        data: { mergedIntoId: parent.id },
      });
      if (held.count !== docs.length) throw new BadRequestException('One of those invoices changed while merging — try again');
      return parent.id;
    });

    await this.audit.log({
      actorId,
      action: 'document.merged',
      entityType: 'Document',
      entityId: parentId,
      metadata: { invoices: docs.map((d) => ({ id: d.id, number: d.invoiceNumber, total: d.total })), total },
    });
    return this.findOne(parentId);
  }

  // Releases the invoices a merged invoice holds. Their payments stay exactly as recorded; the merged
  // invoice is cancelled (its number stays in the audit trail).
  async unmerge(id: string, actorId: string) {
    const parent = await this.findOne(id);
    if (parent.status !== DocumentStatus.MERGED) throw new BadRequestException('This is not a merged invoice');
    await this.prisma.$transaction([
      this.prisma.document.updateMany({ where: { mergedIntoId: id }, data: { mergedIntoId: null } }),
      this.prisma.document.update({ where: { id }, data: { status: DocumentStatus.CANCELLED, notes: 'Unmerged' } }),
    ]);
    await this.audit.log({
      actorId,
      action: 'document.unmerged',
      entityType: 'Document',
      entityId: id,
      metadata: { invoices: parent.mergedChildren.map((c) => c.id) },
    });
    return this.findOne(id);
  }

  async markPaid(
    id: string,
    actorId: string,
    actorRole: Role,
    input: { paymentMethod?: 'CASH' | 'MPESA'; payments?: TenderInput[]; changeAction?: 'GIVE' | 'CREDIT'; discount?: number; leaveBalance?: boolean } = {},
  ) {
    let doc = await this.findOne(id);
    if (doc.status !== DocumentStatus.INVOICED) {
      throw new BadRequestException('Only an invoiced document can be marked paid');
    }
    if (doc.payments.length > 0) {
      throw new BadRequestException('This invoice already has payments recorded; use Record payment for the rest');
    }
    if (doc.mergedIntoId) throw new BadRequestException('This invoice is part of a merged invoice — pay the merged invoice, or unmerge it first');

    doc = await this.applySettlementDiscount(doc, actorId, actorRole, input.discount);

    // Older callers only say "paid"; with nothing stated, whatever was already recorded is kept and
    // no payment rows are written.
    const stated = !!(input.payments?.length || input.paymentMethod);
    if (input.leaveBalance && !stated) throw new BadRequestException('Enter what was paid before leaving a balance owing');
    const settled = stated ? settlePayments(doc.total, input.payments, input.paymentMethod, input.changeAction, !!doc.customerId, 0, !!input.leaveBalance) : null;
    const balanceLeft = settled?.shortfall ?? 0;

    return this.prisma.$transaction(async (tx) => {
      const receiptNumber = await this.settings.nextNumber('RECEIPT', tx);
      const updated = await tx.document.update({
        where: { id },
        data: {
          type: DocumentType.RECEIPT,
          status: DocumentStatus.PAID,
          paidAt: new Date(),
          receiptNumber,
          ...(settled
            ? {
                paymentMethod: settled.paymentMethod,
                changeGiven: settled.changeGiven,
                changeToCredit: settled.changeToCredit,
                balanceLeft,
                payments: { create: settled.rows },
              }
            : {}),
        },
      });

      if (doc.customerId && doc.customer?.isCredit) {
        // A credit customer was already charged the whole invoice, so only what was paid comes off;
        // the rest simply stays on their balance.
        const paidOff = doc.total - balanceLeft;
        await tx.customerLedgerEntry.create({
          data: { customerId: doc.customerId, type: LedgerEntryType.PAYMENT, amount: -paidOff, documentId: doc.id, note: balanceLeft > 0 ? 'Invoice part-paid — the rest left owing' : 'Invoice paid in full', createdById: actorId },
        });
        await tx.customer.update({ where: { id: doc.customerId }, data: { creditBalance: { decrement: paidOff } } });
      } else if (doc.customerId) {
        // Anyone else has not been charged yet, so the unpaid part is put on their account now.
        await this.leaveOwing(tx, doc.customerId, balanceLeft, doc.id, actorId);
      }

      if (settled && doc.customerId) await this.depositChange(tx, doc.customerId, settled.changeToCredit, id, actorId, settled.surplusDetail);

      return updated;
    });
  }

  async cancel(id: string, actorId: string) {
    const doc = await this.findOne(id);
    if (doc.status === DocumentStatus.MERGED) throw new BadRequestException('Unmerge this invoice instead of cancelling it');
    if (doc.mergedIntoId) throw new BadRequestException('This invoice is part of a merged invoice — unmerge it first');
    if (doc.status === DocumentStatus.INVOICED && doc.payments.length > 0) {
      throw new BadRequestException('Payments have been recorded on this invoice, so it can no longer be cancelled');
    }
    const updated = await this.prisma.document.update({ where: { id }, data: { status: DocumentStatus.CANCELLED } });
    await this.audit.log({
      actorId,
      action: 'document.cancelled',
      entityType: 'Document',
      entityId: id,
      metadata: { previousStatus: doc.status, total: doc.total },
    });
    return updated;
  }

  async setEtimsReference(id: string, actorId: string, etimsInvoiceNo: string | null) {
    const doc = await this.findOne(id);
    if (doc.type === DocumentType.QUOTE || doc.type === DocumentType.DELIVERY_NOTE) {
      throw new BadRequestException('Only an invoice or receipt carries an eTIMS number');
    }
    if (doc.status !== DocumentStatus.INVOICED && doc.status !== DocumentStatus.PAID) {
      throw new BadRequestException('This sale is not an issued invoice or receipt');
    }
    const updated = await this.prisma.document.update({
      where: { id },
      data: { etimsInvoiceNo },
      include: { items: true, payments: true, customer: true, createdBy: { select: { name: true } } },
    });
    await this.audit.log({
      actorId,
      action: 'document.etims_reference_set',
      entityType: 'Document',
      entityId: id,
      metadata: { from: doc.etimsInvoiceNo ?? null, to: etimsInvoiceNo },
    });
    return updated;
  }

  // Quotes that were only ever a price check are clutter once cancelled, so a cancelled quote can
  // be removed for good.
  async deleteCancelledQuote(id: string, actorId: string) {
    const doc = await this.findOne(id);
    if (doc.status !== DocumentStatus.CANCELLED) {
      throw new BadRequestException('Cancel the quote first — only a cancelled quote can be deleted');
    }
    if (doc.type !== DocumentType.QUOTE || doc.invoicedAt) {
      throw new BadRequestException('Only a quote that was never invoiced can be deleted');
    }
    const deliveryNotes = await this.prisma.document.count({ where: { sourceDocumentId: id } });
    if (deliveryNotes > 0) {
      throw new BadRequestException('A delivery note was raised from this quote, so it is kept on record');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.documentItem.deleteMany({ where: { documentId: id } });
      await tx.document.delete({ where: { id } });
    });

    await this.audit.log({
      actorId,
      action: 'document.quote_deleted',
      entityType: 'Document',
      entityId: id,
      metadata: {
        quoteNumber: doc.quoteNumber,
        total: doc.total,
        customer: doc.customer?.businessName || doc.customer?.name || doc.customerName,
        items: doc.items.map((i) => ({ description: i.description, qty: i.qty, unitPrice: i.unitPrice })),
      },
    });
    return { id };
  }
}
