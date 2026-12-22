'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, Plus, Receipt } from 'lucide-react';
import { expensesApi, type Expense, type ExpenseCategory, type ExpenseStatus } from '../../../lib/expenses-api';
import { ExpenseFormDrawer } from '../../../components/expenses/ExpenseFormDrawer';
import { ApiError } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useClientTable, useRowSelection } from '../../../lib/use-data-table';
import { downloadCsv } from '../../../lib/csv';
import { DataTable, type Column } from '../../../components/ui/DataTable';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { ListToolbar, SearchField } from '../../../components/ui/ListToolbar';
import { ListPage, ListTableSlot } from '../../../components/ui/ListPage';
import { Select } from '../../../components/ui/inputs';
import { toast } from '../../../components/ui/Toast';

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

const STATUS_STYLE: Record<ExpenseStatus, { label: string; fg: string; bg: string }> = {
  PENDING: { label: 'Pending', fg: 'var(--color-status-warn)', bg: 'var(--color-status-warnSoft)' },
  APPROVED: { label: 'Approved', fg: 'var(--color-status-ok)', bg: 'var(--color-status-okSoft)' },
  PAID: { label: 'Paid', fg: 'var(--color-ink-600)', bg: 'var(--color-bg)' },
};

const STATUS_VIEWS: { value: ExpenseStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PAID', label: 'Paid' },
];

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-ink-900)' };

