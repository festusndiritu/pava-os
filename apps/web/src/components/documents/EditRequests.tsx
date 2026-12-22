'use client';

import { lineLabel } from '../../lib/line-label';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CircleCheck, History, Plus, Truck, Warehouse, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Drawer } from '../ui/Drawer';
import { NumericInput } from '../ui/inputs';
import { ProductPicker } from '../products/ProductPicker';
import { FulfilmentDialog, type FulfilmentLine } from './FulfilmentDialog';
import { TransportDialog, transportFromDoc, type TransportSettings } from '../pos/TransportDialog';
import { toast } from '../ui/Toast';
import { ApiError } from '../../lib/api';
import { documentsApi, type EditRequest, type SaleDocument } from '../../lib/documents-api';
import { readStockShortfalls, type StockShortfall } from '../../lib/pos-api';
import { money } from '../../lib/format';

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const muted = { color: 'var(--color-ink-600)' };

interface DraftLine {
  key: string;
  itemId?: string;
  productId?: string;
  description: string;
  qty: string;
  unitPrice: string;
  unit: string;
  shelf: number;
}

// An existing line's price before transport was folded into it.
function negotiatedUnit(doc: SaleDocument, item: SaleDocument['items'][number]) {
  if (doc.transportMode !== 'DISTRIBUTED') return item.unitPrice;
  return Math.round((item.lineTotal - item.transportAllocated - item.roundingAdjustment) / item.qty);
}

