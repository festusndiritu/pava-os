'use client';

import { useEffect, useState } from 'react';
import { Drawer } from '../ui/Drawer';
import { customersApi, type Customer, type CustomerLedgerEntry } from '../../lib/customers-api';
import { ApiError } from '../../lib/api';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { PermanentDeleteDialog } from '../ui/PermanentDeleteDialog';
import { useAuth } from '../../lib/auth-context';
import { Modal } from '../ui/Modal';
import { toast } from '../ui/Toast';
import { fmtNumber, money } from '../../lib/format';

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

const ENTRY_LABEL: Record<CustomerLedgerEntry['type'], string> = {
  INVOICE: 'Invoice',
  PAYMENT: 'Payment',
  ADJUSTMENT: 'Adjustment',
  OPENING: 'Opening balance',
  REFUND: 'Refund',
  WRITE_OFF: 'Write-off',
  CHANGE_DEPOSIT: 'Left as credit',
  CREDIT_APPLIED: 'Credit used',
  CREDIT_RELEASED: 'Credit released',
};

export function CustomerDetailDrawer({
  customerId,
  onClose,
  onEdit,
  onChanged,
}: {
  customerId: string | null;
  onClose: () => void;
  onEdit: (c: Customer) => void;
  onChanged: () => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmHardDelete, setConfirmHardDelete] = useState(false);
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  async function load() {
    if (!customerId) return;
    setLoading(true);
    const [c, l] = await Promise.all([customersApi.get(customerId), customersApi.ledger(customerId)]);
    setCustomer(c);
    setLedger(l);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  async function archive() {
    if (!customer) return;
    setArchiving(true);
    try {
      await customersApi.archive(customer.id);
      setConfirmArchive(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't archive customer");
      setConfirmArchive(false);
    } finally {
      setArchiving(false);
    }
  }

  async function restore() {
    if (!customer) return;
    setArchiving(true);
    try {
      const updated = await customersApi.restore(customer.id);
      setCustomer(updated);
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't restore customer");
    } finally {
      setArchiving(false);
    }
  }

  if (!customerId) return null;

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        title={customer?.businessName || customer?.name || 'Customer'}
        subtitle={customer?.businessName ? customer.name : customer?.phone ?? undefined}
        footer={
          customer && (
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <button type="button" onClick={() => onEdit(customer)} className="flex-1 rounded-md border px-4 py-2 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                  Edit
                </button>
              </div>
              <button
                type="button"
                onClick={() => (customer.active ? setConfirmArchive(true) : restore())}
                disabled={archiving}
                className="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
                style={{ borderColor: 'var(--color-border)', color: customer.active ? 'var(--color-status-bad)' : 'var(--color-accent)' }}
              >
                {archiving ? 'Working…' : customer.active ? 'Archive customer' : 'Restore customer'}
              </button>
              {isAdmin && !customer.active && (
                <button
                  type="button"
                  onClick={() => setConfirmHardDelete(true)}
                  className="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
                  style={{ borderColor: 'var(--color-status-bad)', color: 'var(--color-status-bad)' }}
                >
                  Delete permanently
                </button>
              )}
            </div>
          )
        }
      >
        {loading && (
          <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
            Loading…
          </p>
        )}

        {customer && !loading && (
          <div className="flex flex-col gap-5">
            {customer.creditBalance !== 0 && (
              <div className="rounded-md border p-3" style={{ borderColor: 'var(--color-status-warn)', backgroundColor: 'var(--color-status-warnSoft)' }}>
                <p className="text-xs uppercase" style={{ color: 'var(--color-status-warn)' }}>
                  {customer.creditBalance > 0 ? 'Old balance they owe' : 'Old money held for them'}
                </p>
                <p className="mt-0.5 text-lg font-semibold data-num" style={{ color: 'var(--color-ink-900)' }}>
                  {money(Math.abs(customer.creditBalance))}
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>
                  From before the shop stopped giving credit. New sales never add to it.
                </p>
                {isAdmin && customer.active && (
                  <button type="button" onClick={() => setClearing(true)} className="mt-2 min-h-9 pointer-coarse:min-h-11 rounded-md border px-3 text-xs font-medium" style={{ borderColor: 'var(--color-status-warn)', color: 'var(--color-status-warn)' }}>
                    Clear old balance
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>
              {customer.phone && <p>Phone: {customer.phone}</p>}
              {customer.altPhone && <p>Alternate: {customer.altPhone}</p>}
              {customer.kraPin && <p>KRA PIN: {customer.kraPin}</p>}
              {customer.notes && <p>Notes: {customer.notes}</p>}
            </div>

            {ledger.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--color-ink-900)', letterSpacing: '0.04em' }}>
                Old account history
              </h3>
              <div className="flex flex-col gap-2">
                {ledger.map((e) => (
                  <div key={e.id} className="flex items-center justify-between rounded-md border px-3 py-2.5" style={{ borderColor: 'var(--color-border)' }}>
                    <div>
                      <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
                        {ENTRY_LABEL[e.type]}
                        {e.note ? ` · ${e.note}` : ''}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
                        {fmtDate(e.createdAt)} · {e.createdBy.name}
                      </p>
                    </div>
                    <p className="text-sm font-medium data-num" style={{ color: e.amount >= 0 ? 'var(--color-status-bad)' : 'var(--color-status-ok)' }}>
                      {e.amount >= 0 ? '+' : ''}
                      {money(e.amount)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>
        )}
      </Drawer>

      {clearing && customer && (
        <ClearOldBalanceDialog
          customer={customer}
          onClose={() => setClearing(false)}
          onDone={() => {
            setClearing(false);
            load();
            onChanged();
          }}
        />
      )}

      {confirmArchive && customer && (
        <ConfirmDialog
          title="Archive this customer?"
          description={`${customer.businessName || customer.name} will drop off the customer list and the POS. Their documents and history are unaffected, and they can be restored any time.${
            customer.creditBalance !== 0 ? ` An old balance of KSh ${fmtNumber(Math.abs(customer.creditBalance))} is still on file.` : ''
          }`}
          confirmLabel="Archive"
          busy={archiving}
          onCancel={() => setConfirmArchive(false)}
          onConfirm={archive}
        />
      )}

      {confirmHardDelete && customer && (
        <PermanentDeleteDialog
          kind="customer"
          name={customer.businessName || customer.name}
          lost="Their record is removed for good."
          onDelete={() => customersApi.hardDelete(customer.id)}
          onClose={() => setConfirmHardDelete(false)}
          onDeleted={() => {
            setConfirmHardDelete(false);
            onChanged();
            onClose();
          }}
        />
      )}
    </>
  );
}

// Closes an old balance left from before the shop stopped giving credit. Admin only, always with a note.
function ClearOldBalanceDialog({ customer, onClose, onDone }: { customer: Customer; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (note.trim().length < 3) return toast.error('Say why it is being cleared');
    setSaving(true);
    try {
      await customersApi.clearOldBalance(customer.id, note.trim());
      toast.success('Old balance cleared');
      onDone();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't clear the balance");
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} placement="center" dismissOnBackdrop={false} label="Clear old balance" className="max-w-sm p-5">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
        Clear old balance — {customer.name}
      </h3>
      <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>
        {customer.creditBalance > 0 ? `KSh ${fmtNumber(customer.creditBalance)} owed` : `KSh ${fmtNumber(-customer.creditBalance)} held`} is set to zero. It is recorded in their history and the audit log, and never counts as a sale.
      </p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder="Why (e.g. written off, paid back in cash)"
        aria-label="Reason"
        className="mt-3 w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }}
      />
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-md border px-4 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          Cancel
        </button>
        <button type="button" disabled={saving} onClick={submit} className="min-h-11 flex-1 rounded-md px-4 text-sm font-semibold text-on-accent disabled:opacity-50" style={{ backgroundColor: 'var(--color-accent)' }}>
          {saving ? 'Clearing…' : 'Clear balance'}
        </button>
      </div>
    </Modal>
  );
}
