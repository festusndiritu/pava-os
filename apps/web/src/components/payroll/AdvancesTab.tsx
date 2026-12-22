'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Wallet } from 'lucide-react';
import { hrApi, type Employee } from '../../lib/hr-api';
import { payrollApi, type Advance } from '../../lib/payroll-api';
import type { AdvanceStatus } from '../../lib/hr-api';
import { useClientTable } from '../../lib/use-data-table';
import { DataTable, type Column } from '../ui/DataTable';
import { ListTableSlot } from '../ui/ListPage';
import { Drawer } from '../ui/Drawer';
import { ApiError } from '../../lib/api';
import { NumericInput, Select, toNumber } from '../ui/inputs';
import { toast } from '../ui/Toast';
import { money } from '../../lib/format';

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export const ADVANCE_VIEWS: { value: AdvanceStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'SETTLED', label: 'Settled' },
];

const STATUS_STYLE: Record<AdvanceStatus, { label: string; fg: string; bg: string }> = {
  PENDING: { label: 'Pending', fg: 'var(--color-status-warn)', bg: 'var(--color-status-warnSoft)' },
  APPROVED: { label: 'Approved', fg: 'var(--color-status-ok)', bg: 'var(--color-status-okSoft)' },
  REJECTED: { label: 'Rejected', fg: 'var(--color-status-bad)', bg: 'var(--color-status-badSoft)' },
  SETTLED: { label: 'Settled', fg: 'var(--color-ink-600)', bg: 'var(--color-bg)' },
};

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-ink-900)' };

export function AdvancesTab({ status, formOpen, onCloseForm }: { status: AdvanceStatus | ''; formOpen: boolean; onCloseForm: () => void }) {
  const [advances, setAdvances] = useState<Advance[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      setAdvances(await payrollApi.listAdvances(status ? { status } : undefined));
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load advances. Check your connection and try again.');
      setAdvances((prev) => prev ?? []);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    setBusyId(id);
    try {
      await payrollApi.decideAdvance(id, decision);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't update advance");
    } finally {
      setBusyId(null);
    }
  }

  const table = useClientTable<Advance>({
    rows: advances,
    sortValues: {
      date: (a) => a.createdAt,
      employee: (a) => a.employee.displayName,
      amount: (a) => a.amount,
      status: (a) => a.status,
    },
    defaultSort: { id: 'date', dir: 'desc' },
    deps: [status],
    error: loadError,
    onRetry: load,
  });

  const pill = (a: Advance) => (
    <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: STATUS_STYLE[a.status].bg, color: STATUS_STYLE[a.status].fg }}>
      {STATUS_STYLE[a.status].label}
    </span>
  );

  const decisions = (a: Advance) => (
    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <button type="button" disabled={busyId === a.id} onClick={() => decide(a.id, 'REJECTED')} className="min-h-8 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
        Reject
      </button>
      <button type="button" disabled={busyId === a.id} onClick={() => decide(a.id, 'APPROVED')} className="min-h-8 pointer-coarse:min-h-11 rounded-md px-2.5 text-xs font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
        Approve
      </button>
    </div>
  );

  const muted = { color: 'var(--color-ink-600)' };
  const columns: Column<Advance>[] = [
    { id: 'date', header: 'Date', sortable: true, defaultDir: 'desc', className: 'whitespace-nowrap', cell: (a) => <span style={muted}>{fmtDate(a.createdAt)}</span> },
    { id: 'employee', header: 'Employee', sortable: true, cell: (a) => <span className="font-medium" style={{ color: 'var(--color-ink-900)' }}>{a.employee.displayName}</span> },
    { id: 'reason', header: 'Reason', hideBelow: 'lg', className: 'max-w-[260px] truncate', cell: (a) => <span style={muted}>{a.reason ?? '—'}</span> },
    { id: 'by', header: 'Requested by', hideBelow: 'lg', cell: (a) => <span style={muted}>{a.createdBy.name}</span> },
    { id: 'amount', header: 'Amount', sortable: true, defaultDir: 'desc', align: 'right', className: 'whitespace-nowrap', cell: (a) => <span className="font-medium data-num" style={{ color: 'var(--color-ink-900)' }}>{money(a.amount)}</span> },
    { id: 'status', header: 'Status', sortable: true, className: 'whitespace-nowrap', cell: (a) => (a.status === 'PENDING' ? decisions(a) : pill(a)) },
  ];

  const renderCard = (a: Advance) => (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium" style={{ color: 'var(--color-ink-900)' }}>{a.employee.displayName}</p>
        <span className="font-semibold data-num" style={{ color: 'var(--color-ink-900)' }}>{money(a.amount)}</span>
      </div>
      <p className="text-xs" style={muted}>{[fmtDate(a.createdAt), a.createdBy.name, a.reason].filter(Boolean).join(' · ')}</p>
      <div>{a.status === 'PENDING' ? decisions(a) : pill(a)}</div>
    </div>
  );

  return (
    <>
      <ListTableSlot>
        <DataTable<Advance>
          fill
          {...table.tableProps}
          viewKey={status}
          caption="Advances"
          columns={columns}
          rowKey={(a) => a.id}
          rowLabel={(a) => `${a.employee.displayName} ${money(a.amount)}`}
          renderCard={renderCard}
          empty={
            <>
              <Wallet size={28} strokeWidth={1.5} className="mx-auto mb-2" style={muted} />
              <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
                {status ? `No ${STATUS_STYLE[status].label.toLowerCase()} advances` : 'No advances yet'}
              </p>
            </>
          }
        />
      </ListTableSlot>

      <AdvanceFormDrawer open={formOpen} onClose={onCloseForm} onSaved={load} />
    </>
  );
}

function AdvanceFormDrawer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmployeeId('');
    setAmount('');
    setReason('');
    setNotes('');
    hrApi.list(undefined, 'ACTIVE').then(setEmployees);
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await payrollApi.createAdvance({ employeeId, amount: toNumber(amount) ?? 0, reason: reason || undefined, notes: notes || undefined });
      toast.success('Advance recorded');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save advance");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      guardUnsaved
      open={open}
      onClose={onClose}
      title="Request advance"
      footer={
        <div className="flex items-center gap-3">
          <button type="submit" form="advance-form" disabled={saving || !employeeId || !amount} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
            {saving ? 'Saving…' : 'Request'}
          </button>
        </div>
      }
    >
      <form id="advance-form" onSubmit={submit} className="flex flex-col gap-3.5">
        <div>
          <label htmlFor="advancestab-employee" className="mb-1.5 block text-xs font-semibold uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.06em' }}>
            Employee
          </label>
          <Select id="advancestab-employee" required placeholder="Select…" value={employeeId} onChange={setEmployeeId} options={employees.map((e) => ({ value: e.id, label: e.displayName }))} style={inputStyle} />
        </div>
        <div>
          <label htmlFor="advancestab-amount-ksh" className="mb-1.5 block text-xs font-semibold uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.06em' }}>
            Amount (KSh)
          </label>
          <NumericInput id="advancestab-amount-ksh" required min={1} value={amount} onChange={setAmount} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)] data-num" style={inputStyle} />
        </div>
        <div>
          <label htmlFor="advancestab-reason" className="mb-1.5 block text-xs font-semibold uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.06em' }}>
            Reason
          </label>
          <input id="advancestab-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </div>
        <div>
          <label htmlFor="advancestab-notes" className="mb-1.5 block text-xs font-semibold uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.06em' }}>
            Notes
          </label>
          <textarea id="advancestab-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </div>
      </form>
    </Drawer>
  );
}