export function EditRequestDialog({ doc, onClose, onSent }: { doc: SaleDocument; onClose: () => void; onSent: () => void }) {
  const [lines, setLines] = useState<DraftLine[]>(() =>
    doc.items.map((i) => ({
      key: i.id,
      itemId: i.id,
      productId: i.productId ?? undefined,
      description: i.description,
      qty: String(i.qty),
      unitPrice: String(negotiatedUnit(doc, i)),
      unit: i.product?.unit?.symbol ?? '',
      shelf: Math.max(0, i.product?.stockQuantity ?? 0),
    })),
  );
  const [transport, setTransport] = useState<TransportSettings | null>(() => transportFromDoc(doc));
  // Stays null until the cashier confirms the fulfilment dialog; until then the server keeps the recorded split.
  const [sourcing, setSourcing] = useState<FulfilmentLine[] | null>(null);
  const [dialog, setDialog] = useState<'fulfilment' | 'transport' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const num = (s: string) => parseInt(s, 10) || 0;
  const estimate = useMemo(() => lines.reduce((sum, l) => sum + num(l.qty) * num(l.unitPrice), 0) + (transport?.amount ?? 0), [lines, transport]);
  const valid = lines.length > 0 && lines.every((l) => num(l.qty) >= 1 && l.unitPrice !== '') && reason.trim().length >= 3;

  function patch(key: string, change: Partial<DraftLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...change } : l)));
  }

  // The split each product line shows now: what the cashier chose, else the recorded one, with added units from the shop while it has stock.
  function fulfilmentRows(): FulfilmentLine[] {
    const shelf = new Map<string, number>();
    return lines.flatMap((l) => {
      if (!l.productId) return [];
      const qty = num(l.qty);
      const old = doc.items.find((i) => i.id === l.itemId);
      const taken = old ? (old.stockQty ?? old.qty) : 0;
      const delta = qty - (old?.qty ?? 0);
      const room = shelf.get(l.productId) ?? l.shelf;
      const chosen = sourcing?.find((r) => r.key === l.key);
      const stockQty = chosen
        ? Math.min(chosen.stockQty, qty)
        : delta >= 0
          ? Math.min(qty, taken + Math.min(delta, room))
          : qty - Math.max(0, (old?.qty ?? 0) - taken + delta);
      shelf.set(l.productId, room - Math.max(0, stockQty - taken));
      return [{ key: l.key, name: l.description, unit: l.unit, qty, available: room + taken, stockQty, supplierSource: chosen?.supplierSource ?? old?.supplierSource ?? '' }];
    });
  }
  const elsewhere = fulfilmentRows().filter((r) => r.stockQty < r.qty).length;
  const productIds = lines.flatMap((l) => (l.productId ? [l.productId] : []));

  async function submit() {
    setBusy(true);
    try {
      await documentsApi.requestEdit(doc.id, {
        reason: reason.trim(),
        items: lines.map((l) => ({
          itemId: l.itemId,
          productId: l.productId,
          // Only a manual line (no product) carries its own description.
          description: l.productId ? undefined : l.description,
          qty: num(l.qty),
          unitPrice: num(l.unitPrice),
        })),
        transportAmount: transport?.amount || undefined,
        transportAllocation: 'QUANTITY',
        transportApplyTo: transport ? (transport.applyTo.some((id) => productIds.includes(id)) ? transport.applyTo.filter((id) => productIds.includes(id)) : productIds) : undefined,
        foldTransportIntoPrices: transport?.fold ?? true,
        lineSourcing: sourcing?.flatMap((r) => {
          const index = lines.findIndex((l) => l.key === r.key);
          return index < 0 ? [] : [{ index, stockQty: Math.min(r.stockQty, num(lines[index].qty)), supplierSource: r.supplierSource.trim() || undefined }];
        }),
      });
      toast.success('Sent for admin approval');
      onSent();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't send the edit");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Modal onClose={onClose} label="Request an edit" className="p-5 sm:max-w-lg">
      <h2 className="text-base font-semibold" style={{ color: 'var(--color-ink-900)' }}>
        Request an edit
      </h2>
      <p className="mt-1 text-sm" style={muted}>
        Change quantities, items, where goods come from or transport.
      </p>

      <div className="mt-4 flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
        {lines.map((l) => (
          <div key={l.key} className="rounded-md border p-2" style={{ borderColor: 'var(--color-border)' }}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
                {l.description}
              </span>
              <button type="button" aria-label={`Remove ${l.description}`} onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))} disabled={lines.length === 1} className="rounded p-1 disabled:opacity-30" style={muted}>
                <X size={15} />
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs" style={muted}>
                Qty
                <NumericInput value={l.qty} onChange={(qty) => patch(l.key, { qty })} min={1} className="data-num mt-1 min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-2 text-right text-sm" style={inputStyle} />
              </label>
              <label className="text-xs" style={muted}>
                Unit price
                <NumericInput value={l.unitPrice} onChange={(unitPrice) => patch(l.key, { unitPrice })} className="data-num mt-1 min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-2 text-right text-sm" style={inputStyle} />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3">
        <p className="mb-1 flex items-center gap-1 text-xs font-medium" style={muted}>
          <Plus size={12} /> Add an item
        </p>
        <ProductPicker
          onSelect={(p) =>
            setLines((prev) => [
              ...prev,
              { key: `new-${p.id}-${prev.length}`, productId: p.id, description: lineLabel(p), qty: '1', unitPrice: String(p.basePrice), unit: p.unit?.symbol ?? '', shelf: Math.max(0, p.stockQuantity) },
            ])
          }
        />
      </div>

      <div className="mt-4 flex flex-col gap-2">
        {[
          { id: 'fulfilment', icon: Warehouse, label: 'Fulfilment', value: elsewhere === 0 ? 'All from shop' : `${elsewhere} from elsewhere`, warn: elsewhere > 0, off: productIds.length === 0 },
          { id: 'transport', icon: Truck, label: 'Transport', value: transport ? money(transport.amount) : '+ Add', warn: false, off: productIds.length === 0 },
        ].map((r) => (
          <button
            key={r.id}
            type="button"
            disabled={r.off}
            onClick={() => setDialog(r.id as 'fulfilment' | 'transport')}
            className="flex min-h-10 pointer-coarse:min-h-11 items-center justify-between rounded-md border px-3 text-sm disabled:opacity-50"
            style={{ borderColor: r.warn ? 'var(--color-status-warn)' : 'var(--color-border)', color: r.warn ? 'var(--color-status-warn)' : 'var(--color-ink-600)' }}
          >
            <span className="flex items-center gap-1.5">
              <r.icon size={14} strokeWidth={2} />
              {r.label}
            </span>
            <span className="data-num">{r.value}</span>
          </button>
        ))}
      </div>

      <label className="mt-3 block text-xs font-medium" style={muted}>
        Why is this being corrected?
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="mt-1 w-full rounded-md border p-2 text-sm font-normal" style={inputStyle} />
      </label>

      <div className="mt-3 flex items-baseline justify-between text-sm">
        <span style={muted}>Was {money(doc.total)} · estimated now</span>
        <span className="data-num font-semibold" style={{ color: 'var(--color-ink-900)' }}>
          {money(estimate)}
        </span>
      </div>

      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onClose} className="min-h-10 pointer-coarse:min-h-11 flex-1 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          Cancel
        </button>
        <button type="button" disabled={!valid || busy} onClick={submit} className="min-h-10 pointer-coarse:min-h-11 flex-1 rounded-md px-3 text-sm font-semibold text-on-accent disabled:opacity-50" style={{ backgroundColor: 'var(--color-accent)' }}>
          {busy ? 'Sending…' : 'Send for approval'}
        </button>
      </div>
    </Modal>
    {dialog === 'fulfilment' && (
      <FulfilmentDialog
        title="Where does this order come from?"
        lines={fulfilmentRows()}
        confirmLabel="Save"
        onCancel={() => setDialog(null)}
        onConfirm={(rows) => {
          setSourcing(rows);
          setDialog(null);
        }}
      />
    )}
    {dialog === 'transport' && (
      <TransportDialog
        lines={lines.flatMap((l) => (l.productId ? [{ product: { id: l.productId, name: l.description, displayName: null }, qty: num(l.qty), unitPrice: num(l.unitPrice), discount: 0 }] : []))}
        initial={transport}
        onClose={() => setDialog(null)}
        onApply={(t) => {
          setTransport(t.amount > 0 ? t : null);
          setDialog(null);
        }}
      />
    )}
    </>
  );
}

