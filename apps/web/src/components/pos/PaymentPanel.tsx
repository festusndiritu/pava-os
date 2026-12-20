'use client';

import { NumericInput } from '../ui/inputs';
import { Modal } from '../ui/Modal';
import { money } from '../../lib/format';
import type { PaymentLine, PosPaymentMethod } from '../../lib/pos-api';

export type PayMode = PosPaymentMethod | 'SPLIT';

export interface PaymentDraft {
  mode: PayMode;
  cash: string;
  mpesa: string;
}

export const emptyPayment: PaymentDraft = { mode: 'MPESA', cash: '', mpesa: '' };

export const MODES: { value: PayMode; label: string; hint: string }[] = [
  { value: 'MPESA', label: 'M-Pesa', hint: 'Paybill' },
  { value: 'CASH', label: 'Cash', hint: 'Counter' },
  { value: 'SPLIT', label: 'Split', hint: 'Cash + M-Pesa' },
];

const num = (s: string) => parseInt(s, 10) || 0;

/** What the customer handed over against the bill: paid in full, with any excess given back as cash change. */
export function resolvePayment(draft: PaymentDraft, total: number) {
  let tenders: PaymentLine[] | undefined;
  if (draft.mode === 'CASH' && num(draft.cash) > 0) tenders = [{ method: 'CASH', amount: num(draft.cash) }];
  if (draft.mode === 'SPLIT') {
    tenders = [
      ...(num(draft.cash) > 0 ? [{ method: 'CASH' as const, amount: num(draft.cash) }] : []),
      ...(num(draft.mpesa) > 0 ? [{ method: 'MPESA' as const, amount: num(draft.mpesa) }] : []),
    ];
  }
  const paid = tenders ? tenders.reduce((s, t) => s + t.amount, 0) : total;
  const over = Math.max(0, paid - total);
  const short = Math.max(0, total - paid);
  const cash = tenders?.find((t) => t.method === 'CASH')?.amount ?? 0;

  let problem: string | null = null;
  if (draft.mode === 'SPLIT' && !tenders?.length && total > 0) problem = 'Enter what was paid';
  else if (short > 0) problem = `Short by ${money(short)}`;
  else if (over > 0 && over > cash) problem = 'Change can only come out of cash';

  return {
    tenders,
    method: draft.mode === 'MPESA' || draft.mode === 'CASH' ? draft.mode : undefined,
    due: total,
    over,
    short,
    problem,
  };
}

export function PaymentPanel({
  draft,
  onChange,
  total,
  disabled,
  hideModes,
}: {
  draft: PaymentDraft;
  onChange: (next: PaymentDraft) => void;
  total: number;
  disabled?: boolean;
  /** The payment type was already chosen (the till's Cash / Split buttons), so don't offer it again. */
  hideModes?: boolean;
}) {
  const r = resolvePayment(draft, total);
  const set = (patch: Partial<PaymentDraft>) => onChange({ ...draft, ...patch });
  const inputStyle = { borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'transparent' };

  return (
    <div className="flex flex-col gap-2">
      {!hideModes && (
        <div className="grid grid-cols-3 gap-2">
          {MODES.map((m) => {
            const active = !disabled && draft.mode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                onClick={() => set({ mode: m.value })}
                className="min-h-11 rounded-md border px-1 text-sm font-medium leading-tight"
                style={{
                  borderColor: active ? 'var(--color-accent)' : 'var(--color-border)',
                  backgroundColor: active ? 'var(--color-accent-soft)' : 'transparent',
                  color: active ? 'var(--color-accent)' : 'var(--color-ink-600)',
                }}
              >
                {m.label}
                <span className="block text-xs font-normal opacity-70">{m.hint}</span>
              </button>
            );
          })}
        </div>
      )}

      {!disabled && draft.mode !== 'MPESA' && (
        <div className="flex flex-col gap-2">
          <label className="flex items-center justify-between gap-3 text-sm" style={{ color: 'var(--color-ink-600)' }}>
            {draft.mode === 'CASH' ? 'Cash received (optional)' : 'Cash'}
            <NumericInput
              value={draft.cash}
              onChange={(cash) => set({ cash })}
              placeholder={draft.mode === 'CASH' ? String(r.due) : '0'}
              aria-label="Cash received"
              className="data-num min-h-10 pointer-coarse:min-h-11 w-36 rounded-md border px-2 text-right"
              style={inputStyle}
            />
          </label>
          {draft.mode === 'SPLIT' && (
            <label className="flex items-center justify-between gap-3 text-sm" style={{ color: 'var(--color-ink-600)' }}>
              M-Pesa
              <NumericInput
                value={draft.mpesa}
                onChange={(mpesa) => set({ mpesa })}
                placeholder={String(Math.max(0, r.due - num(draft.cash)))}
                aria-label="M-Pesa received"
                className="data-num min-h-10 pointer-coarse:min-h-11 w-36 rounded-md border px-2 text-right"
                style={inputStyle}
              />
            </label>
          )}
        </div>
      )}

      {!disabled && r.over > 0 && (
        <div className="flex items-baseline justify-between rounded-md border p-2 text-sm" style={{ borderColor: 'var(--color-border)' }}>
          <span style={{ color: 'var(--color-ink-600)' }}>Change to give back</span>
          <span className="data-num font-semibold" style={{ color: 'var(--color-ink-900)' }}>
            {money(r.over)}
          </span>
        </div>
      )}

      {!disabled && r.problem && (
        <p className="text-xs" style={{ color: 'var(--color-status-warn)' }}>
          {r.problem}
        </p>
      )}
    </div>
  );
}

/** Cash and split payments: how much was handed over, and the change to give back. */
export function PaymentDialog({
  draft,
  onChange,
  total,
  onCancel,
  onDone,
}: {
  draft: PaymentDraft;
  onChange: (next: PaymentDraft) => void;
  total: number;
  onCancel: () => void;
  onDone: () => void;
}) {
  const r = resolvePayment(draft, total);
  const title = draft.mode === 'SPLIT' ? 'Split payment' : 'Cash payment';
  return (
    <Modal onClose={onCancel} placement="center" dismissOnBackdrop={false} label={title} className="max-w-sm p-5">
      <h3 className="text-base font-semibold" style={{ color: 'var(--color-ink-900)' }}>
        {title}
      </h3>
      <div className="mt-2 flex items-baseline justify-between text-sm" style={{ color: 'var(--color-ink-600)' }}>
        <span>To collect</span>
        <span className="data-num text-lg font-semibold" style={{ color: 'var(--color-ink-900)' }}>
          {money(r.due)}
        </span>
      </div>
      <div className="mt-4">
        <PaymentPanel draft={draft} onChange={onChange} total={total} hideModes />
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-md border px-4 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          Cancel
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={!!r.problem}
          className="min-h-12 flex-1 rounded-md px-4 text-sm font-semibold text-on-accent disabled:opacity-50"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          {r.problem ?? 'Done'}
        </button>
      </div>
    </Modal>
  );
}
