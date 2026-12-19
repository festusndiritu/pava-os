'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, MessageCircle, Pencil, Phone, Trash2, UserPlus } from 'lucide-react';
import { Drawer } from '../ui/Drawer';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { toast } from '../ui/Toast';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { waHref } from '../../lib/phone';
import { onWhatsAppLinkClick } from '../../lib/whatsapp';
import { leadsApi, type Lead, type TouchType } from '../../lib/leads-api';
import { TOUCH_LABELS, ago, daysFromToday, followUpInfo } from '../../lib/lead-follow-up';
import { FollowUpPicker, pickToPayload, type PickerValue } from './FollowUpPicker';

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const labelClass = 'mb-1.5 block text-xs font-semibold uppercase';
const labelStyle = { color: 'var(--color-ink-600)', letterSpacing: '0.06em' };
const TYPES: TouchType[] = ['CALL', 'VISIT', 'WHATSAPP', 'PRICES_SENT', 'OTHER'];

function fmtWhen(iso: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** One lead: who they are, what was said so far, and a quick way to log the next touch. */
export function LeadDetailDrawer({ leadId, onClose, onChanged, onEdit }: { leadId: string | null; onClose: () => void; onChanged: () => void; onEdit: (lead: Lead) => void }) {
  const { user } = useAuth();
  const [lead, setLead] = useState<Lead | null>(null);
  const [type, setType] = useState<TouchType>('CALL');
  const [note, setNote] = useState('');
  const [pick, setPick] = useState<PickerValue>({ choice: 'KEEP', date: '' });
  const [saving, setSaving] = useState(false);
  const [changingDate, setChangingDate] = useState(false);
  const [datePick, setDatePick] = useState<PickerValue>({ choice: 'NONE', date: '' });
  const [removing, setRemoving] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // A follow-up that is already due is what this touch just dealt with, so it starts cleared; a future one stays unless changed.
  const resetLog = useCallback((l: Lead) => {
    setType('CALL');
    setNote('');
    setPick({ choice: l.followUpAt && daysFromToday(l.followUpAt) > 0 ? 'KEEP' : 'NONE', date: '' });
    setChangingDate(false);
  }, []);

  const load = useCallback(async () => {
    if (!leadId) return;
    try {
      const l = await leadsApi.get(leadId);
      setLead(l);
      resetLog(l);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't open lead");
      closeRef.current();
    }
  }, [leadId, resetLog]);

  useEffect(() => {
    setLead(null);
    load();
  }, [load]);

  function apply(next: Lead) {
    setLead(next);
    resetLog(next);
    onChanged();
  }

  async function run<T>(fn: () => Promise<T>, fail: string): Promise<T | undefined> {
    setSaving(true);
    try {
      return await fn();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : fail);
    } finally {
      setSaving(false);
    }
  }

  async function logTouch() {
    if (!lead) return;
    if (pick.choice === 'DATE' && !pick.date) return toast.error('Pick a date or choose another option');
    const follow = pickToPayload(pick);
    const next = await run(
      () => leadsApi.addTouch(lead.id, { type, note: note.trim() || undefined, ...(follow ? { changeFollowUp: true, ...follow } : {}) }),
      "Couldn't save",
    );
    if (next) {
      toast.success('Logged');
      apply(next);
    }
  }

  async function saveDate() {
    if (!lead) return;
    if (datePick.choice === 'DATE' && !datePick.date) return toast.error('Pick a date or choose another option');
    const follow = pickToPayload(datePick);
    if (!follow) return setChangingDate(false);
    const next = await run(() => leadsApi.setFollowUp(lead.id, follow), "Couldn't save");
    if (next) apply(next);
  }

  async function toggleDormant() {
    if (!lead) return;
    const next = await run(() => leadsApi.setStatus(lead.id, lead.status === 'DORMANT' ? 'PROSPECT' : 'DORMANT'), "Couldn't update");
    if (next) apply(next);
  }

  async function convert() {
    if (!lead) return;
    const res = await run(() => leadsApi.convertToCustomer(lead.id), "Couldn't convert lead");
    if (res) {
      toast.success('Added to customers');
      apply(res.lead);
    }
  }

  async function removeTouch(id: string) {
    if (!lead) return;
    const next = await run(() => leadsApi.removeTouch(lead.id, id), "Couldn't remove entry");
    setRemoving(null);
    if (next) apply(next);
  }

  const fu = lead ? followUpInfo(lead) : null;
  const canRemove = (authorId?: string) => user?.role === 'ADMIN' || (!!authorId && authorId === user?.id);

  return (
    <Drawer
      wide
      open={!!leadId}
      onClose={onClose}
      title={lead?.name ?? 'Lead'}
      subtitle={lead ? [lead.contactRole, lead.company].filter(Boolean).join(' · ') || undefined : undefined}
    >
      {!lead ? (
        <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>Loading…</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2 text-sm" style={{ color: 'var(--color-ink-600)' }}>
            <div className="flex flex-wrap items-center gap-2">
              {lead.status === 'CUSTOMER' && <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ color: 'var(--color-status-ok)', border: '1px solid var(--color-status-ok)' }}>Customer</span>}
              {lead.status === 'DORMANT' && <span className="rounded-full border px-2 py-0.5 text-xs font-semibold" style={{ borderColor: 'var(--color-border)' }}>Dormant</span>}
              {lead.interest && <span>Interested in <span style={{ color: 'var(--color-ink-900)' }}>{lead.interest}</span></span>}
            </div>
            {lead.phone && (
              <div className="flex flex-wrap items-center gap-2">
                <a href={`tel:${lead.phone}`} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
                  <Phone size={14} strokeWidth={2} />
                  {lead.phone}
                </a>
                <a href={waHref(lead.phone)} target="_blank" rel="noreferrer" onClick={(e) => onWhatsAppLinkClick(e, waHref(lead.phone!))} aria-label={`Message ${lead.name} on WhatsApp`} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-status-ok)' }}>
                  <MessageCircle size={14} strokeWidth={2} />
                  WhatsApp
                </a>
              </div>
            )}
            {lead.location && <p className="flex items-center gap-1 text-xs"><MapPin size={11} strokeWidth={2} />{lead.location}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase" style={{ letterSpacing: '0.06em' }}>Next</span>
              <span className="text-sm font-medium" style={{ color: fu?.color }}>{fu?.label}</span>
              <button type="button" onClick={() => setChangingDate((v) => !v)} className="text-xs font-medium underline" style={{ color: 'var(--color-accent)' }}>
                {changingDate ? 'Cancel' : 'Change'}
              </button>
            </div>
            {changingDate && (
              <div className="rounded-md border p-3" style={{ borderColor: 'var(--color-border)' }}>
                <FollowUpPicker value={datePick} onChange={setDatePick} />
                <button type="button" disabled={saving} onClick={saveDate} className="mt-3 rounded-md px-3 py-1.5 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
                  Save
                </button>
              </div>
            )}
          </div>

          <section className="rounded-md border p-3.5" style={{ borderColor: 'var(--color-border)' }} aria-label="Log a touch">
            <span className={labelClass} style={labelStyle}>Log a touch</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type of touch">
              {TYPES.map((t) => {
                const on = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setType(t)}
                    className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-2.5 text-xs font-medium"
                    style={{ borderColor: on ? 'var(--color-accent)' : 'var(--color-border)', backgroundColor: on ? 'var(--color-accent-soft)' : 'transparent', color: on ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
                  >
                    {TOUCH_LABELS[t]}
                  </button>
                );
              })}
            </div>
            <textarea
              aria-label="What was said"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="What was said, e.g. asked for iron sheet prices, call end of month"
              className="mt-3 w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
              style={inputStyle}
            />
            <span className={`${labelClass} mt-3`} style={labelStyle}>Next touch</span>
            <FollowUpPicker value={pick} onChange={setPick} allowKeep={!!lead.followUpAt && daysFromToday(lead.followUpAt) > 0} keepLabel="Keep current" />
            <button type="button" disabled={saving} onClick={logTouch} className="mt-3 rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </section>

          <section aria-label="History">
            <span className={labelClass} style={labelStyle}>History</span>
            {lead.interactions.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>Nothing logged yet.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {lead.interactions.map((i) => (
                  <li key={i.id} className="border-l-2 pl-3" style={{ borderColor: 'var(--color-border)' }}>
                    <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--color-ink-600)' }}>
                      <span>
                        <span className="font-semibold" style={{ color: 'var(--color-ink-900)' }}>{TOUCH_LABELS[i.type]}</span> · {i.createdBy.name} · {fmtWhen(i.createdAt)} ({ago(i.createdAt)})
                      </span>
                      {canRemove(i.createdById) && (
                        <button type="button" aria-label="Remove entry" onClick={() => setRemoving(i.id)} className="flex icon-btn items-center justify-center rounded-md" style={{ color: 'var(--color-ink-600)' }}>
                          <Trash2 size={13} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                    {i.note && <p className="mt-0.5 whitespace-pre-wrap text-sm" style={{ color: 'var(--color-ink-900)' }}>{i.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-2 border-t pt-4" style={{ borderColor: 'var(--color-border)' }}>
            <button type="button" onClick={() => onEdit(lead)} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
              <Pencil size={14} strokeWidth={2} />
              Edit details
            </button>
            {!lead.convertedCustomerId && (
              <button type="button" disabled={saving} onClick={convert} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-accent)' }}>
                <UserPlus size={14} strokeWidth={2} />
                Add to customers
              </button>
            )}
            {lead.status !== 'CUSTOMER' && (
              <button type="button" disabled={saving} onClick={toggleDormant} className="min-h-9 pointer-coarse:min-h-11 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
                {lead.status === 'DORMANT' ? 'Reactivate' : 'Mark dormant'}
              </button>
            )}
          </div>
        </div>
      )}

      {removing && (
        <ConfirmDialog title="Remove this entry?" description="It's removed from the history." confirmLabel="Remove" busy={saving} onCancel={() => setRemoving(null)} onConfirm={() => removeTouch(removing)} />
      )}
    </Drawer>
  );
}
