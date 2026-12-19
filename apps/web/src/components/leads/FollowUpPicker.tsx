'use client';

import type { FollowUpHint } from '../../lib/leads-api';
import { FOLLOW_UP_CHOICES, fmtDay, resolveFollowUp } from '../../lib/lead-follow-up';
import { todayLocalISO } from '../../lib/format';

/** KEEP leaves the lead's current follow-up alone; NONE clears it; the rest set a rough or exact date. */
export type PickerChoice = FollowUpHint | 'NONE' | 'KEEP';
export interface PickerValue {
  choice: PickerChoice;
  date: string;
}

export const EMPTY_PICK: PickerValue = { choice: 'NONE', date: '' };

/** What to send for a pick, or undefined when the follow-up should stay as it is (or the date is still missing). */
export function pickToPayload(v: PickerValue): { followUpAt: string | null; followUpHint: FollowUpHint | null } | undefined {
  if (v.choice === 'KEEP') return undefined;
  if (v.choice === 'NONE') return { followUpAt: null, followUpHint: null };
  if (v.choice === 'DATE') return v.date ? { followUpAt: v.date, followUpHint: 'DATE' } : undefined;
  return { followUpAt: resolveFollowUp(v.choice), followUpHint: v.choice };
}

export function FollowUpPicker({ value, onChange, allowKeep, keepLabel = 'Keep as is' }: { value: PickerValue; onChange: (next: PickerValue) => void; allowKeep?: boolean; keepLabel?: string }) {
  const chips: { key: PickerChoice; label: string }[] = [
    ...(allowKeep ? [{ key: 'KEEP' as const, label: keepLabel }] : []),
    ...FOLLOW_UP_CHOICES,
    { key: 'NONE', label: 'No date' },
  ];
  const resolved = value.choice !== 'KEEP' && value.choice !== 'NONE' && value.choice !== 'DATE' ? resolveFollowUp(value.choice) : null;

  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Next follow-up">
        {chips.map((c) => {
          const on = value.choice === c.key;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ ...value, choice: c.key })}
              className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs font-medium"
              style={{
                borderColor: on ? 'var(--color-accent)' : 'var(--color-border)',
                backgroundColor: on ? 'var(--color-accent-soft)' : 'transparent',
                color: on ? 'var(--color-accent)' : 'var(--color-ink-600)',
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {value.choice === 'DATE' && (
        <input
          type="date"
          aria-label="Follow-up date"
          min={todayLocalISO()}
          value={value.date}
          onChange={(e) => onChange({ ...value, date: e.target.value })}
          className="mt-2 w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }}
        />
      )}
      {resolved && (
        <p className="mt-1.5 text-xs" style={{ color: 'var(--color-ink-600)' }}>
          Around {fmtDay(resolved)}
        </p>
      )}
    </div>
  );
}