const when = (iso: string) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const STATUS_STYLE = {
  PENDING: { label: 'Waiting for approval', fg: 'var(--color-status-warn)' },
  APPROVED: { label: 'Approved', fg: 'var(--color-status-ok)' },
  REJECTED: { label: 'Rejected', fg: 'var(--color-status-bad)' },
} as const;

export function EditRequestCard({
  request,
  isAdmin,
  paid,
  showDocument,
  onDecided,
}: {
  request: EditRequest;
  isAdmin: boolean;
  paid: boolean;
  showDocument?: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [settlement, setSettlement] = useState<'CASH' | 'MPESA'>('CASH');
  const [shortfalls, setShortfalls] = useState<StockShortfall[] | null>(null);
  const [source, setSource] = useState('');
  // Lines the admin can split between the shelf and elsewhere, and how much each takes from the shelf.
  const [lines, setLines] = useState<{ index: number; name: string; qty: number; min: number; suggested: number }[]>([]);
  const [fromShop, setFromShop] = useState<Record<number, number>>({});
  const diff = request.proposedTotal - request.previousTotal;
  const status = STATUS_STYLE[request.status];
  const doc = request.document;

  async function decide(approve: boolean) {
    setBusy(true);
    try {
      if (approve) {
        await documentsApi.approveEdit(request.id, {
          note: note.trim() || undefined,
          settlement: paid && diff !== 0 ? settlement : undefined,
          allowShortfall: shortfalls ? true : undefined,
          supplierSource: shortfalls ? source.trim() || undefined : undefined,
          fulfilment: shortfalls && lines.length > 0 ? lines.map((l) => ({ index: l.index, stockQty: fromShop[l.index] ?? l.suggested })) : undefined,
        });
        toast.success('Edit approved and applied');
      } else {
        await documentsApi.rejectEdit(request.id, { note: note.trim() || undefined });
        toast.success('Edit rejected');
      }
      onDecided();
    } catch (err) {
      // Shelf can't cover the added units: let the admin approve anyway and source the rest elsewhere.
      const short = err instanceof ApiError ? readStockShortfalls(err.details) : null;
      if (approve && short) {
        const editLines = (err instanceof ApiError && Array.isArray(err.details?.editLines) ? err.details.editLines : []) as typeof lines;
        setShortfalls(short);
        setLines(editLines);
        setFromShop(Object.fromEntries(editLines.map((l) => [l.index, l.suggested])));
      } else toast.error(err instanceof ApiError ? err.message : "Couldn't record the decision");
    } finally {
      setBusy(false);
    }
  }

  const rows = (list?: { description: string; qty: number; unitPrice: number }[]) => (list ?? []).map((l) => `${l.qty} × ${l.description} @ ${money(l.unitPrice)}`);
  const before = rows(request.changes.before);
  const after = rows(request.changes.after);

  return (
    <div className="rounded-md border p-3" style={{ borderColor: 'var(--color-border)' }}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
          {showDocument && doc ? `${doc.receiptNumber ?? doc.invoiceNumber ?? 'Document'} · ${doc.customer?.businessName || doc.customer?.name || doc.customerName || 'Walk-in'}` : `${request.requestedBy?.name ?? 'Staff'} asked for an edit`}
        </span>
        <span className="text-xs font-medium" style={{ color: status.fg }}>
          {status.label}
        </span>
      </div>
      <p className="mt-1 text-sm" style={muted}>
        “{request.reason}”{showDocument && request.requestedBy ? ` — ${request.requestedBy.name}` : ''}
      </p>
      <p className="mt-0.5 text-xs" style={muted}>
        Asked {when(request.createdAt)}
        {request.decidedAt ? ` · decided ${when(request.decidedAt)}${request.decidedBy ? ` by ${request.decidedBy.name}` : ''}` : ''}
      </p>

      <div className="mt-2 grid grid-cols-2 gap-3 text-xs" style={muted}>
        <div>
          <p className="mb-1 font-semibold uppercase tracking-wide">Now</p>
          {before.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
          {(request.changes.before_transport ?? 0) > 0 && <p>Transport {money(request.changes.before_transport ?? 0)}</p>}
        </div>
        <div>
          <p className="mb-1 font-semibold uppercase tracking-wide">Proposed</p>
          {after.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
          {(request.changes.transportAmount ?? 0) > 0 && <p>Transport {money(request.changes.transportAmount ?? 0)}</p>}
          {(request.changes.lineSourcing ?? []).map((s) => {
            const l = request.changes.after?.[s.index];
            return l && s.stockQty < l.qty ? (
              <p key={s.index}>
                {l.qty - s.stockQty} × {l.description} from elsewhere{s.supplierSource ? ` (${s.supplierSource})` : ''}
              </p>
            ) : null;
          })}
        </div>
      </div>

      <p className="data-num mt-2 text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
        {money(request.previousTotal)} → {money(request.proposedTotal)}
        <span className="ml-2 text-xs font-normal" style={{ color: diff === 0 ? undefined : diff > 0 ? 'var(--color-status-warn)' : 'var(--color-status-ok)' }}>
          {diff === 0 ? 'no change in total' : diff > 0 ? `customer owes ${money(diff)} more` : `${money(-diff)} back to the customer`}
        </span>
      </p>

      {request.decisionNote && (
        <p className="mt-1 text-xs" style={muted}>
          {request.decidedBy?.name ?? 'Admin'}: {request.decisionNote}
        </p>
      )}

      {isAdmin && request.status === 'PENDING' && (
        <div className="mt-3 flex flex-col gap-2">
          {paid && diff !== 0 && (
            <div className="flex items-center gap-2 text-xs" style={muted}>
              {diff > 0 ? 'Collected by' : 'Given back by'}
              {(['CASH', 'MPESA'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSettlement(m)}
                  className="min-h-8 pointer-coarse:min-h-11 rounded-md border px-2 font-medium"
                  style={{
                    borderColor: settlement === m ? 'var(--color-accent)' : 'var(--color-border)',
                    color: settlement === m ? 'var(--color-accent)' : 'var(--color-ink-600)',
                  }}
                >
                  {m === 'MPESA' ? 'M-Pesa' : 'Cash'}
                </button>
              ))}
            </div>
          )}
          {shortfalls && (
            <div className="flex flex-col gap-2 rounded-md border p-2 text-xs" style={{ borderColor: 'var(--color-status-warn)', color: 'var(--color-ink-900)' }}>
              <p>
                Not enough stock: {shortfalls.map((s) => `${s.name} (need ${s.requested}, have ${s.available})`).join(', ')}. Choose how much comes from the shop; the rest is marked as from elsewhere.
              </p>
              {lines.map((l) => {
                const value = fromShop[l.index] ?? l.suggested;
                return (
                  <div key={l.index} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">
                      {l.name} · {l.qty} in total
                    </span>
                    <label className="flex items-center gap-1">
                      From shop
                      <NumericInput
                        value={String(value)}
                        onChange={(v) => setFromShop((f) => ({ ...f, [l.index]: Math.min(l.qty, Math.max(l.min, Number(v) || 0)) }))}
                        min={l.min}
                        max={l.qty}
                        aria-label={`${l.name} from shop`}
                        className="data-num min-h-9 pointer-coarse:min-h-11 w-20 rounded-md border px-2 text-right text-sm"
                        style={inputStyle}
                      />
                    </label>
                    <button type="button" onClick={() => setFromShop((f) => ({ ...f, [l.index]: l.min }))} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2 font-medium" style={{ borderColor: 'var(--color-border)' }}>
                      None from shop
                    </button>
                    <span style={muted}>{l.qty - value} from elsewhere</span>
                  </div>
                );
              })}
              <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Collect from (optional)" maxLength={120} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2 text-sm" style={inputStyle} />
            </div>
          )}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={500} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2 text-sm" style={inputStyle} />
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => decide(false)} className="flex min-h-9 pointer-coarse:min-h-11 flex-1 items-center justify-center gap-1 rounded-md border px-3 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-bad)' }}>
              <X size={14} /> Reject
            </button>
            <button type="button" disabled={busy} onClick={() => decide(true)} className="flex min-h-9 pointer-coarse:min-h-11 flex-1 items-center justify-center gap-1 rounded-md px-3 text-sm font-semibold text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
              <Check size={14} /> {shortfalls ? 'Approve anyway' : 'Approve'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type Tab = 'waiting' | 'decided';

/** The admin's queue: what is waiting for a decision, and (second tab) what was decided before. */
export function EditRequestsDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<Tab>('waiting');
  const [waiting, setWaiting] = useState<EditRequest[] | null>(null);
  const [decided, setDecided] = useState<EditRequest[] | null>(null);
  const [failed, setFailed] = useState<Tab | null>(null);

  // A failed load is an error, never "nothing is waiting": an empty queue and an unreachable server must not look the same.
  const loadWaiting = useCallback(() => {
    setFailed((f) => (f === 'waiting' ? null : f));
    documentsApi.listEditRequests('PENDING').then(setWaiting).catch(() => setFailed('waiting'));
  }, []);
  const loadDecided = useCallback(() => {
    setFailed((f) => (f === 'decided' ? null : f));
    documentsApi
      .listEditRequests()
      .then((all) => setDecided(all.filter((r) => r.status !== 'PENDING')))
      .catch(() => setFailed('decided'));
  }, []);

  useEffect(loadWaiting, [loadWaiting]);
  // The decided list is only fetched once it is looked at.
  useEffect(() => {
    if (tab === 'decided') loadDecided();
  }, [tab, loadDecided]);

  const list = tab === 'waiting' ? waiting : decided;
  const retry = tab === 'waiting' ? loadWaiting : loadDecided;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'waiting', label: 'Waiting', count: waiting?.length },
    { id: 'decided', label: 'Decided' },
  ];

  return (
    <Drawer open onClose={onClose} title="Edit requests" subtitle="Changes to invoices and receipts that are already issued, for an admin to approve." wide>
      <div role="tablist" aria-label="Edit requests" className="-mt-1 mb-4 flex gap-1 border-b" style={{ borderColor: 'var(--color-border)' }}>
        {tabs.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.id)}
              className="-mb-px flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 border-b-2 px-3 text-sm font-medium"
              style={{ borderColor: on ? 'var(--color-accent)' : 'transparent', color: on ? 'var(--color-ink-900)' : 'var(--color-ink-600)' }}
            >
              {t.label}
              {!!t.count && (
                <span className="data-num rounded-full px-1.5 text-xs" style={{ backgroundColor: 'var(--color-status-warnSoft)', color: 'var(--color-status-warn)' }}>
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="flex flex-col gap-3">
        {failed === tab && (
          <div role="alert" className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-sm font-medium" style={{ color: 'var(--color-status-bad)' }}>
              Could not load the requests. Check your connection and try again.
            </p>
            <button type="button" onClick={retry} className="min-h-10 pointer-coarse:min-h-11 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
              Try again
            </button>
          </div>
        )}
        {failed !== tab && list === null && <p className="py-10 text-center text-sm" style={muted}>Loading…</p>}
        {failed !== tab && list?.length === 0 && (
          <div className="flex flex-col items-center gap-1.5 px-6 py-12 text-center">
            {tab === 'waiting' ? <CircleCheck size={28} strokeWidth={1.5} style={{ color: 'var(--color-status-ok)' }} /> : <History size={28} strokeWidth={1.5} style={muted} />}
            <p className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
              {tab === 'waiting' ? 'All caught up' : 'Nothing decided yet'}
            </p>
            <p className="max-w-xs text-sm" style={muted}>
              {tab === 'waiting' ? 'When someone asks to change an invoice or receipt that has been issued, the request lands here for you to approve or reject.' : 'Approved and rejected requests are kept here.'}
            </p>
          </div>
        )}
        {failed !== tab &&
          list?.map((r) => (
            <EditRequestCard
              key={r.id}
              request={r}
              isAdmin
              paid={r.document?.status === 'PAID'}
              showDocument
              onDecided={() => {
                loadWaiting();
                if (decided) loadDecided();
                onChanged();
              }}
            />
          ))}
      </div>
    </Drawer>
  );
}
