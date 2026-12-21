import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { DocumentStatus, DocumentType, Module, Prisma, Role } from '../../generated/prisma/client.js';
import { SettingsService } from '../settings/settings.service.js';
import { ReorderService } from '../inventory/reorder.service.js';
import { LiveService } from '../live/live.service.js';

function has(role: Role, permissions: string[], allowed: Module[]) {
  return role === Role.ADMIN || allowed.some((m) => permissions.includes(m));
}

/** Every "day" on the dashboard is a business day, not a server day or a UTC day. */
const BUSINESS_TZ = process.env.BUSINESS_TIMEZONE || 'Africa/Nairobi';

const CHART_DAYS = 180;

const dayParts = new Intl.DateTimeFormat('en-US', {
  timeZone: BUSINESS_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function partsOf(at: Date) {
  const out: Record<string, number> = {};
  for (const part of dayParts.formatToParts(at)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return out;
}

function dayKey(at: Date) {
  const p = partsOf(at);
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

/** Calendar arithmetic on a YYYY-MM-DD key (no timezone involved). */
function addDays(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function offsetMs(at: Date) {
  const p = partsOf(at);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

function startOfDay(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t);
}

interface Span {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
}

/** `from`..now, and the same length of time ending `days` ago (so a part-finished period meets a part-finished one). */
function spanOf(from: Date, prevFrom: Date, nowMs: number, days: number): Span {
  return { from, to: new Date(nowMs), prevFrom, prevTo: new Date(nowMs - days * 86_400_000) };
}

@Injectable()
export class DashboardService implements OnModuleInit {
  constructor(
    private prisma: PrismaService,
    private settings: SettingsService,
    private reorder: ReorderService,
    private live: LiveService,
  ) {}

  // The dashboard is kept current on the server and pushed to every open screen: any write to these
  // tables re-works it, and it also re-works itself when the business day rolls over (Today resets).
  onModuleInit() {
    this.live.register({
      name: 'dashboard',
      tables: [
        'Document',
        'DocumentItem',
        'DocumentPayment',
        'Return',
        'ReturnItem',
        'Product',
        'ProductFamily',
        'InventoryBatch',
        'InventoryMovement',
      ],
      run: (who) => this.summary(who.role, who.permissions),
      // Today resets at midnight; the "same time yesterday" comparisons slide with the clock, so also
      // re-work it every few minutes while anyone is looking.
      nextChangeAt: (now) => Math.min(startOfDay(addDays(dayKey(new Date(now)), 1)).getTime(), now + 5 * 60_000),
    });
  }

  /**
   * What counts as a sale here, everywhere on the dashboard: an invoice or receipt that is fully PAID,
   * counted on the day it was paid, net of anything returned from it (counted on the day of the return,
   * at what was actually refunded, so the bill-level discount is already taken off). An invoice that is
   * part-paid is not a sale yet; it shows under "unpaid" with what is still owed.
   */
  async summary(role: Role, permissions: string[]) {
    const canSeeSales = has(role, permissions, ['POS', 'INVOICES', 'ANALYTICS', 'REPORTS'] as Module[]);
    const canSeeStock = has(role, permissions, ['INVENTORY'] as Module[]);
    const canSeeProducts = has(role, permissions, ['PRODUCTS', 'MARKETING', 'ANALYTICS', 'REPORTS'] as Module[]);

    const nowMs = Date.now();
    const now = new Date(nowMs);
    const todayKey = dayKey(now);
    const chartStartKey = addDays(todayKey, -(CHART_DAYS - 1));
    const chartStart = startOfDay(chartStartKey);
    const last30 = startOfDay(addDays(todayKey, -29));

    const result: Record<string, unknown> = {};

    if (canSeeSales) {
      // Each window is compared with an equally long one that ends the same distance back from now, so
      // "so far today" is set against "the same hours yesterday", not against a whole finished day.
      const windows = {
        today: spanOf(startOfDay(todayKey), startOfDay(addDays(todayKey, -1)), nowMs, 1),
        week: spanOf(startOfDay(addDays(todayKey, -6)), startOfDay(addDays(todayKey, -13)), nowMs, 7),
        month: spanOf(last30, startOfDay(addDays(todayKey, -59)), nowMs, 30),
        quarter: spanOf(startOfDay(addDays(todayKey, -89)), startOfDay(addDays(todayKey, -179)), nowMs, 90),
      };

      const [totals, returned, soldByDay, returnedByDay, recentIds, unpaid, unpaidPaid, paymentGroups] = await Promise.all([
        this.windowTotals('sales', windows),
        this.windowTotals('returns', windows),
        this.dailyTotals('sales', chartStart),
        this.dailyTotals('returns', chartStart),
        this.prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Document"
          WHERE status IN ('PAID', 'INVOICED') AND type IN ('INVOICE', 'RECEIPT')
          ORDER BY COALESCE("invoicedAt", "createdAt") DESC, id DESC
          LIMIT 10`,

        // Open (invoiced, unpaid) documents: the real count, not a count of whichever ten rows are in "recent sales".
        this.prisma.document.aggregate({ where: { status: DocumentStatus.INVOICED }, _sum: { total: true }, _count: true }),
        this.prisma.documentPayment.aggregate({ where: { document: { status: DocumentStatus.INVOICED } }, _sum: { amount: true } }),

        // How customers paid, before returns (the refund route is not the payment route).
        this.prisma.document.groupBy({
          by: ['paymentMethod'],
          where: { status: DocumentStatus.PAID, type: { in: [DocumentType.INVOICE, DocumentType.RECEIPT] }, paidAt: { gte: last30 } },
          _sum: { total: true },
          _count: { _all: true },
        }),
      ]);

      const recentSales = await this.prisma.document.findMany({
        where: { id: { in: recentIds.map((r) => r.id) } },
        include: {
          customer: { select: { name: true, businessName: true } },
          payments: { select: { amount: true } },
        },
      });
      const order = new Map(recentIds.map((r, i) => [r.id, i]));
      recentSales.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

      const figure = (key: keyof typeof windows) => {
        const sold = totals[key];
        const back = returned[key];
        return {
          total: sold.total - back.total,
          count: sold.count,
          returned: back.total,
          previous: sold.prevTotal - back.prevTotal,
        };
      };

      result.sales = {
        today: figure('today'),
        week: figure('week'),
        month: figure('month'),
        quarter: figure('quarter'),
      };

      result.unpaid = {
        count: unpaid._count,
        total: (unpaid._sum.total || 0) - (unpaidPaid._sum.amount || 0),
      };

      result.paymentMix = paymentGroups
        .filter((g) => g.paymentMethod)
        .map((g) => ({
          method: String(g.paymentMethod),
          count: g._count._all,
          total: g._sum.total || 0,
        }))
        .sort((a, b) => b.total - a.total);

      // Oldest first, ending with today (business calendar), one point per day including days with no sales.
      const byDay = new Map<string, number>();
      for (let i = 0; i < CHART_DAYS; i++) byDay.set(addDays(chartStartKey, i), 0);
      for (const [day, total] of soldByDay) if (byDay.has(day)) byDay.set(day, (byDay.get(day) || 0) + total);
      for (const [day, total] of returnedByDay) if (byDay.has(day)) byDay.set(day, (byDay.get(day) || 0) - total);
      result.chart = Array.from(byDay.entries()).map(([date, total]) => ({ date, total }));

      result.recentSales = recentSales.map((d) => {
        const paid = d.payments.reduce((sum, p) => sum + p.amount, 0);
        return {
          id: d.id,
          customerLabel: d.customer?.businessName || d.customer?.name || d.customerName || 'Walk-in',
          total: d.total,
          status: d.status,
          // Part-paid is not a status of its own (see PLAN item 6); it is an INVOICED document with payments.
          paid: d.status === DocumentStatus.INVOICED ? paid : d.total,
          paymentMethod: d.paymentMethod,
          // The same date the Invoices screen shows. A quote turned into an invoice keeps its old createdAt.
          date: d.invoicedAt ?? d.createdAt,
        };
      });
    }

    if (canSeeStock) {
      const lowStock = await this.lowStockItems();

      result.lowStockCount = lowStock.items.length;
      result.outOfStockCount = lowStock.items.filter((i) => i.stockQuantity <= 0).length;
      result.lowStock = lowStock.items.slice(0, 10);
    }

    if (canSeeProducts) result.topProducts = await this.topProducts(last30);

    return result;
  }

  private static readonly SALE_DOCS = Prisma.sql`d.status = 'PAID' AND d.type IN ('INVOICE', 'RECEIPT')`;

  /** A UTC instant as a value comparable with the (timestamp without time zone, UTC) columns. */
  private static ts(at: Date) {
    return Prisma.sql`(${at.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  }

  /**
   * Totals for every window and the window before it, in one pass over the table.
   * `sales` sums paid documents by paidAt; `returns` sums what was refunded on paid sales by return date.
   */
  private async windowTotals(kind: 'sales' | 'returns', windows: Record<string, Span>) {
    const at = kind === 'sales' ? Prisma.sql`d."paidAt"` : Prisma.sql`r."createdAt"`;
    const amount = kind === 'sales' ? Prisma.sql`d.total` : Prisma.sql`r.total`;
    const ts = DashboardService.ts;

    const columns: Prisma.Sql[] = [];
    for (const [key, w] of Object.entries(windows)) {
      for (const [tag, from, to] of [['cur', w.from, w.to], ['prev', w.prevFrom, w.prevTo]] as const) {
        const inside = Prisma.sql`${at} >= ${ts(from)} AND ${at} <= ${ts(to)}`;
        columns.push(Prisma.sql`COALESCE(SUM(${amount}) FILTER (WHERE ${inside}), 0) AS ${Prisma.raw(`"${key}_${tag}_total"`)}`);
        columns.push(Prisma.sql`COUNT(*) FILTER (WHERE ${inside}) AS ${Prisma.raw(`"${key}_${tag}_count"`)}`);
      }
    }

    const earliest = Object.values(windows).reduce((min, w) => (w.prevFrom < min ? w.prevFrom : min), new Date());
    const from = kind === 'sales'
      ? Prisma.sql`"Document" d`
      : Prisma.sql`"Return" r JOIN "Document" d ON d.id = r."documentId"`;

    const [row] = await this.prisma.$queryRaw<Record<string, bigint | number>[]>`
      SELECT ${Prisma.join(columns)}
      FROM ${from}
      WHERE ${DashboardService.SALE_DOCS} AND ${at} >= ${ts(earliest)}`;

    const n = (name: string) => Number(row[name] ?? 0);
    return Object.fromEntries(
      Object.keys(windows).map((key) => [
        key,
        { total: n(`${key}_cur_total`), count: n(`${key}_cur_count`), prevTotal: n(`${key}_prev_total`) },
      ]),
    ) as Record<string, { total: number; count: number; prevTotal: number }>;
  }

  /** One total per business day (Nairobi, not UTC) since `since`, as [YYYY-MM-DD, total]. */
  private async dailyTotals(kind: 'sales' | 'returns', since: Date): Promise<[string, number][]> {
    const at = kind === 'sales' ? Prisma.sql`d."paidAt"` : Prisma.sql`r."createdAt"`;
    const amount = kind === 'sales' ? Prisma.sql`d.total` : Prisma.sql`r.total`;
    const from = kind === 'sales'
      ? Prisma.sql`"Document" d`
      : Prisma.sql`"Return" r JOIN "Document" d ON d.id = r."documentId"`;

    const rows = await this.prisma.$queryRaw<{ day: string; total: bigint }[]>`
      SELECT to_char((${at} AT TIME ZONE 'UTC' AT TIME ZONE ${BUSINESS_TZ})::date, 'YYYY-MM-DD') AS day,
             SUM(${amount}) AS total
      FROM ${from}
      WHERE ${DashboardService.SALE_DOCS} AND ${at} >= ${DashboardService.ts(since)}
      GROUP BY 1`;

    return rows.map((r) => [r.day, Number(r.total)]);
  }

  /**
   * Best sellers over the last 30 days on the same basis as the totals: paid sales only, each line at
   * what was really charged once the bill-level discount is spread over the lines (the same spreading a
   * return uses), less what came back.
   */
  private async topProducts(since: Date) {
    const ts = DashboardService.ts(since);

    const rows = await this.prisma.$queryRaw<{ id: string; name: string; units: bigint; revenue: bigint }[]>`
      WITH docs AS (
        SELECT d.id, d.discount, COALESCE(SUM(i."lineTotal"), 0) AS gross
        FROM "Document" d
        LEFT JOIN "DocumentItem" i ON i."documentId" = d.id
        WHERE ${DashboardService.SALE_DOCS} AND d."paidAt" >= ${ts}
        GROUP BY d.id, d.discount
      ),
      sold AS (
        SELECT i."productId" AS product_id,
               SUM(i.qty) AS units,
               SUM(CASE WHEN docs.gross > 0
                        THEN ROUND(i."lineTotal"::numeric * GREATEST(0, docs.gross - docs.discount) / docs.gross)
                        ELSE i."lineTotal" END) AS revenue
        FROM "DocumentItem" i
        JOIN docs ON docs.id = i."documentId"
        WHERE i."productId" IS NOT NULL
        GROUP BY i."productId"
      ),
      back AS (
        SELECT ri."productId" AS product_id, SUM(ri.qty) AS units, SUM(ri."lineTotal") AS revenue
        FROM "ReturnItem" ri
        JOIN "Return" r ON r.id = ri."returnId"
        JOIN "Document" d ON d.id = r."documentId"
        WHERE ${DashboardService.SALE_DOCS} AND r."createdAt" >= ${ts} AND ri."productId" IS NOT NULL
        GROUP BY ri."productId"
      )
      SELECT sold.product_id AS id,
             COALESCE(p."displayName", p.name) AS name,
             sold.units - COALESCE(back.units, 0) AS units,
             sold.revenue - COALESCE(back.revenue, 0) AS revenue
      FROM sold
      LEFT JOIN back ON back.product_id = sold.product_id
      JOIN "Product" p ON p.id = sold.product_id
      ORDER BY revenue DESC
      LIMIT 5`;

    return rows
      .map((r) => ({ id: r.id, name: r.name, unitsSold: Number(r.units), revenue: Number(r.revenue) }))
      .filter((r) => r.revenue > 0);
  }

  // Items that have hit their reorder point — worked out from how each one actually sells (see
  // ReorderService), not from one fixed number for everything.
  async lowStockItems() {
    const plan = await this.reorder.plan();
    const rows = plan.items.map((i) => ({
      id: i.id,
      name: i.name,
      stockQuantity: i.onHand,
      unit: i.unit,
      threshold: i.reorderPoint,
      suggestedQty: i.suggestedQty,
      kind: i.kind,
    }));
    return { total: rows.length, items: rows };
  }
}
