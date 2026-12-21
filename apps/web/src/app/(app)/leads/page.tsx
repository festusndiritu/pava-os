'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Download, MapPin, MessageCircle, MessageSquarePlus, Pencil, Phone, Plus, RotateCcw, Search, Target, Trash2, UserPlus, X } from 'lucide-react';
import { leadsApi, type Lead } from '../../../lib/leads-api';
import { LeadFormDrawer } from '../../../components/leads/LeadFormDrawer';
import { LeadDetailDrawer } from '../../../components/leads/LeadDetailDrawer';
import { ApiError } from '../../../lib/api';
import { useClientTable, useRowSelection } from '../../../lib/use-data-table';
import { bulkSummary, runBulk } from '../../../lib/bulk';
import { downloadCsv } from '../../../lib/csv';
import { DataTable, type Column } from '../../../components/ui/DataTable';
import type { RowAction } from '../../../components/ui/ActionMenu';
import { waHref } from '../../../lib/phone';
import { onWhatsAppLinkClick } from '../../../lib/whatsapp';
import { toast } from '../../../components/ui/Toast';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { PermanentDeleteDialog } from '../../../components/ui/PermanentDeleteDialog';
import { useAuth } from '../../../lib/auth-context';
import { TOUCH_LABELS, ago, followUpInfo, isDue } from '../../../lib/lead-follow-up';

/** Leads are people we keep in touch with: no won/lost, just what was said and when to reach out next. */

type Tab = 'due' | 'all' | 'dormant' | 'archived';

const TABS: { key: Tab; label: string }[] = [
  { key: 'due', label: 'Due' },
  { key: 'all', label: 'All' },
  { key: 'dormant', label: 'Dormant' },
  { key: 'archived', label: 'Archived' },
];

const muted = { color: 'var(--color-ink-600)' };

function lastNote(lead: Lead) {
  return lead.interactions[0]?.note ?? null;
}

