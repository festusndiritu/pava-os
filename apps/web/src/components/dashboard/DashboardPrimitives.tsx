'use client';

import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from 'lucide-react';
import { money, type Trend } from './dashboard-derive';

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad';

const TONE: Record<Tone, { fg: string; soft: string }> = {
  neutral: { fg: 'var(--color-accent)', soft: 'var(--color-accent-soft)' },
  ok: { fg: 'var(--color-status-ok)', soft: 'var(--color-status-okSoft)' },
  warn: { fg: 'var(--color-status-warn)', soft: 'var(--color-status-warnSoft)' },
  bad: { fg: 'var(--color-status-bad)', soft: 'var(--color-status-badSoft)' },
};

export function toneColors(tone: Tone) {
  return TONE[tone];
}

/**
 * A section of the page: a quiet title, a muted line under it, then the content. `icon` and `iconTone`
 * are still accepted (analytics and reports pass them) but no longer drawn: a tinted icon chip on
 * every card made the headings compete with the figures.
 */
export function SectionCard({
  title,
  description,
  action,
  children,
  className = '',
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  iconTone?: Tone;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col rounded-xl border p-4 sm:p-5 ${className}`}
      style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
    >
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--color-ink-600)' }}>
              {description}
            </p>
          )}
        </div>
        {action && <div className="flex shrink-0 items-center gap-1">{action}</div>}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** Icon-only link with a native tooltip and a touch-sized hit area. */
export function IconAction({ href, label, icon: Icon }: { href: string; label: string; icon: LucideIcon }) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={label}
      className="flex icon-btn shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--color-bg)]"
      style={{ color: 'var(--color-ink-600)' }}
    >
      <Icon size={15} strokeWidth={1.75} />
    </Link>
  );
}

export function SectionLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="mt-4 inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--color-accent)' }}>
      {label} <ArrowRight size={12} strokeWidth={2} />
    </Link>
  );
}

/** "KSh" small and muted, the number large: the eye reads the amount, not the currency. */
export function Money({ value, className = '' }: { value: number; className?: string }) {
  const text = money(value);
  const space = text.indexOf(' ');
  const prefix = space > 0 ? text.slice(0, space) : '';
  const amount = space > 0 ? text.slice(space + 1) : text;

  return (
    <span className={`num whitespace-nowrap ${className}`}>
      {prefix && (
        <span className="mr-1 align-baseline text-[0.55em]" style={{ color: 'var(--color-ink-600)' }}>
          {prefix}
        </span>
      )}
      {amount}
    </span>
  );
}

/** Direction in words and an arrow, coloured by whether it is good news; the comparison stays muted. */
export function TrendText({ trend, comparison, className = '' }: { trend: Trend; comparison: string; className?: string }) {
  const flat = trend.direction === 'flat';
  const up = trend.direction === 'up';
  const fg = flat ? 'var(--color-ink-600)' : up ? 'var(--color-status-ok)' : 'var(--color-status-bad)';
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 text-xs ${className}`} style={{ color: 'var(--color-ink-600)' }}>
      <span className="num inline-flex shrink-0 items-center gap-0.5 font-medium" style={{ color: fg }}>
        <Icon size={13} strokeWidth={2} aria-hidden="true" />
        {flat ? 'level' : `${trend.pct}%`}
      </span>
      <span className="truncate">{comparison}</span>
    </span>
  );
}

/** Kept for any page still using the pill form. */
export function TrendPill({ trend, comparison, className = 'mt-2' }: { trend: Trend; comparison: string; className?: string }) {
  return <TrendText trend={trend} comparison={comparison} className={className} />;
}

/**
 * The headline figures as one card with hairline dividers, not a row of separate cards. The gap shows
 * the card's border colour through, so the dividers stay correct however the cells wrap.
 */
export function KpiStrip({ columns, children }: { columns: number; children: React.ReactNode }) {
  // Written out in full so Tailwind can see every class.
  const cols: Record<number, string> = {
    1: 'grid-cols-1',
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  };
  return (
    <div
      className={`grid gap-px overflow-hidden rounded-xl border ${cols[columns] ?? cols[4]}`}
      style={{ backgroundColor: 'var(--color-border)', borderColor: 'var(--color-border)' }}
    >
      {children}
    </div>
  );
}