function StatusPill({ status }: { status: ExpenseStatus }) {
  return (
    <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: STATUS_STYLE[status].bg, color: STATUS_STYLE[status].fg }}>
      {STATUS_STYLE[status].label}
    </span>
  );
}

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<ExpenseStatus | ''>('');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);

  async function load() {
    setLoadError(null);
    try {
      setExpenses(await expensesApi.list({ categoryId: categoryId || undefined, status: status || undefined }));
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load expenses. Check your connection and try again.');
      setExpenses((prev) => prev ?? []);
    }
  }

  useEffect(() => {
    expensesApi.categories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryId, status]);

  const q = search.trim().toLowerCase();
  const matches = useMemo(
    () => (expenses && q ? expenses.filter((e) => [e.description, e.vendor, e.category?.name, e.reference].some((v) => v?.toLowerCase().includes(q))) : expenses),
    [expenses, q],
  );
  const total = matches?.reduce((s, e) => s + e.amount, 0) ?? 0;

  // Newest first.
  const table = useClientTable<Expense>({
    rows: matches,
    sortValues: {
      date: (e) => e.date,
      category: (e) => e.category?.name,
      description: (e) => e.description || e.vendor,
      status: (e) => e.status,
      amount: (e) => e.amount,
    },
    defaultSort: { id: 'date', dir: 'desc' },
    deps: [categoryId, status, q],
    error: loadError,
    onRetry: load,
  });
  const selection = useRowSelection<Expense>((e) => e.id, [categoryId, status, q]);
  const selectedTotal = selection.items.reduce((s, e) => s + e.amount, 0);

  function openEdit(e: Expense) {
    setEditing(e);
    setFormOpen(true);
  }

  function exportRows(rows: Expense[], name: string) {
    const head = ['Date', 'Category', 'Description', 'Vendor', 'Status', 'Amount (KSh)'];
    downloadCsv(
      `${name}-${new Date().toISOString().slice(0, 10)}.csv`,
      [head, ...rows.map((e) => [e.date.slice(0, 10), e.category?.name, e.description, e.vendor, STATUS_STYLE[e.status].label, e.amount])],
    );
    toast.success(`Exported ${rows.length} expense${rows.length === 1 ? '' : 's'}`);
  }

  const columns: Column<Expense>[] = [
    { id: 'date', header: 'Date', sortable: true, defaultDir: 'desc', cell: (e) => <span style={{ color: 'var(--color-ink-600)' }}>{fmtDate(e.date)}</span> },
    { id: 'category', header: 'Category', sortable: true, cell: (e) => <span className="font-medium" style={{ color: 'var(--color-ink-900)' }}>{e.category?.name ?? '—'}</span> },
    { id: 'description', header: 'Description', sortable: true, cell: (e) => <span style={{ color: 'var(--color-ink-600)' }}>{e.description || e.vendor || '—'}</span> },
    { id: 'status', header: 'Status', sortable: true, cell: (e) => <StatusPill status={e.status} /> },
    { id: 'amount', header: 'Amount', sortable: true, defaultDir: 'desc', align: 'right', cell: (e) => <span className="font-medium data-num" style={{ color: 'var(--color-ink-900)' }}>{money(e.amount)}</span> },
  ];

  const renderCard = (e: Expense) => (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium" style={{ color: 'var(--color-ink-900)' }}>
          {e.category?.name ?? 'Uncategorised'}
        </p>
        <span className="data-num font-semibold" style={{ color: 'var(--color-ink-900)' }}>
          {money(e.amount)}
        </span>
      </div>
      <div className="flex items-center justify-between text-sm" style={{ color: 'var(--color-ink-600)' }}>
        <span>{fmtDate(e.date)}</span>
        <StatusPill status={e.status} />
      </div>
      {(e.description || e.vendor) && (
        <p className="truncate text-xs" style={{ color: 'var(--color-ink-600)' }}>
          {e.description || e.vendor}
        </p>
      )}
    </div>
  );

  const buttonStyle = { borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface)' };

  return (
    <ListPage
      title="Expenses"
      subtitle="Rent, utilities, repairs, and other operating costs."
      action={
        <>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => exportRows(table.sortedRows ?? [], 'expenses')} disabled={!matches || matches.length === 0} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium disabled:opacity-50" style={buttonStyle}>
            <Download size={15} strokeWidth={2} />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md px-3.5 text-sm font-medium text-on-accent"
            style={{ backgroundColor: 'var(--color-accent)' }}
          >
            <Plus size={15} strokeWidth={2} />
            Add expense
          </button>
        </div>
        </>
      }
    >
      <ListToolbar view={<SegmentedControl label="Expense status" value={status} onChange={setStatus} options={STATUS_VIEWS} />}>
        <SearchField label="Search expenses" placeholder="Search description, vendor, category…" value={search} onChange={setSearch} />
        <Select inline aria-label="Filter by category" value={categoryId} onChange={setCategoryId} options={[{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} style={inputStyle} />
      </ListToolbar>

      <ListTableSlot>
        <DataTable<Expense>
          fill
          {...table.tableProps}
          caption="Expenses"
          viewKey={status}
          summary={
            <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              {selection.count > 0 ? 'Selected' : 'Total'}: <span className="font-semibold data-num" style={{ color: 'var(--color-ink-900)' }}>{money(selection.count > 0 ? selectedTotal : total)}</span>
            </p>
          }
          columns={columns}
          rowKey={(e) => e.id}
          rowLabel={(e) => `${e.category?.name ?? 'Expense'} ${fmtDate(e.date)}`}
          onRowClick={openEdit}
          renderCard={renderCard}
          selection={selection}
          selectAllMatching={async () => table.sortedRows ?? []}
          bulkActions={
            <button type="button" onClick={() => exportRows(selection.items, 'expenses-selected')} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={buttonStyle}>
              <Download size={14} strokeWidth={2} />
              Export selected
            </button>
          }
          empty={
            <>
              <Receipt size={28} strokeWidth={1.5} className="mx-auto mb-2" style={{ color: 'var(--color-ink-600)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
                {q || categoryId || status ? 'No expenses match these filters' : 'No expenses recorded'}
              </p>
              <p className="mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>
                {q || categoryId || status ? 'Try a different search, category or status.' : 'Log rent, utilities, or other operating costs to start tracking them.'}
              </p>
            </>
          }
        />
      </ListTableSlot>

      <ExpenseFormDrawer
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          load();
          expensesApi.categories().then(setCategories).catch(() => {});
        }}
        expense={editing}
      />
    </ListPage>
  );
}
