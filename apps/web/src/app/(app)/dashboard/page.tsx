'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Boxes, ExternalLink, Receipt, TrendingUp } from 'lucide-react';
import { useAuth } from '../../../lib/auth-context';
import { ApiError } from '../../../lib/api';
import { dashboardApi, type DashboardSummary } from '../../../lib/dashboard-api';
import { useLive } from '../../../lib/live';
import { OverviewHeader } from '../../../components/dashboard/OverviewHeader';
import { PaymentMixChart, SalesTrendChart, Sparkline, TopProductsChart } from '../../../components/dashboard/DashboardCharts';
import {
  Badge,
  EmptyState,
  IconAction,
  KpiCell,
  KpiStrip,
  ListRow,
  Money,
  SectionCard,
  SectionLink,
  SectionSkeleton,
  Skeleton,
} from '../../../components/dashboard/DashboardPrimitives';
import { fmtDate, money, plural, trendBetween } from '../../../components/dashboard/dashboard-derive';

const SALE_STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  PAID: { label: 'Paid', tone: 'ok' },
  INVOICED: { label: 'Unpaid', tone: 'warn' },
  CANCELLED: { label: 'Cancelled', tone: 'bad' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
};

/**
 * The dashboard is pushed by the server (see lib/live.ts), so there is nothing to fetch. If the live
 * stream has delivered nothing after this long (a proxy that buffers it, an old API), load it once the
 * ordinary way so the screen is never left empty.
 */
const FALLBACK_AFTER_MS = 6_000;

