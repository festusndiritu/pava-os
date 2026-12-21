import type { ModuleKey } from '../../lib/constants';
import type { DashboardSummary } from '../../lib/dashboard-api';

import { money as moneyLabel } from '../../lib/format';

export type ChartPoint = { date: string; total: number };

export { money } from '../../lib/format';

/** Accepts both full timestamps and the API's date-only chart keys. */
export function fmtDate(iso: string) {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(iso);

  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function plural(n: number, one: string, many = `${one}s`) {
  return n === 1 ? one : many;
}

export function greetingFor(date: Date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function firstName(fullName: string) {
  const first = fullName.trim().split(/\s+/)[0];
  return first || fullName;
}

export interface Trend {
  pct: number;
  direction: 'up' | 'down' | 'flat';
}

/** Percentage change, or null when it cannot honestly be calculated — a zero (or missing) baseline has no meaningful "% ahead". */
export function trendBetween(current: number, previous: number): Trend | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }

  const change = Math.round(((current - previous) / previous) * 100);

  return {
    pct: Math.abs(change),
    direction: change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
  };
}

export type AttentionTone = 'warn' | 'bad' | 'neutral';

export interface AttentionItem {
  id: string;
  icon: 'stock' | 'credit' | 'invoice';
  label: string;
  tone: AttentionTone;
  href: string;
  module: ModuleKey;
}

/** Everything here is counted from data the summary endpoint already returns. */
export function attentionItems(data: DashboardSummary | null): AttentionItem[] {
  if (!data) return [];

  const items: AttentionItem[] = [];

  const lowStockCount = data.lowStockCount ?? 0;
  const outOfStock = data.outOfStockCount ?? 0;

  if (lowStockCount > 0) {
    items.push({
      id: 'low-stock',
      icon: 'stock',
      label:
        `${lowStockCount} ${plural(lowStockCount, 'item')} running low` +
        (outOfStock > 0 ? ` · ${outOfStock} out of stock` : ''),
      tone: outOfStock > 0 ? 'bad' : 'warn',
      href: '/inventory?filter=low',
      module: 'INVENTORY',
    });
  }

  if (data.unpaid && data.unpaid.count > 0) {
    const { count, total } = data.unpaid;

    items.push({
      id: 'unpaid',
      icon: 'invoice',
      label: `${count} unpaid ${plural(count, 'invoice')} · ${moneyLabel(total)}`,
      tone: 'warn',
      href: '/invoices',
      module: 'INVOICES',
    });
  }

  return items;
}

export type PaymentSlice = NonNullable<DashboardSummary['paymentMix']>[number];

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Cash',
  MPESA: 'M-Pesa',
  CARD: 'Card',
  CREDIT: 'On account',
  STORE_CREDIT: 'Store credit',
  MIXED: 'Split payment',
};

export function paymentLabel(method: string) {
  return PAYMENT_LABELS[method] ?? method;
}

// One colour per method, all different, none of them a status colour.
const PAYMENT_COLORS: Record<string, string> = {
  CASH: 'var(--color-chart-1)',
  MPESA: 'var(--color-chart-3)',
  CARD: 'var(--color-chart-4)',
  MIXED: 'var(--color-chart-2)',
  CREDIT: 'var(--color-chart-6)',
  STORE_CREDIT: 'var(--color-chart-5)',
};

export function paymentColor(method: string) {
  return PAYMENT_COLORS[method] ?? 'var(--color-chart-5)';
}

export function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
