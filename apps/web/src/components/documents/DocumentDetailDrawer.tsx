'use client';

import { useEffect, useState } from 'react';
import { FilePenLine, Pencil, Receipt, Share2, Trash2, Truck } from 'lucide-react';
import { Drawer } from '../ui/Drawer';
import { canEditQuote, documentsApi, isPartPaid, paidOn, paymentState, type EditRequest, type SaleDocument } from '../../lib/documents-api';
import { useAuth } from '../../lib/auth-context';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EditRequestCard, EditRequestDialog } from './EditRequests';
import { settingsApi, type BusinessSettings } from '../../lib/settings-api';
import { buildDocumentViewModel, buildPaymentSlipViewModel } from '../../lib/document-view-model';
import { ThermalDocument } from './ThermalDocument';
import { shareNotice } from '../../lib/pdf';
import { printReceipt } from '../../lib/print-receipt';
import { ApiError } from '../../lib/api';
import { FulfilmentDialog, defaultStockQty, type FulfilmentLine } from './FulfilmentDialog';
import { DeliveryNoteDialog } from './DeliveryNoteDialog';
import { EtimsReference } from './EtimsReference';
import { useMediaQuery } from '../../lib/use-media-query';
import { readStockShortfalls } from '../../lib/pos-api';
import { money } from '../../lib/format';
import { NumericInput, toNumber } from '../ui/inputs';
import { toast } from '../ui/Toast';

function docTypeLabel(type: string) {
  return type === 'QUOTE' ? 'Quote' : type === 'INVOICE' ? 'Invoice' : type === 'DELIVERY_NOTE' ? 'Delivery note' : 'Receipt';
}

