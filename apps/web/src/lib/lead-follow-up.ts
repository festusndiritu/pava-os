import type { FollowUpHint, Lead, TouchType } from './leads-api';

/** A lead with no planned follow-up and no contact for this long counts as gone quiet. */
export const QUIET_DAYS = 30;

export const FOLLOW_UP_CHOICES: { key: FollowUpHint; label: string }[] = [
  { key: 'TOMORROW', label: 'Tomorrow' },
  { key: 'THIS_WEEK', label: 'This week' },
  { key: 'NEXT_WEEK', label: 'Next week' },
  { key: 'TWO_WEEKS', label: 'In 2 weeks' },
  { key: 'END_OF_MONTH', label: 'End of month' },
  { key: 'NEXT_MONTH', label: 'Next month' },
  { key: 'LATER', label: 'Later' },
  { key: 'DATE', label: 'Pick a date' },
];

export const TOUCH_LABELS: Record<TouchType, string> = {
  VISIT: 'Visit',
  CALL: 'Call',
  WHATSAPP: 'WhatsApp',
  PRICES_SENT: 'Prices sent',
  OTHER: 'Other',
};

const pad = (n: number) => String(n).padStart(2, '0');

export function dayISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The calendar day of a stored date (or ISO string) as a local date, ignoring the time zone shift. */
export function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Turns a quick choice into a rough date: soft nudges, not promises. */
export function resolveFollowUp(hint: Exclude<FollowUpHint, 'DATE'>, from = new Date()): string {
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const dow = today.getDay(); // 0 = Sunday
  const nextMonday = addDays(today, ((8 - dow) % 7) || 7);
  switch (hint) {
    case 'TOMORROW':
      return dayISO(addDays(today, 1));
    case 'THIS_WEEK':
      return dayISO(dow >= 1 && dow <= 4 ? addDays(today, 5 - dow) : nextMonday);
    case 'NEXT_WEEK':
      return dayISO(nextMonday);
    case 'TWO_WEEKS':
      return dayISO(addDays(today, 14));
    case 'END_OF_MONTH': {
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return dayISO(end.getTime() > today.getTime() ? end : new Date(today.getFullYear(), today.getMonth() + 2, 0));
    }
    case 'NEXT_MONTH':
      return dayISO(new Date(today.getFullYear(), today.getMonth() + 1, 1));
    case 'LATER':
      return dayISO(addDays(today, 60));
  }
}

export function fmtDay(iso: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(parseDay(iso));
}

function fmtShort(iso: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(parseDay(iso));
}

export function daysFromToday(iso: string): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDay(iso).getTime() - today.getTime()) / 86_400_000);
}

export function daysSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export function ago(iso: string): string {
  const d = daysSince(iso);
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d}d ago`;
  if (d < 60) return `${Math.floor(d / 7)}w ago`;
  return `${Math.floor(d / 30)}mo ago`;
}

export function isQuiet(lead: Lead): boolean {
  return lead.status !== 'DORMANT' && !lead.followUpAt && daysSince(lead.lastContactAt) >= QUIET_DAYS;
}

/** Needs attention now: a follow-up is due or overdue, or the lead has gone quiet. */
export function isDue(lead: Lead): boolean {
  if (lead.status === 'DORMANT') return false;
  if (lead.followUpAt) return daysFromToday(lead.followUpAt) <= 0;
  return isQuiet(lead);
}

export function followUpInfo(lead: Lead): { label: string; color: string } {
  const muted = 'var(--color-ink-600)';
  if (!lead.followUpAt) {
    if (isQuiet(lead)) return { label: `Quiet ${daysSince(lead.lastContactAt)} days`, color: 'var(--color-status-warn)' };
    return { label: 'No date', color: muted };
  }
  const diff = daysFromToday(lead.followUpAt);
  const soft = lead.followUpHint && lead.followUpHint !== 'DATE' ? FOLLOW_UP_CHOICES.find((c) => c.key === lead.followUpHint)?.label : null;
  if (diff < 0) return { label: `Overdue · ${fmtShort(lead.followUpAt)}`, color: 'var(--color-status-bad)' };
  if (diff === 0) return { label: 'Today', color: 'var(--color-status-warn)' };
  if (diff === 1) return { label: 'Tomorrow', color: 'var(--color-ink-900)' };
  return { label: soft ? `${soft} · ${fmtShort(lead.followUpAt)}` : fmtShort(lead.followUpAt), color: 'var(--color-ink-900)' };
}