export function KpiCell({
  label,
  value,
  context,
  trend,
  trendComparison,
  trendNote,
  footer,
  href,
}: {
  label: string;
  /** Pass <Money/> for amounts. */
  value: React.ReactNode;
  /** One muted line under the figure: a count, a breakdown, a reason. */
  context?: React.ReactNode;
  trend?: Trend | null;
  trendComparison?: string;
  /** Said in the trend's place when there is nothing to compare with, so the line never just goes quiet. */
  trendNote?: string;
  footer?: React.ReactNode;
  /** Makes the whole cell a link. Omit when the user cannot open the destination. */
  href?: string;
}) {
  const body = (
    <div className="flex h-full min-w-0 flex-col p-4 sm:p-5" style={{ backgroundColor: 'var(--color-surface)' }}>
      <div className="flex items-center gap-2">
        <p className="truncate text-[11px] uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.08em' }}>
          {label}
        </p>
        {href && (
          <ArrowUpRight
            size={13}
            strokeWidth={1.75}
            aria-hidden="true"
            style={{ color: 'var(--color-ink-600)' }}
            className="ml-auto shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
          />
        )}
      </div>

      <p className="num mt-2 break-words text-2xl font-normal tracking-tight sm:text-[28px] sm:leading-9" style={{ color: 'var(--color-ink-900)' }}>
        {value}
      </p>

      {context && (
        <p className="mt-1 break-words text-xs" style={{ color: 'var(--color-ink-600)' }}>
          {context}
        </p>
      )}

      {trendComparison && (
        <div className="mt-2 flex min-h-5 items-center">
          {trend ? (
            <TrendText trend={trend} comparison={trendComparison} />
          ) : (
            <span className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
              {trendNote ?? 'Nothing to compare with yet'}
            </span>
          )}
        </div>
      )}

      {footer && <div className="mt-auto pt-3">{footer}</div>}
    </div>
  );

  if (!href) return body;

  return (
    <Link href={href} aria-label={`${label}`} className="group block min-w-0 transition-colors hover:[&>div]:bg-[var(--color-bg)]">
      {body}
    </Link>
  );
}

/** A single figure card, for pages (analytics, reports) that lay their figures out themselves. */
export function StatCard({
  label,
  value,
  sub,
  trend,
  trendComparison,
  trendNote,
  footer,
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: LucideIcon;
  tone?: Tone;
  trend?: Trend | null;
  trendComparison?: string;
  trendNote?: string;
  footer?: React.ReactNode;
  href?: string;
}) {
  return (
    <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--color-border)' }}>
      <KpiCell label={label} value={value} context={sub} trend={trend} trendComparison={trendComparison} trendNote={trendNote} footer={footer} href={href} />
    </div>
  );
}

export function ListRow({
  marker,
  title,
  meta,
  value,
  valueTone,
  action,
  href,
}: {
  marker?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  value: React.ReactNode;
  valueTone?: string;
  action?: React.ReactNode;
  href?: string;
}) {
  const className = `flex items-center gap-3 border-b py-2.5 last:border-b-0 last:pb-0${
    href ? ' -mx-2 rounded-md px-2 transition-colors hover:bg-[var(--color-bg)]' : ''
  }`;

  const content = (
    <>
      {marker}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm" style={{ color: 'var(--color-ink-900)' }}>
          {title}
        </p>
        {meta && (
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs" style={{ color: 'var(--color-ink-600)' }}>
            {meta}
          </p>
        )}
      </div>
      <span className="num shrink-0 whitespace-nowrap text-sm" style={{ color: valueTone ?? 'var(--color-ink-900)' }}>
        {value}
      </span>
      {action}
    </>
  );

  if (href) {
    return (
      <Link href={href} className={className} style={{ borderColor: 'var(--color-border)' }}>
        {content}
      </Link>
    );
  }

  return (
    <div className={className} style={{ borderColor: 'var(--color-border)' }}>
      {content}
    </div>
  );
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const colors = TONE[tone];
  return (
    <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ backgroundColor: colors.soft, color: colors.fg }}>
      {label}
    </span>
  );
}

/** Placeholder block. Pulses, unless the user has asked for reduced motion. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg motion-reduce:animate-none ${className}`}
      style={{ backgroundColor: 'var(--color-border)' }}
    />
  );
}

export function SectionSkeleton({ heightClass = 'h-64' }: { heightClass?: string }) {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col gap-4 rounded-xl border p-4 sm:p-5"
      style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
    >
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-2.5 w-40" />
      </div>
      <Skeleton className={`${heightClass} w-full`} />
    </div>
  );
}

export function EmptyState({ icon: Icon, line }: { icon: LucideIcon; line: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 py-8 text-center">
      <Icon size={20} strokeWidth={1.5} style={{ color: 'var(--color-ink-400)' }} />
      <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
        {line}
      </p>
    </div>
  );
}
