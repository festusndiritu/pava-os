'use client';

import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  FileText,
  PackagePlus,
  PackageSearch,
  Receipt,
  RefreshCw,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import type { ModuleKey } from '../../lib/constants';
import { useEffect, useState } from 'react';
import type { DashboardSummary } from '../../lib/dashboard-api';
import type { LiveStatus } from '../../lib/live';
import {
  attentionItems,
  firstName,
  greetingFor,
  type AttentionItem,
} from './dashboard-derive';
import { Skeleton } from './DashboardPrimitives';

const ICONS = {
  stock: PackageSearch,
  credit: Wallet,
  invoice: Receipt,
} as const;

const QUICK_ACTIONS: {
  module: ModuleKey;
  href: string;
  label: string;
  icon: LucideIcon;
  primary?: boolean;
}[] = [
  { module: 'POS', href: '/pos', label: 'New sale', icon: ShoppingCart, primary: true },
  { module: 'QUOTES', href: '/quotes', label: 'New quote', icon: FileText },
  { module: 'INVENTORY', href: '/inventory', label: 'Receive stock', icon: PackagePlus },
];

function QuickAction({
  href,
  label,
  icon: Icon,
  primary,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className="flex min-h-10 pointer-coarse:min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors hover:brightness-95"
      style={
        primary
          ? {
              backgroundColor: 'var(--color-accent)',
              borderColor: 'var(--color-accent)',
              color: 'var(--color-on-accent)',
            }
          : {
              backgroundColor: 'var(--color-surface)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-ink-900)',
            }
      }
    >
      <Icon size={15} strokeWidth={2} />
      {label}
    </Link>
  );
}

/** One flagged thing, as a plain text link on the banner's own row: no box of its own. */
function AttentionLink({ item, linked }: { item: AttentionItem; linked: boolean }) {
  const dot = item.tone === 'bad' ? 'var(--color-status-bad)' : 'var(--color-status-warn)';

  const body = (
    <span className="group inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-2 text-sm" style={{ color: 'var(--color-ink-900)' }}>
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />
      <span className="min-w-0">{item.label}</span>
      {linked && <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" className="shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />}
    </span>
  );

  if (!linked) return body;

  return (
    <Link href={item.href} title={`Open ${item.href.split('?')[0].replace('/', '')}`} className="block rounded-md hover:underline">
      {body}
    </Link>
  );
}

/** Re-renders once a minute so the greeting and date turn over at noon, evening and midnight. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  return now;
}

/**
 * Whether what is on screen is being kept current. Always a word as well as a colour, so it reads
 * without colour vision and to a screen reader (aria-live announces a change, not every update).
 */
function LiveIndicator({
  status,
  fallback,
  hasError,
  refreshing,
  onReload,
}: {
  status: LiveStatus;
  /** The numbers came from a one-off load because the live stream never delivered. */
  fallback: boolean;
  hasError: boolean;
  refreshing: boolean;
  onReload: () => void;
}) {
  const live = status === 'live' && !fallback && !hasError;
  const needsReload = fallback || hasError;

  const label = hasError
    ? "Couldn't load"
    : fallback
      ? 'Not live'
      : status === 'live'
        ? 'Live'
        : status === 'connecting'
          ? 'Connecting…'
          : 'Reconnecting…';

  const dot = hasError
    ? 'var(--color-status-bad)'
    : live
      ? 'var(--color-status-ok)'
      : 'var(--color-status-warn)';

  // Quiet while all is well: a small outlined pill, like a status tag. It only becomes a button when
  // there is something the user can do about it.
  return (
    <div className="flex items-center gap-2 text-xs" style={{ color: hasError ? 'var(--color-status-bad)' : 'var(--color-ink-600)' }}>
      <span
        className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5"
        style={{ borderColor: 'var(--color-border)' }}
        role="status"
        aria-live="polite"
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${live ? '' : 'animate-pulse motion-reduce:animate-none'}`}
          style={{ backgroundColor: dot }}
        />
        {label}
      </span>

      {needsReload && (
        <button
          type="button"
          onClick={onReload}
          disabled={refreshing}
          className="flex min-h-8 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-2.5 font-medium transition-colors disabled:opacity-60"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface)' }}
        >
          <RefreshCw size={13} strokeWidth={2} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
          {refreshing ? 'Loading…' : 'Reload'}
        </button>
      )}
    </div>
  );
}

/** Greeting, quick actions, and the "needs attention" strip. */
export function OverviewHeader({
  userName,
  data,
  hasPermission,
  status,
  fallback,
  refreshing,
  hasError,
  onReload,
}: {
  userName: string;
  data: DashboardSummary | null;
  hasPermission: (module: ModuleKey) => boolean;
  status: LiveStatus;
  fallback: boolean;
  refreshing: boolean;
  hasError: boolean;
  onReload: () => void;
}) {
  const clock = useMinuteClock();
  const items = attentionItems(data);
  const actions = QUICK_ACTIONS.filter((a) => hasPermission(a.module));

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(clock);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="text-2xl font-normal tracking-tight sm:text-[28px] sm:leading-9" style={{ color: 'var(--color-ink-900)' }}>
            {greetingFor(clock)}, <span style={{ color: 'var(--color-accent)' }}>{firstName(userName)}</span>
          </h1>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {/* The top bar already shows the date from md up. */}
            <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              <span className="md:hidden">{dateLabel} · </span>
              Here&apos;s how the shop is doing.
            </p>
            <LiveIndicator status={status} fallback={fallback} hasError={hasError} refreshing={refreshing} onReload={onReload} />
          </div>
        </div>

        {actions.length > 0 && (
          <div className="-mx-1 flex max-w-full flex-nowrap gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            {actions.map((a) => (
              <QuickAction key={a.href} {...a} />
            ))}
          </div>
        )}
      </div>

      {!data && !hasError && <Skeleton className="h-11 w-full" />}

      {data && items.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border px-4 py-1.5"
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
        >
          <p className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
            <CircleAlert size={15} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-status-warn)' }} />
            Needs attention
          </p>
          {items.map((item) => (
            <AttentionLink key={item.id} item={item} linked={hasPermission(item.module)} />
          ))}
        </div>
      )}

      {data && items.length === 0 && (
        <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-ink-600)' }}>
          <CheckCircle2 size={15} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-status-ok)' }} />
          All clear. Nothing is flagged right now.
        </p>
      )}
    </div>
  );
}