function fmtDate(iso: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

const PART_PAID = { label: 'Part-paid', bg: 'var(--color-status-warnSoft)', fg: 'var(--color-status-warn)' };

const STATUS_LABEL: Record<string, { label: string; bg: string; fg: string }> = {
  DRAFT: { label: 'Draft', bg: 'var(--color-bg)', fg: 'var(--color-ink-600)' },
  QUOTED: { label: 'Quote', bg: 'var(--color-accent-soft)', fg: 'var(--color-accent)' },
  INVOICED: { label: 'Invoiced', bg: 'var(--color-status-warnSoft)', fg: 'var(--color-status-warn)' },
  PAID: { label: 'Paid', bg: 'var(--color-status-okSoft)', fg: 'var(--color-status-ok)' },
  CANCELLED: { label: 'Cancelled', bg: 'var(--color-status-badSoft)', fg: 'var(--color-status-bad)' },
};

export function DocumentDetailDrawer({
  documentId,
  onClose,
  onChanged,
  onEdit,
}: {
  documentId: string | null;
  onClose: () => void;
  onChanged: () => void;
  // Only the Quotes screen passes this; without it no Edit button is shown.
  onEdit?: (id: string) => void;
}) {
  const [doc, setDoc] = useState<SaleDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fulfilmentOpen, setFulfilmentOpen] = useState(false);
  const [fulfilmentKey, setFulfilmentKey] = useState(0);
  const [sharing, setSharing] = useState(false);
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  // What was received now, by method, towards the balance.
  const [cash, setCash] = useState('');
  const [mpesa, setMpesa] = useState('');
  // What the customer actually settles for, when it is less than the invoice total.
  const [agreed, setAgreed] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [unmergeOpen, setUnmergeOpen] = useState(false);
  const [editRequests, setEditRequests] = useState<EditRequest[]>([]);
  const [deliveryNoteOpen, setDeliveryNoteOpen] = useState(false);
  const mobile = useMediaQuery('(max-width: 767px)');
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  // Thermal is the only print format here now — the A4 off-screen sheet and its Print button were dropped.
  const [printTick, setPrintTick] = useState(0);
  // Which payment's slip to print; null prints the document itself.
  const [slipId, setSlipId] = useState<string | null>(null);
  const printVm = () => (doc ? (slipId ? buildPaymentSlipViewModel(doc, settings, slipId) : null) ?? buildDocumentViewModel(doc, settings) : null);

  useEffect(() => {
    settingsApi.get().then(setSettings).catch(() => {});
  }, []);

  // Waits for the print-source node to actually be in the DOM before printing — this only matters
  // on the very first click, since after that it's already mounted, but requestAnimationFrame costs
  // nothing either way.
  useEffect(() => {
    if (printTick === 0 || !doc) return;
    const id = requestAnimationFrame(() => printReceipt(printVm()!));
    return () => cancelAnimationFrame(id);
  }, [printTick]);

  async function load() {
    if (!documentId) return;
    setLoading(true);
    const loaded = await documentsApi.get(documentId);
    setDoc(loaded);
    setLoading(false);
    // Edits only apply to issued invoices and receipts; a failure to read the list must never stop
    // the document itself from opening.
    if (loaded.status === 'INVOICED' || loaded.status === 'PAID') {
      documentsApi.editRequestsFor(documentId).then(setEditRequests).catch(() => setEditRequests([]));
    } else setEditRequests([]);
  }

  useEffect(() => {
    load();
    setFulfilmentOpen(false);
    setEditOpen(false);
    setDeleteOpen(false);
    setUnmergeOpen(false);
    setDeliveryNoteOpen(false);
    setCash('');
    setMpesa('');
    setAgreed('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId]);

  if (!documentId) return null;
  const agreedAmount = toNumber(agreed);
  // An agreed final amount only applies to a plain invoice; a merged invoice, and the invoices inside one, settle at their totals.
  const canAgree = !!doc && doc.status === 'INVOICED' && !doc.mergedIntoId;
  const settleTotal = doc && canAgree && agreedAmount !== null && agreedAmount > 0 && agreedAmount < doc.total ? agreedAmount : (doc?.total ?? 0);
  const settleDiscount = doc ? doc.total - settleTotal : 0;
  const paid = doc ? paidOn(doc) : 0;
  const owing = Math.max(0, settleTotal - paid);
  const cashAmount = toNumber(cash) ?? 0;
  const mpesaAmount = toNumber(mpesa) ?? 0;
  const received = cashAmount + mpesaAmount;
  const payProblem = received <= 0 ? 'Enter the amount received' : received > owing ? `That is more than the ${money(owing)} owing` : null;
  const finishes = received > 0 && received === owing;

  async function runAction(fn: () => Promise<SaleDocument>) {
    setBusy(true);
    try {
      await fn();
      setCash('');
      setMpesa('');
      setAgreed('');
      await load();
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't complete action");
    } finally {
      setBusy(false);
    }
  }

  // Splits each line between the shop's stock and goods supplied from elsewhere, then raises the invoice.
  async function convertToInvoice(rows: FulfilmentLine[]) {
    if (!doc) return;
    setBusy(true);
    try {
      await documentsApi.convertToInvoice(doc.id, {
        fulfilment: rows.map((r) => ({ itemId: r.key, stockQty: r.stockQty, supplierSource: r.stockQty < r.qty ? r.supplierSource.trim() || undefined : undefined })),
      });
      setFulfilmentOpen(false);
      await load();
      onChanged();
    } catch (err) {
      // The shelf moved since the dialog opened: show the new numbers.
      if (err instanceof ApiError && readStockShortfalls(err.details)) {
        toast.error('Stock changed — check where each item comes from');
        await load();
        setFulfilmentKey((k) => k + 1);
      } else {
        toast.error(err instanceof ApiError ? err.message : "Couldn't convert to invoice");
      }
    } finally {
      setBusy(false);
    }
  }

  // Lines of a quote as the fulfilment dialog sees them.
  function fulfilmentLines(d: SaleDocument): FulfilmentLine[] {
    const shelf = new Map<string, number>();
    return d.items
      .filter((i) => i.productId)
      .map((i) => {
        const available = shelf.get(i.productId!) ?? Math.max(0, i.product?.stockQuantity ?? 0);
        const stockQty = defaultStockQty(i.qty, available);
        shelf.set(i.productId!, available - stockQty);
        return { key: i.id, name: i.description, unit: i.product?.unit?.symbol ?? '', qty: i.qty, available, stockQty, supplierSource: '' };
      });
  }

  async function handleShare() {
    if (!doc) return;
    setSharing(true);
    try {
      const { shareDocumentAsPdf } = await import('../../lib/pdf/document-pdf');
      const result = await shareDocumentAsPdf(doc, settings);
      if (result !== 'cancelled') toast.success(shareNotice(result, docNumber ?? docTypeLabel(doc.type)));
    } catch {
      toast.error("Couldn't share");
    } finally {
      setSharing(false);
    }
  }

  const status = doc
    ? doc.status === 'MERGED'
      ? { ...(paymentState(doc) === 'PAID' ? STATUS_LABEL.PAID : PART_PAID), label: `Merged · ${paymentState(doc) === 'PAID' ? 'paid' : paymentState(doc) === 'PART' ? 'part-paid' : 'unpaid'}` }
      : isPartPaid(doc)
        ? PART_PAID
        : STATUS_LABEL[doc.status]
    : null;
  const isDeliveryNote = doc?.type === 'DELIVERY_NOTE';
  const docNumber = doc?.receiptNumber ?? doc?.invoiceNumber ?? doc?.quoteNumber ?? doc?.deliveryNoteNumber;

  return (
    <>
      {/* Rendered as a sibling of the Drawer, not inside it — the Drawer's panel sits inside a fixed, absolutely-positioned overlay, and printing from inside that positioned ancestor is what offsets the thermal output (see ReceiptDialog.tsx for the same fix). */}
      {doc && !deliveryNoteOpen && <ThermalDocument vm={printVm()!} variant="print" />}
      <Drawer
        open
        onClose={onClose}
        title={doc?.customer?.businessName || doc?.customer?.name || doc?.customerName || 'Walk-in customer'}
        subtitle={doc ? `${docNumber ? `${docNumber} · ` : ''}${docTypeLabel(doc.type)} · ${fmtDate(doc.createdAt)}` : undefined}
        footer={
          doc && (
            <div className="flex flex-col gap-2">
              {(doc.status === 'INVOICED' || (doc.status === 'MERGED' && owing > 0)) && (
                <div className="rounded-md border p-3" style={{ borderColor: 'var(--color-border)' }}>
                  <p className="text-xs font-medium" style={{ color: 'var(--color-ink-600)' }}>
                    {doc.status === 'MERGED' ? 'Take payment for all the invoices' : 'Take payment'}
                  </p>
                  <p className="mt-1 text-sm data-num" style={{ color: 'var(--color-ink-900)' }}>
                    {paid > 0 ? `Paid ${money(paid)} · ` : ''}
                    <span className="font-semibold" style={{ color: 'var(--color-status-warn)' }}>Owing {money(owing)}</span>
                  </p>
                  <div className="mt-2 flex flex-col gap-2">
                    {canAgree && (
                    <div>
                      <label htmlFor="settle-agreed" className="mb-1 block text-xs" style={{ color: 'var(--color-ink-600)' }}>
                        Agreed final amount (optional)
                      </label>
                      <NumericInput
                        id="settle-agreed"
                        value={agreed}
                        onChange={setAgreed}
                        placeholder={money(doc.total)}
                        className="data-num min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }}
                      />
                      {settleDiscount > 0 && (
                        <p className="mt-1 text-xs" style={{ color: 'var(--color-status-warn)' }}>
                          Discount {money(settleDiscount)}
                        </p>
                      )}
                    </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="pay-cash" className="mb-1 block text-xs" style={{ color: 'var(--color-ink-600)' }}>Cash</label>
                        <NumericInput id="pay-cash" value={cash} onChange={setCash} className="data-num min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }} />
                      </div>
                      <div>
                        <label htmlFor="pay-mpesa" className="mb-1 block text-xs" style={{ color: 'var(--color-ink-600)' }}>M-Pesa</label>
                        <NumericInput id="pay-mpesa" value={mpesa} onChange={setMpesa} className="data-num min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' }} />
                      </div>
                    </div>
                    {owing > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => { setCash(String(owing)); setMpesa(''); }} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
                          Full balance in cash
                        </button>
                        <button type="button" onClick={() => { setMpesa(String(owing)); setCash(''); }} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
                          Full balance on M-Pesa
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={busy || !!payProblem}
                      onClick={() =>
                        runAction(() =>
                          documentsApi.recordPayment(doc.id, {
                            payments: [...(cashAmount > 0 ? [{ method: 'CASH' as const, amount: cashAmount }] : []), ...(mpesaAmount > 0 ? [{ method: 'MPESA' as const, amount: mpesaAmount }] : [])],
                            discount: settleDiscount > 0 ? doc.discount + settleDiscount : undefined,
                          }),
                        )
                      }
                      className="min-h-10 pointer-coarse:min-h-11 rounded-md px-3 text-sm font-semibold text-on-accent disabled:opacity-60"
                      style={{ backgroundColor: 'var(--color-accent)' }}
                    >
                      {payProblem ?? (finishes ? `Take final payment · ${money(received)}` : `Record payment · ${money(received)}`)}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                {doc.status === 'QUOTED' && (
                  <>
                    <button type="button" disabled={busy} onClick={() => runAction(() => documentsApi.cancel(doc.id))} className="flex-1 rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-bad)' }}>
                      Cancel quote
                    </button>
                    <button type="button" disabled={busy} onClick={() => setFulfilmentOpen(true)} className="flex-1 rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
                      Convert to invoice
                    </button>
                  </>
                )}
                {doc.status === 'INVOICED' && !doc.mergedIntoId && paid === 0 && (
                  <button type="button" disabled={busy} onClick={() => runAction(() => documentsApi.cancel(doc.id))} className="flex-1 rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-bad)' }}>
                    Cancel invoice
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {onEdit && canEditQuote(doc) && (
                  <button type="button" disabled={busy} onClick={() => onEdit(doc.id)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                    <Pencil size={14} strokeWidth={2} />
                    Edit quote
                  </button>
                )}
                {doc.status === 'MERGED' && (
                  <button type="button" disabled={busy} onClick={() => setUnmergeOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-bad)' }}>
                    Unmerge
                  </button>
                )}
                {(doc.status === 'INVOICED' || doc.status === 'PAID') && !doc.mergedIntoId && doc.type !== 'DELIVERY_NOTE' && (
                  <button type="button" disabled={busy || editRequests.some((r) => r.status === 'PENDING')} onClick={() => setEditOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                    <FilePenLine size={14} strokeWidth={2} />
                    Request edit
                  </button>
                )}
                {doc.status === 'CANCELLED' && doc.type === 'QUOTE' && (
                  <button type="button" disabled={busy} onClick={() => setDeleteOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-bad)' }}>
                    <Trash2 size={14} strokeWidth={2} />
                    Delete quote
                  </button>
                )}
                {doc.type !== 'DELIVERY_NOTE' && (doc.status === 'QUOTED' || doc.status === 'INVOICED' || doc.status === 'PAID') && (
                  <button type="button" disabled={busy} onClick={() => setDeliveryNoteOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                    <Truck size={14} strokeWidth={2} />
                    Delivery note
                  </button>
                )}
                {!mobile && (
                  <button type="button" onClick={() => { setSlipId(null); setPrintTick((t) => t + 1); }} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                    <Receipt size={14} strokeWidth={2} />
                    Print
                  </button>
                )}
                <button type="button" disabled={sharing} onClick={handleShare} className="flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                  <Share2 size={14} strokeWidth={2} />
                  {sharing ? 'Preparing…' : 'Share'}
                </button>
              </div>
            </div>
          )
        }
      >

      {doc && fulfilmentOpen && (
        <FulfilmentDialog
          key={fulfilmentKey}
          title="Where does this order come from?"
          lines={fulfilmentLines(doc)}
          confirmLabel="Create invoice"
          busy={busy}
          onCancel={() => setFulfilmentOpen(false)}
          onConfirm={convertToInvoice}
        />
      )}

      {doc && editOpen && <EditRequestDialog doc={doc} onClose={() => setEditOpen(false)} onSent={load} />}

      {doc && unmergeOpen && (
        <ConfirmDialog
          title="Unmerge this invoice?"
          description="The invoices go back to being separate, with every payment kept as recorded. This merged invoice is cancelled."
          confirmLabel="Unmerge"
          busy={busy}
          onCancel={() => setUnmergeOpen(false)}
          onConfirm={() => { setUnmergeOpen(false); runAction(() => documentsApi.unmerge(doc.id)); }}
        />
      )}

      {doc && deleteOpen && (
        <ConfirmDialog
          title="Delete this quote?"
          description="Cancelled and never invoiced. Deleting is permanent."
          confirmLabel="Delete quote"
          busy={busy}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await documentsApi.deleteQuote(doc.id);
              toast.success('Quote deleted');
              setDeleteOpen(false);
              onChanged();
              onClose();
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : "Couldn't delete the quote");
              setDeleteOpen(false);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

      {doc && deliveryNoteOpen && <DeliveryNoteDialog doc={doc} onClose={() => setDeliveryNoteOpen(false)} />}

      {loading && (
        <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
          Loading…
        </p>
      )}

      {doc && !loading && (
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between">
            {doc.type === 'DELIVERY_NOTE' ? (
              <span className="rounded-full px-2.5 py-1 text-xs font-medium" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-600)' }}>
                Delivery note
              </span>
            ) : (
              status && (
                <span className="rounded-full px-2.5 py-1 text-xs font-medium" style={{ backgroundColor: status.bg, color: status.fg }}>
                  {status.label}
                </span>
              )
            )}
            <p className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
              By {doc.createdBy.name}
            </p>
          </div>

          {(doc.type === 'INVOICE' || doc.type === 'RECEIPT') && (doc.status === 'INVOICED' || doc.status === 'PAID') && (
            <EtimsReference
              doc={doc}
              onSaved={async () => {
                await load();
                onChanged();
              }}
            />
          )}

          {isDeliveryNote && (doc.deliveryLocation || doc.deliveryPhone) && (
            <div className="flex flex-col gap-0.5 text-sm">
              {doc.deliveryLocation && <p style={{ color: 'var(--color-ink-900)' }}>{doc.deliveryLocation}</p>}
              {doc.deliveryPhone && <p style={{ color: 'var(--color-ink-600)' }}>{doc.deliveryPhone}</p>}
            </div>
          )}

          {/* A delivery note is a dispatch document — quantities only, never prices, in the drawer as well as on the printed sheet. */}
          <div className="overflow-hidden rounded-md border" style={{ borderColor: 'var(--color-border)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}>
                  <th className="px-3 py-2 font-medium" style={{ color: 'var(--color-ink-600)' }}>Item</th>
                  {isDeliveryNote ? (
                    <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--color-ink-600)' }}>Quantity</th>
                  ) : (
                    <>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--color-ink-600)' }}>Qty × Price</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--color-ink-600)' }}>Total</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {doc.items.map((item) => (
                  <tr key={item.id} className="border-b last:border-0" style={{ borderColor: 'var(--color-border)' }}>
                    <td className="px-3 py-2" style={{ color: 'var(--color-ink-900)' }}>
                      {item.description}
                      {item.stockQty !== null && item.stockQty < item.qty && (
                        <p className="data-num mt-0.5 text-xs" style={{ color: 'var(--color-status-warn)' }}>
                          {isDeliveryNote
                            ? `Collect ${item.qty - item.stockQty} ${item.product?.unit?.symbol ?? ''} from ${item.supplierSource || 'elsewhere'}`
                            : `${item.stockQty} from shop · ${item.qty - item.stockQty} from ${item.supplierSource || 'elsewhere'}`}
                        </p>
                      )}
                    </td>
                    {isDeliveryNote ? (
                      <td className="px-3 py-2 text-right font-medium data-num" style={{ color: 'var(--color-ink-900)' }}>
                        {item.qty} {item.product?.unit?.symbol ?? ''}
                      </td>
                    ) : (
                      <>
                        <td className="px-3 py-2 text-right data-num" style={{ color: 'var(--color-ink-600)' }}>
                          {item.qty} × {money(item.unitPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium data-num" style={{ color: 'var(--color-ink-900)' }}>
                          {money(item.lineTotal)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={isDeliveryNote ? 'hidden' : 'flex flex-col gap-1 text-sm'}>
            {(doc.transportMode !== 'DISTRIBUTED' || doc.discount > 0) && (
              <div className="flex justify-between">
                <span style={{ color: 'var(--color-ink-600)' }}>Subtotal</span>
                <span className="data-num" style={{ color: 'var(--color-ink-900)' }}>{money(doc.transportMode !== 'DISTRIBUTED' ? doc.subtotal : doc.total + doc.discount)}</span>
              </div>
            )}
            {doc.transportAmount > 0 && doc.transportMode !== 'DISTRIBUTED' && (
              <div className="flex justify-between">
                <span style={{ color: 'var(--color-ink-600)' }}>Transport</span>
                <span className="data-num" style={{ color: 'var(--color-ink-900)' }}>{money(doc.transportAmount)}</span>
              </div>
            )}
            {doc.transportMode === 'DISTRIBUTED' && (
              <p className="text-right text-xs" style={{ color: 'var(--color-ink-600)' }}>Delivery included in prices</p>
            )}
            {doc.discount > 0 && (
              <div className="flex justify-between">
                <span style={{ color: 'var(--color-ink-600)' }}>Discount</span>
                <span className="data-num" style={{ color: 'var(--color-ink-900)' }}>-{money(doc.discount)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-semibold">
              <span style={{ color: 'var(--color-ink-900)' }}>Total</span>
              <span className="data-num" style={{ color: 'var(--color-ink-900)' }}>{money(doc.total)}</span>
            </div>
          </div>

          {doc.status === 'MERGED' && doc.mergedChildren && (
            <div className="rounded-md border p-3 text-sm" style={{ borderColor: 'var(--color-border)' }}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-ink-600)' }}>Invoices in this merged invoice</p>
              <ul className="mt-2 flex flex-col gap-1">
                {doc.mergedChildren.map((c) => {
                  const cPaid = c.payments.reduce((sum, p) => sum + p.amount, 0);
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-3 data-num">
                      <span style={{ color: 'var(--color-ink-900)' }}>{c.invoiceNumber ?? 'Invoice'}</span>
                      <span style={{ color: cPaid >= c.total ? 'var(--color-status-ok)' : 'var(--color-ink-600)' }}>
                        {cPaid >= c.total ? 'Paid' : `${money(c.total - cPaid)} owing`} · {money(c.total)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {doc.mergedInto && (
            <p className="rounded-md border p-3 text-sm" style={{ borderColor: 'var(--color-status-warn)', color: 'var(--color-ink-900)' }}>
              Part of merged invoice {doc.mergedInto.invoiceNumber ?? ''}. Pay it there, or unmerge that invoice first to edit or cancel this one.
            </p>
          )}

          {doc.notes && (
            <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              Notes: {doc.notes}
            </p>
          )}

          <div className="flex flex-col gap-0.5 text-xs" style={{ color: 'var(--color-ink-600)' }}>
            {doc.type === 'QUOTE' && doc.status === 'QUOTED' && doc.validUntil && (
              <p style={new Date(doc.validUntil).getTime() < Date.now() ? { color: 'var(--color-status-warn)' } : undefined}>
                {new Date(doc.validUntil).getTime() < Date.now() ? 'Expired' : 'Valid until'}: {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(doc.validUntil))}
              </p>
            )}
            {doc.invoicedAt && <p>Invoiced: {fmtDate(doc.invoicedAt)}</p>}
            {doc.paidAt && <p>Paid: {fmtDate(doc.paidAt)}</p>}
            {doc.status === 'INVOICED' && doc.payments && doc.payments.length > 0 && (
              <div className="flex flex-col gap-0.5">
                <p className="font-medium" style={{ color: 'var(--color-ink-900)' }}>Payments so far</p>
                {doc.payments.map((p) => (
                  <p key={p.id} className="flex items-center justify-between gap-2">
                    <span>{p.createdAt ? `${fmtDate(p.createdAt)} · ` : ''}{p.method === 'MPESA' ? 'M-Pesa' : 'Cash'} {money(p.amount)}</span>
                    {!mobile && (
                      <button type="button" onClick={() => { setSlipId(p.id); setPrintTick((t) => t + 1); }} className="text-xs font-medium underline" style={{ color: 'var(--color-accent)' }}>
                        Print slip
                      </button>
                    )}
                  </p>
                ))}
              </div>
            )}
            {doc.status === 'PAID' && doc.payments && doc.payments.length > 1 && (
              <p>Paid with: {doc.payments.map((p) => `${p.method === 'MPESA' ? 'M-Pesa' : p.method === 'STORE_CREDIT' ? 'Store credit' : 'Cash'} ${money(p.amount)}`).join(' + ')}</p>
            )}
            {!!doc.changeGiven && <p>Change given: {money(doc.changeGiven)}</p>}
            {!!doc.changeToCredit && <p>Change kept as customer credit: {money(doc.changeToCredit)}</p>}
            {!!doc.balanceLeft && <p style={{ color: 'var(--color-status-warn)' }}>Left owing on account: {money(doc.balanceLeft)}</p>}
            {!!doc.balanceCollected && <p>Earlier balance settled with this sale: {money(doc.balanceCollected)}</p>}
            {(!!doc.changeGiven || !!doc.changeToCredit) && doc.payments && (
              <p>
                Received in full: {money(doc.payments.filter((p) => p.method !== 'STORE_CREDIT').reduce((sum, p) => sum + p.amount, 0) + (doc.changeGiven || 0) + (doc.changeToCredit || 0))} (sale {money(doc.total)}
                {doc.balanceCollected ? ` + earlier balance ${money(doc.balanceCollected)}` : ''})
              </p>
            )}
          </div>

          {editRequests.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-ink-600)' }}>
                Edit requests
              </p>
              {editRequests.map((r) => (
                <EditRequestCard
                  key={r.id}
                  request={r}
                  isAdmin={!!isAdmin}
                  paid={doc.status === 'PAID'}
                  onDecided={() => {
                    load();
                    onChanged();
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </Drawer>
    </>
  );
}