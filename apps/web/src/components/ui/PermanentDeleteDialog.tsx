'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { ApiError } from '../../lib/api';

/**
 * The one confirm for deleting a record for good. It says what is lost, and when the server refuses (the record has
 * sales, ledger or payroll history, say) it shows that reason here, in the dialog, rather than a toast that vanishes:
 * the record stays archived, which is the way to keep its history.
 */
export function PermanentDeleteDialog({
  kind,
  name,
  lost,
  onDelete,
  onClose,
  onDeleted,
}: {
  /** Lower-case singular: "customer", "lead". */
  kind: string;
  name: string;
  /** What goes with it, in a sentence. */
  lost: string;
  onDelete: () => Promise<unknown>;
  onClose: () => void;
  /** Runs after a successful delete; the dialog does not close itself, the caller decides what closes. */
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setRefusal(null);
    try {
      await onDelete();
      onDeleted();
    } catch (err) {
      setRefusal(err instanceof ApiError ? err.message : `Couldn't delete this ${kind}. Check your connection and try again.`);
    } finally {
      setBusy(false);
    }
  }

  const bad = 'var(--color-status-bad)';
  return (
    <Modal onClose={onClose} role="alertdialog" label={`Delete ${kind} permanently`} className="p-5 sm:max-w-sm">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md" style={{ backgroundColor: 'var(--color-status-badSoft)', color: bad }}>
          <Trash2 size={17} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
            Delete {name} permanently?
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>
            {lost} This can&apos;t be undone.
          </p>
        </div>
      </div>

      {refusal && (
        <div role="alert" className="mt-4 rounded-md border p-3 text-sm" style={{ borderColor: bad, backgroundColor: 'var(--color-status-badSoft)', color: 'var(--color-ink-900)' }}>
          <p className="font-medium" style={{ color: bad }}>
            Can&apos;t delete this {kind}
          </p>
          <p className="mt-0.5">{refusal}</p>
          <p className="mt-1.5 text-xs" style={{ color: 'var(--color-ink-600)' }}>
            It stays archived, which keeps its history.
          </p>
        </div>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end" style={{ paddingBottom: 'max(0px, env(safe-area-inset-bottom))' }}>
        <button type="button" data-autofocus onClick={onClose} className="min-h-11 rounded-md border px-4 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          {refusal ? 'Close' : 'Cancel'}
        </button>
        {!refusal && (
          <button type="button" disabled={busy} onClick={confirm} className="min-h-11 rounded-md px-4 text-sm font-semibold text-on-accent disabled:opacity-60" style={{ backgroundColor: bad }}>
            {busy ? 'Deleting…' : 'Delete permanently'}
          </button>
        )}
      </div>
    </Modal>
  );
}