/** "3 sales", and what was taken back out of the figure when something was returned. */
function salesSub(figure: { count: number; returned: number }) {
  const sales = `${figure.count} ${plural(figure.count, 'sale')}`;
  return figure.returned > 0 ? `${sales} · ${money(figure.returned)} returned` : sales;
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.status >= 500) return 'The server ran into a problem. Please try again in a moment.';
  if (error instanceof ApiError && error.status === 403) return "You don't have access to the dashboard.";
  return 'Check your connection and try again.';
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { data: pushed, status } = useLive<DashboardSummary>('dashboard');
  const [fallback, setFallback] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadOnce = useCallback(async () => {
    setRefreshing(true);
    try {
      setFallback(await dashboardApi.summary());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (pushed) return;
    const timer = window.setTimeout(() => void loadOnce(), FALLBACK_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pushed, loadOnce]);

  // A pushed result always wins: it is newer than anything loaded once.
  const data = pushed ?? fallback;

  if (!user) return null;

  const nothingToShow = data && !data.sales && !data.lowStock && !data.recentSales && !data.topProducts;

  const sales = data?.sales;
  const todayTrend = sales ? trendBetween(sales.today.total, sales.today.previous) : null;
  const weekTrend = sales ? trendBetween(sales.week.total, sales.week.previous) : null;
  const monthTrend = sales ? trendBetween(sales.month.total, sales.month.previous) : null;
  const lowStockCount = data?.lowStockCount ?? 0;
  const outOfStockCount = data?.outOfStockCount ?? 0;
  const lowStockShown = data?.lowStock?.length ?? 0;

  const statCount = (data?.sales ? 3 : 0) + (data?.lowStock ? 1 : 0);
  const salesHref = hasPermission('INVOICES') ? '/invoices' : undefined;

  const loading = !data && !error;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 p-4 sm:p-6">
      <OverviewHeader
        userName={user.name}
        data={data}
        hasPermission={hasPermission}
        status={status}
        fallback={!pushed && !!fallback}
        refreshing={refreshing}
        hasError={!!error && !data}
        onReload={() => void loadOnce()}
      />

      {error && !data && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border p-4"
          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
            style={{ backgroundColor: 'var(--color-status-badSoft)', color: 'var(--color-status-bad)' }}
          >
            <AlertTriangle size={16} strokeWidth={2} />
          </span>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
              We couldn&apos;t load the dashboard
            </p>
            <p className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
              {error}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadOnce()}
            disabled={refreshing}
            className="min-h-10 pointer-coarse:min-h-11 rounded-lg border px-3.5 text-sm font-medium disabled:opacity-60"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface)' }}
          >
            {refreshing ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}

      {loading && (
        <>
          <Skeleton className="h-36 rounded-xl" />
          <SectionSkeleton heightClass="h-64" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionSkeleton heightClass="h-56" />
            <SectionSkeleton heightClass="h-56" />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionSkeleton heightClass="h-48" />
            <SectionSkeleton heightClass="h-48" />
          </div>
        </>
      )}

      {nothingToShow && (
        <div
          className="rounded-lg border p-8 text-center"
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        >
          <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
            Nothing to show yet.
          </p>
        </div>
      )}

      {data && statCount > 0 && (
        <KpiStrip columns={statCount}>
          {data.sales && (
            <>
              <KpiCell
                label="Today"
                value={<Money value={data.sales.today.total} />}
                context={salesSub(data.sales.today)}
                trend={todayTrend}
                trendComparison="vs same time yesterday"
                trendNote="No sales by this time yesterday"
                href={salesHref}
              />

              <KpiCell
                label="Last 7 days"
                value={<Money value={data.sales.week.total} />}
                context={salesSub(data.sales.week)}
                trend={weekTrend}
                trendComparison="vs previous 7 days"
                trendNote="No sales in the previous 7 days"
                footer={data.chart ? <Sparkline chart={data.chart} days={7} id="spark-7" /> : undefined}
                href={salesHref}
              />

              <KpiCell
                label="Last 30 days"
                value={<Money value={data.sales.month.total} />}
                context={salesSub(data.sales.month)}
                trend={monthTrend}
                trendComparison="vs previous 30 days"
                trendNote="No sales in the previous 30 days"
                footer={data.chart ? <Sparkline chart={data.chart} days={30} id="spark-30" /> : undefined}
                href={salesHref}
              />
            </>
          )}

          {data.lowStock && (
            <KpiCell
              label="Low stock"
              value={<span className="num">{lowStockCount}</span>}
              context={
                outOfStockCount > 0
                  ? `${outOfStockCount} out of stock`
                  : `${plural(lowStockCount, 'item')} at or below threshold`
              }
              href={hasPermission('INVENTORY') ? '/inventory?filter=low' : undefined}
            />
          )}
        </KpiStrip>
      )}

      {data?.chart && data.sales && <SalesTrendChart chart={data.chart} sales={data.sales} />}

      {(data?.topProducts || data?.paymentMix) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data?.topProducts &&
            (data.topProducts.length > 0 ? (
              <TopProductsChart
                topProducts={data.topProducts}
                href={hasPermission('PRODUCTS') ? '/products' : undefined}
              />
            ) : (
              <SectionCard
                title="Revenue by product"
                description="Top sellers, last 30 days"
              >
                <EmptyState icon={TrendingUp} line="Nothing sold in the last 30 days." />
              </SectionCard>
            ))}

          {data?.paymentMix && <PaymentMixChart slices={data.paymentMix} returned={data.sales?.month.returned ?? 0} />}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {data?.lowStock && (
          <SectionCard
            title="Low stock"
            description={
              lowStockCount > lowStockShown
                ? `Showing ${lowStockShown} of ${lowStockCount} · largest shortfall first`
                : 'At or below the reorder threshold'
            }
            action={
              <IconAction
                href="/inventory?filter=low"
                label="View inventory"
                icon={ExternalLink}
              />
            }
          >
            <div className="flex flex-col">
              {data.lowStock.length === 0 && (
                <EmptyState icon={Boxes} line="Every product is above its reorder threshold." />
              )}

              {data.lowStock.map((p) => (
                <ListRow
                  key={p.id}
                  href="/inventory?filter=low"
                  marker={
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          p.stockQuantity <= 0 ? 'var(--color-status-bad)' : 'var(--color-status-warn)',
                      }}
                    />
                  }
                  title={p.name}
                  meta={
                    p.kind === 'family' ? (
                      <Badge label="Family total" tone="neutral" />
                    ) : (
                      `Threshold ${p.threshold} ${p.unit}`
                    )
                  }
                  value={`${p.stockQuantity} ${p.unit}`}
                  valueTone={p.stockQuantity <= 0 ? 'var(--color-status-bad)' : 'var(--color-status-warn)'}
                />
              ))}
            </div>

            {lowStockCount > lowStockShown && (
              <SectionLink href="/inventory?filter=low" label={`View all ${lowStockCount} low-stock items`} />
            )}
          </SectionCard>
        )}

        {data?.recentSales && (
          <SectionCard
            title="Recent sales"
            description="Latest invoices and receipts"
            action={
              hasPermission('INVOICES') ? (
                <IconAction href="/invoices" label="View invoices" icon={ExternalLink} />
              ) : undefined
            }
          >
            <div className="flex flex-col">
              {data.recentSales.length === 0 && (
                <EmptyState icon={Receipt} line="Sales will appear here as they are rung up." />
              )}

              {data.recentSales.map((s) => {
                // Part-paid is not a status of its own: it is an open invoice with money against it.
                const partPaid = s.status === 'INVOICED' && s.paid > 0;
                const status = partPaid ? { label: 'Part-paid', tone: 'warn' as const } : SALE_STATUS[s.status];
                const owing = s.status === 'INVOICED' ? s.total - s.paid : 0;

                return (
                  <ListRow
                    key={s.id}
                    href={salesHref}
                    title={s.customerLabel}
                    meta={
                      <>
                        {status && <Badge label={status.label} tone={status.tone} />}

                        <span className="truncate">
                          {fmtDate(s.date)}
                          {s.paymentMethod ? ` · ${s.paymentMethod}` : ''}
                          {owing > 0 ? ` · ${money(owing)} owing` : ''}
                        </span>
                      </>
                    }
                    value={money(s.total)}
                  />
                );
              })}
            </div>

            {hasPermission('INVOICES') && <SectionLink href="/invoices" label="All invoices" />}
          </SectionCard>
        )}
      </div>
    </div>
  );
}
