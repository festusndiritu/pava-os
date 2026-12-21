'use client';

import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExternalLink, PieChart as PieChartIcon, TrendingUp } from 'lucide-react';
import type { DashboardSummary } from '../../lib/dashboard-api';
import { useReducedMotion } from '../../lib/use-reduced-motion';
import {
  fmtDate,
  money,
  paymentColor,
  paymentLabel,
  plural,
  trendBetween,
  type ChartPoint,
  type PaymentSlice,
} from './dashboard-derive';
import { EmptyState, IconAction, Money, SectionCard, TrendText } from './DashboardPrimitives';

const AXIS_TICK = { fontSize: 12, fill: 'var(--color-ink-600)' };
const TOOLTIP_STYLE = {
  fontSize: 12,
  borderRadius: 6,
  border: '1px solid var(--color-border)',
  boxShadow: 'none',
  backgroundColor: 'var(--color-surface)',
  color: 'var(--color-ink-900)',
};

function shortMoney(value: number) {
  if (Math.abs(value) >= 1_000_000) return `${Math.round(value / 100_000) / 10}m`;
  if (Math.abs(value) >= 1000) return `${Math.round(value / 1000)}k`;
  return String(Math.round(value));
}

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

function RangeToggle({ value, onChange, available }: { value: Range; onChange: (r: Range) => void; available: readonly Range[] }) {
  return (
    <div
      role="group"
      aria-label="Date range"
      className="flex items-center rounded-md border p-0.5"
      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
    >
      {available.map((range) => {
        const active = range === value;

        return (
          <button
            key={range}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(range)}
            className="min-h-8 pointer-coarse:min-h-11 rounded px-2.5 text-xs font-medium transition-colors"
            style={{
              backgroundColor: active ? 'var(--color-surface)' : 'transparent',
              color: active ? 'var(--color-ink-900)' : 'var(--color-ink-600)',
              boxShadow: active ? 'var(--shadow-card)' : undefined,
            }}
          >
            {range}d
          </button>
        );
      })}
    </div>
  );
}

const RANGE_FIGURE = { 7: 'week', 30: 'month', 90: 'quarter' } as const;

/**
 * Bars, not a smoothed line: most days are a handful of sales and some are none, and a curve through
 * that draws multi-day hills where nothing was sold. A day with more returned than sold is drawn
 * below the line in the "bad" colour.
 */
