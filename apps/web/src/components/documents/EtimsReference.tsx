import { useEffect, useState } from 'react';
import { documentsApi, type SaleDocument } from '../../lib/documents-api';
import { ApiError } from '../../lib/api';
import { toast } from '../ui/Toast';

/**
 * Where the eTIMS invoice number is recorded. The sale is rung up on eTIMS by hand; the number from that
 * receipt is typed in here and then prints on Pava's own receipt. The customer's full KRA PIN is shown
 * (this screen is internal) so it can be keyed into eTIMS.
 */
export function EtimsReference({ doc, onSaved }: { doc: SaleDocument; onSaved: () => Promise<void> | void }) {
  const saved = doc.etimsInvoiceNo ?? '';
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(saved), [saved, doc.id]);

  const dirty = value.trim() !== saved;

  async function save() {
    setBusy(true);
    try {
      await documentsApi.setEtimsReference(doc.id, value.trim() || null);
      toast.success(value.trim() ? 'eTIMS number saved' : 'eTIMS number cleared');
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save the eTIMS number");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border p-3" style={{ borderColor: 'var(--color-border)' }}>
      <label htmlFor="etims-invoice-no" className="text-xs font-medium" style={{ color: 'var(--color-ink-600)' }}>
        eTIMS invoice number
      </label>
      <div className="flex gap-2">
        <input
          id="etims-invoice-no"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={40}
          placeholder="From the eTIMS receipt"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface, transparent)' }}
        />
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={save}
          className="rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {doc.customer?.kraPin && (
        <p className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
          Customer KRA PIN: <span style={{ color: 'var(--color-ink-900)', userSelect: 'all' }}>{doc.customer.kraPin}</span>
        </p>
      )}
    </div>
  );
}