export default function LeadsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [archived, setArchived] = useState<Lead[] | null>(null);
  const [tab, setTab] = useState<Tab>('due');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<'archive' | 'restore' | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleting, setDeleting] = useState<Lead | null>(null);

  const load = useCallback(async () => {
    setLeads(await leadsApi.list('active'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (tab === 'archived' && archived === null) {
      leadsApi.list('archived').then(setArchived);
    }
  }, [tab, archived]);

  // Lets global search (Ctrl/Cmd+K) land straight on a lead via `/leads?open=<id>`.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open');
    if (id) setViewingId(id);
  }, []);

  const closeDetail = useCallback(() => setViewingId(null), []);

  function openEdit(lead: Lead) {
    setViewingId(null);
    setEditing(lead);
    setFormOpen(true);
  }

  async function convert(lead: Lead) {
    try {
      await leadsApi.convertToCustomer(lead.id);
      toast.success('Added to customers');
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't convert lead");
    }
  }

  async function setDormant(lead: Lead, dormant: boolean) {
    try {
      await leadsApi.setStatus(lead.id, dormant ? 'DORMANT' : 'PROSPECT');
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't update lead");
    }
  }

  async function archiveLead(lead: Lead) {
    try {
      await leadsApi.archive(lead.id);
      setArchived(null);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't archive lead");
    }
  }

  async function restoreLead(lead: Lead) {
    try {
      await leadsApi.restore(lead.id);
      setArchived(null);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't restore lead");
    }
  }

  const q = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const source = tab === 'archived' ? archived : leads;
    if (!source) return null;
    const bucketed =
      tab === 'due' ? source.filter(isDue)
      : tab === 'dormant' ? source.filter((l) => l.status === 'DORMANT')
      : tab === 'all' ? source.filter((l) => l.status !== 'DORMANT')
      : source;
    return q
      ? bucketed.filter((l) => [l.name, l.company, l.contactRole, l.phone, l.location, l.interest, lastNote(l)].some((v) => v?.toLowerCase().includes(q)))
      : bucketed;
  }, [tab, leads, archived, q]);

  const dueCount = leads?.filter(isDue).length ?? 0;

  // Due: soonest follow-up first. Elsewhere: most recently touched first.
  const table = useClientTable<Lead>({
    rows,
    sortValues: {
      name: (l) => l.name,
      contact: (l) => l.phone,
      last: (l) => l.lastContactAt,
      next: (l) => l.followUpAt,
    },
    defaultSort: tab === 'due' ? { id: 'next', dir: 'asc' } : { id: 'last', dir: 'desc' },
    deps: [tab, q],
  });
  const selection = useRowSelection<Lead>((l) => l.id, [tab, q]);

  async function runBulkArchive(action: 'archive' | 'restore') {
    setBulkBusy(true);
    try {
      const result = await runBulk(selection.items, (l) => (action === 'archive' ? leadsApi.archive(l.id) : leadsApi.restore(l.id)));
      const text = bulkSummary(action === 'archive' ? 'Archived' : 'Restored', 'lead', result);
      if (result.failed.length === 0) toast.success(text);
      else toast.error(text);
      selection.replace(result.failed.map((f) => f.item));
      setBulkConfirm(null);
      setArchived(null);
      await load();
    } finally {
      setBulkBusy(false);
    }
  }

  function exportRows(list: Lead[]) {
    const head = ['Name', 'Company', 'Position', 'Phone', 'Location', 'Interested in', 'Status', 'Last contact', 'Next follow-up', 'Last note'];
    downloadCsv(
      `leads-${new Date().toISOString().slice(0, 10)}.csv`,
      [head, ...list.map((l) => [l.name, l.company, l.contactRole, l.phone, l.location, l.interest, l.status, l.lastContactAt.slice(0, 10), l.followUpAt?.slice(0, 10), lastNote(l)])],
    );
    toast.success(`Exported ${list.length} lead${list.length === 1 ? '' : 's'}`);
  }

  const touchLine = (lead: Lead) => {
    const t = lead.interactions[0];
    return t ? `${TOUCH_LABELS[t.type]} · ${ago(t.createdAt)}` : ago(lead.lastContactAt);
  };

  const statusTag = (lead: Lead) =>
    lead.status === 'CUSTOMER' ? <span className="ml-2 text-xs font-medium" style={{ color: 'var(--color-status-ok)' }}>Customer</span> : null;

  const columns: Column<Lead>[] = [
    {
      id: 'name',
      header: 'Lead',
      sortable: true,
      cell: (lead) => (
        <>
          <p className="font-medium" style={{ color: 'var(--color-ink-900)' }}>
            {lead.name}
            {statusTag(lead)}
          </p>
          {(lead.contactRole || lead.company) && <p className="text-xs" style={muted}>{[lead.contactRole, lead.company].filter(Boolean).join(' · ')}</p>}
          {lead.interest && <p className="text-xs" style={muted}>Wants {lead.interest}</p>}
        </>
      ),
    },
    {
      id: 'contact',
      header: 'Contact',
      sortable: true,
      cell: (lead) => (
        <div style={muted}>
          {lead.phone ? (
            <div className="flex items-center gap-2">
              <a href={`tel:${lead.phone}`} className="hover:underline" style={{ color: 'var(--color-ink-900)' }}>{lead.phone}</a>
              <a href={waHref(lead.phone)} target="_blank" rel="noreferrer" onClick={(e) => onWhatsAppLinkClick(e, waHref(lead.phone!))} title="Message on WhatsApp" aria-label={`Message ${lead.name} on WhatsApp`} className="flex icon-btn items-center justify-center rounded-md border" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-ok)' }}>
                <MessageCircle size={13} strokeWidth={2} />
              </a>
            </div>
          ) : (
            '—'
          )}
          {lead.location && <p className="mt-0.5 flex items-center gap-1 text-xs"><MapPin size={11} strokeWidth={2} />{lead.location}</p>}
        </div>
      ),
    },
    {
      id: 'last',
      header: 'Last touch',
      sortable: true,
      defaultDir: 'desc',
      hideBelow: 'lg',
      cell: (lead) => (
        <>
          <p className="text-xs font-medium" style={{ color: 'var(--color-ink-900)' }}>{touchLine(lead)}</p>
          <p className="max-w-xs truncate text-xs" title={lastNote(lead) ?? undefined} style={muted}>{lastNote(lead) || '—'}</p>
        </>
      ),
    },
    {
      id: 'next',
      header: 'Next',
      sortable: true,
      defaultDir: 'asc',
      cell: (lead) => {
        const fu = followUpInfo(lead);
        return <span className="text-xs font-medium" style={{ color: fu.color }}>{fu.label}</span>;
      },
    },
  ];

  const actions = (lead: Lead): (RowAction | false)[] => [
    !!lead.phone && { label: 'Call', icon: Phone, href: `tel:${lead.phone}`, hint: lead.phone },
    !!lead.phone && { label: 'WhatsApp', icon: MessageCircle, href: waHref(lead.phone), external: true },
    tab !== 'archived' && { label: 'Log a touch', icon: MessageSquarePlus, tone: 'accent', onClick: () => setViewingId(lead.id) },
    tab !== 'archived' && !lead.convertedCustomerId && { label: 'Add to customers', icon: UserPlus, onClick: () => convert(lead) },
    { label: 'Edit details', icon: Pencil, onClick: () => openEdit(lead) },
    tab !== 'archived' && lead.status !== 'CUSTOMER' && { label: lead.status === 'DORMANT' ? 'Reactivate' : 'Mark dormant', icon: RotateCcw, onClick: () => setDormant(lead, lead.status !== 'DORMANT') },
    tab === 'archived' ? { label: 'Restore', icon: RotateCcw, tone: 'accent', separatorBefore: true, onClick: () => restoreLead(lead) } : { label: 'Archive', icon: Archive, tone: 'danger', separatorBefore: true, onClick: () => archiveLead(lead) },
    // Only an admin, and only from the Archived tab. The server refuses a lead that was converted to a customer.
    tab === 'archived' && isAdmin && { label: 'Delete permanently', icon: Trash2, tone: 'danger', onClick: () => setDeleting(lead) },
  ];

  const renderCard = (lead: Lead) => {
    const fu = followUpInfo(lead);
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium" style={{ color: 'var(--color-ink-900)' }}>
              {lead.name}
              {statusTag(lead)}
            </p>
            {(lead.contactRole || lead.company) && <p className="truncate text-xs" style={muted}>{[lead.contactRole, lead.company].filter(Boolean).join(' · ')}</p>}
          </div>
          <p className="shrink-0 text-xs font-medium" style={{ color: fu.color }}>{fu.label}</p>
        </div>
        {lead.interest && <p className="truncate text-xs" style={muted}>Wants {lead.interest}</p>}
        <p className="truncate text-xs" style={muted}>
          {touchLine(lead)}
          {lastNote(lead) ? ` · ${lastNote(lead)}` : ''}
        </p>
      </div>
    );
  };

  const buttonStyle = { borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface)' };
  const bulkActions = (
    <>
      <button type="button" onClick={() => exportRows(selection.items)} className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={buttonStyle}>
        <Download size={14} strokeWidth={2} />
        Export selected
      </button>
      <button
        type="button"
        onClick={() => setBulkConfirm(tab === 'archived' ? 'restore' : 'archive')}
        className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium"
        style={{ ...buttonStyle, color: tab === 'archived' ? 'var(--color-accent)' : 'var(--color-status-bad)' }}
      >
        {tab === 'archived' ? <RotateCcw size={14} strokeWidth={2} /> : <Archive size={14} strokeWidth={2} />}
        {tab === 'archived' ? 'Restore selected' : 'Archive selected'}
      </button>
    </>
  );

  const emptyState = (
    <>
      <Target size={28} strokeWidth={1.5} className="mx-auto mb-2" style={muted} />
      <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
        {q ? 'No leads match your search' : tab === 'due' ? 'Nobody due right now' : tab === 'archived' ? 'No archived leads' : tab === 'dormant' ? 'No dormant leads' : 'No leads yet'}
      </p>
      {!q && (tab === 'all' || tab === 'due') && (
        <p className="mt-1 text-sm" style={muted}>
          Add a lead after your next visit.
        </p>
      )}
    </>
  );

  return (
    <div className="mx-auto w-full max-w-[1400px] p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="page-title" style={{ color: 'var(--color-ink-900)' }}>
            Leads
          </h1>
          <p className="mt-0.5 text-sm" style={muted}>
            People we keep in touch with: who&apos;s due, and what was said last.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setEditing(null); setFormOpen(true); }}
          className="flex items-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-medium text-on-accent"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          <Plus size={15} strokeWidth={2} />
          New lead
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium"
            style={{
              borderColor: tab === t.key ? 'var(--color-accent)' : 'var(--color-border)',
              backgroundColor: tab === t.key ? 'var(--color-accent-soft)' : 'transparent',
              color: tab === t.key ? 'var(--color-accent)' : 'var(--color-ink-600)',
            }}
          >
            {t.label}
            {t.key === 'due' && dueCount > 0 && (
              <span className="rounded-full px-1.5 py-0.5 text-xs font-semibold text-on-accent" style={{ backgroundColor: 'var(--color-status-bad)' }}>
                {dueCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="relative mt-3 max-w-sm">
        <Search size={15} strokeWidth={2} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" style={muted} />
        <input
          type="search"
          aria-label="Search leads"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, phone, interest, note…"
          className="w-full rounded-md border py-2 pl-8 pr-9 text-sm outline-none focus:border-[var(--color-accent)] [&::-webkit-search-cancel-button]:hidden"
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }}
        />
        {search && (
          <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute right-1 top-1/2 flex icon-btn -translate-y-1/2 items-center justify-center rounded-md" style={muted}>
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </div>

      <div className="mt-5">
        <DataTable<Lead>
          {...table.tableProps}
          caption="Leads"
          columns={columns}
          rowKey={(l) => l.id}
          rowLabel={(l) => l.name}
          onRowClick={(l) => (tab === 'archived' ? openEdit(l) : setViewingId(l.id))}
          actions={actions}
          renderCard={renderCard}
          selection={selection}
          bulkActions={bulkActions}
          empty={emptyState}
        />
      </div>

      <LeadDetailDrawer leadId={viewingId} onClose={closeDetail} onChanged={() => { load(); }} onEdit={openEdit} />

      <LeadFormDrawer
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={() => { load(); setArchived(null); }}
        lead={editing}
      />

      {deleting && (
        <PermanentDeleteDialog
          kind="lead"
          name={deleting.name}
          lost="The lead and its history are removed for good."
          onDelete={() => leadsApi.hardDelete(deleting.id)}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            toast.success('Lead deleted');
            setDeleting(null);
            setArchived(null);
            load();
          }}
        />
      )}

      {bulkConfirm && (
        <ConfirmDialog
          title={`${bulkConfirm === 'archive' ? 'Archive' : 'Restore'} ${selection.count} lead${selection.count === 1 ? '' : 's'}?`}
          description={bulkConfirm === 'archive' ? 'They leave the active list. They can be restored from the Archived tab any time.' : 'They return to the lists they were archived from.'}
          confirmLabel={bulkConfirm === 'archive' ? 'Archive' : 'Restore'}
          busy={bulkBusy}
          onCancel={() => setBulkConfirm(null)}
          onConfirm={() => runBulkArchive(bulkConfirm)}
        />
      )}
    </div>
  );
}