export function SalesTrendChart({ chart, sales }: { chart: ChartPoint[]; sales: NonNullable<DashboardSummary['sales']> }) {
  const [range, setRange] = useState<Range>(30);
  const reduced = useReducedMotion();

  const available = RANGES.filter((r) => chart.length >= r);
  const active: Range = available.includes(range) ? range : (available[available.length - 1] ?? 30);

  // The headline figure and its trend come from the server, so they match the cards and compare equal
  // stretches of time (the day in progress is not set against a finished one).
  const figure = sales[RANGE_FIGURE[active]];
  const trend = trendBetween(figure.total, figure.previous);

  const { rows, daysWithSales, peak } = useMemo(() => {
    const rows = chart.slice(-active);
    const peak = rows.reduce<ChartPoint | null>((best, p) => (!best || p.total > best.total ? p : best), null);
    return { rows, daysWithSales: rows.filter((p) => p.total !== 0).length, peak };
  }, [chart, active]);

  const summary =
    `Net sales per day over the last ${active} days. Total ${money(figure.total)}.` +
    (peak && peak.total > 0 ? ` Best day ${fmtDate(peak.date)} at ${money(peak.total)}.` : '');

  return (
    <SectionCard
      title="Sales trend"
      description={`Paid sales per day, net of returns, last ${active} days`}
      action={<RangeToggle value={active} onChange={setRange} available={available} />}
    >
      {daysWithSales < 1 ? (
        <EmptyState icon={TrendingUp} line={`No sales in the last ${active} days.`} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Money value={figure.total} className="text-2xl font-normal tracking-tight" />
            {trend ? (
              <TrendText trend={trend} comparison={`vs previous ${active} days`} />
            ) : (
              <span className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
                No sales in the previous {active} days to compare with
              </span>
            )}
            {peak && peak.total > 0 && (
              <span className="ml-auto text-xs" style={{ color: 'var(--color-ink-600)' }}>
                Best day {fmtDate(peak.date)} · <span className="num">{money(peak.total)}</span>
              </span>
            )}
          </div>

          <div className="h-56 w-full sm:h-64" role="img" aria-label={summary}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barCategoryGap={active > 30 ? '10%' : '25%'}>
                <XAxis dataKey="date" tickFormatter={fmtDate} tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis tickFormatter={shortMoney} tick={AXIS_TICK} axisLine={false} tickLine={false} width={40} />
                <Tooltip
                  formatter={(v) => [typeof v === 'number' ? money(v) : '—', 'Net sales']}
                  labelFormatter={fmtDate}
                  contentStyle={TOOLTIP_STYLE}
                  cursor={{ fill: 'var(--color-bg)' }}
                />
                <Bar dataKey="total" name="Net sales" radius={[3, 3, 0, 0]} isAnimationActive={!reduced}>
                  {rows.map((row) => (
                    <Cell key={row.date} fill={row.total < 0 ? 'var(--color-status-bad)' : 'var(--color-accent)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </SectionCard>
  );
}

/** A thin trend line under a figure. Accent colour, not green: green is kept for "good news". */
export function Sparkline({ chart, days, id }: { chart: ChartPoint[]; days: number; id: string }) {
  const reduced = useReducedMotion();
  const points = chart.slice(-days);

  if (points.length < 2 || !points.some((p) => p.total > 0)) return null;

  return (
    <div className="h-10 w-full" role="img" aria-label={`Net sales per day for the last ${days} days, ${money(points.reduce((s, p) => s + p.total, 0))} in total`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 0, bottom: 2, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--color-accent)', stopOpacity: 0.18 }} />
              <stop offset="100%" style={{ stopColor: 'var(--color-accent)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {/* Hidden, but it makes the tooltip label points by date instead of by index. */}
          <XAxis dataKey="date" hide />
          <YAxis hide domain={[0, 'dataMax']} />
          <Tooltip
            formatter={(v) => (typeof v === 'number' ? money(v) : '—')}
            labelFormatter={fmtDate}
            contentStyle={{ ...TOOLTIP_STYLE, padding: '4px 8px' }}
            cursor={{ stroke: 'var(--color-border)' }}
          />
          <Area type="monotone" dataKey="total" name="Sales" stroke="var(--color-accent)" strokeWidth={1.5} fill={`url(#${id})`} dot={false} activeDot={{ r: 3 }} isAnimationActive={!reduced} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * A ranked list with a bar behind each name, not a chart: full product names (steel sizes differ only at
 * the end, so cutting a name short makes different products look identical), and nothing to mis-key.
 */
export function TopProductsChart({
  topProducts,
  href,
}: {
  topProducts: NonNullable<DashboardSummary['topProducts']>;
  /** Where "see all" goes; omitted when the user cannot open it. */
  href?: string;
}) {
  const top = Math.max(...topProducts.map((p) => p.revenue), 1);

  return (
    <SectionCard
      title="Revenue by product"
      description="Top sellers, last 30 days, paid sales net of returns"
      action={href ? <IconAction href={href} label="View products" icon={ExternalLink} /> : undefined}
    >
      <ol className="flex flex-col gap-3.5">
        {topProducts.map((p) => (
          <li key={p.id}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm" style={{ color: 'var(--color-ink-900)' }} title={p.name}>
                {p.name}
              </span>
              <span className="num shrink-0 text-sm" style={{ color: 'var(--color-ink-900)' }}>
                {money(p.revenue)}
              </span>
            </div>

            <div className="mt-1.5 flex items-center gap-3">
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-bg)' }} aria-hidden="true">
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, (p.revenue / top) * 100)}%`, backgroundColor: 'var(--color-accent)' }} />
              </div>
              <span className="num shrink-0 text-xs" style={{ color: 'var(--color-ink-600)' }}>
                {p.unitsSold} sold
              </span>
            </div>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

export function PaymentMixChart({ slices, returned = 0 }: { slices: PaymentSlice[]; returned?: number }) {
  const reduced = useReducedMotion();
  const counted = slices.reduce((sum, s) => sum + s.count, 0);
  const total = slices.reduce((sum, s) => sum + s.total, 0);

  const summary = `Payment mix, last 30 days. ${slices
    .map((s) => `${paymentLabel(s.method)} ${total > 0 ? Math.round((s.total / total) * 100) : 0}%`)
    .join(', ')}.`;

  return (
    <SectionCard
      title="Payment mix"
      description={counted > 0 ? `${counted} paid ${plural(counted, 'sale')}, last 30 days` : 'How sales were paid, last 30 days'}
    >
      {slices.length === 0 ? (
        <EmptyState icon={PieChartIcon} line="No settled sales to split yet." />
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="h-40 w-full max-w-[180px] shrink-0" role="img" aria-label={summary}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={slices} dataKey="total" nameKey="method" innerRadius="58%" outerRadius="86%" paddingAngle={2} stroke="none" isAnimationActive={!reduced}>
                  {slices.map((slice) => (
                    <Cell key={slice.method} fill={paymentColor(slice.method)} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v, name) => [typeof v === 'number' ? money(v) : '—', paymentLabel(String(name))]}
                  contentStyle={TOOLTIP_STYLE}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex w-full min-w-0 flex-col gap-2">
            {slices.map((slice) => (
              <li key={slice.method} className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: paymentColor(slice.method) }} />
                <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--color-ink-900)' }}>
                  {paymentLabel(slice.method)}
                </span>
                <span className="num shrink-0 text-xs" style={{ color: 'var(--color-ink-600)' }}>
                  {total > 0 ? `${Math.round((slice.total / total) * 100)}%` : '—'} · {money(slice.total)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {returned > 0 && (
        <p className="mt-3 text-xs" style={{ color: 'var(--color-ink-600)' }}>
          How customers paid, before {money(returned)} returned in the same period.
        </p>
      )}
    </SectionCard>
  );
}
