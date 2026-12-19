'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Drawer } from '../ui/Drawer';
import { leadsApi, type Lead } from '../../lib/leads-api';
import { ApiError } from '../../lib/api';
import { PhoneInput } from '../ui/inputs';
import { toast } from '../ui/Toast';
import { EMPTY_PICK, FollowUpPicker, pickToPayload, type PickerValue } from './FollowUpPicker';

const inputClass = 'w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]';
const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const labelClass = 'mb-1.5 block text-xs font-semibold uppercase';
const labelStyle = { color: 'var(--color-ink-600)', letterSpacing: '0.06em' };

/** Who they are. What was said lives in the log, so a new lead also takes the first note. */
export function LeadFormDrawer({ open, onClose, onSaved, lead }: { open: boolean; onClose: () => void; onSaved: (lead: Lead) => void; lead: Lead | null }) {
  const isEdit = !!lead;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [location, setLocation] = useState('');
  const [interest, setInterest] = useState('');
  const [source, setSource] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [pick, setPick] = useState<PickerValue>(EMPTY_PICK);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(lead?.name ?? '');
    setPhone(lead?.phone ?? '');
    setCompany(lead?.company ?? '');
    setContactRole(lead?.contactRole ?? '');
    setLocation(lead?.location ?? '');
    setInterest(lead?.interest ?? '');
    setSource(lead?.source ?? '');
    setEmail(lead?.email ?? '');
    setNote('');
    setPick(EMPTY_PICK);
  }, [open, lead]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      let saved: Lead;
      if (isEdit && lead) {
        saved = await leadsApi.update(lead.id, {
          name,
          phone: phone || null,
          company: company || null,
          contactRole: contactRole || null,
          location: location || null,
          interest: interest || null,
          source: source || null,
          email: email || null,
        });
      } else {
        const follow = pickToPayload(pick);
        saved = await leadsApi.create({
          name,
          phone: phone || undefined,
          company: company || undefined,
          contactRole: contactRole || undefined,
          location: location || undefined,
          interest: interest || undefined,
          source: source || undefined,
          email: email || undefined,
          note: note.trim() || undefined,
          touchType: 'VISIT',
          followUpAt: follow?.followUpAt ?? undefined,
          followUpHint: follow?.followUpHint ?? undefined,
        });
      }
      toast.success('Lead saved');
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save lead");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      guardUnsaved
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit lead' : 'New lead'}
      footer={
        <button type="submit" form="lead-form" disabled={saving} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add lead'}
        </button>
      }
    >
      <form id="lead-form" onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div>
          <label htmlFor="lead-name" className={labelClass} style={labelStyle}>Name</label>
          <input id="lead-name" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} style={inputStyle} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="lead-phone" className={labelClass} style={labelStyle}>Phone</label>
            <PhoneInput id="lead-phone" value={phone} onChange={setPhone} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="lead-role" className={labelClass} style={labelStyle}>Position</label>
            <input id="lead-role" value={contactRole} onChange={(e) => setContactRole(e.target.value)} placeholder="e.g. Procurement" className={inputClass} style={inputStyle} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="lead-company" className={labelClass} style={labelStyle}>Company / site</label>
            <input id="lead-company" value={company} onChange={(e) => setCompany(e.target.value)} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="lead-location" className={labelClass} style={labelStyle}>Location</label>
            <input id="lead-location" value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} style={inputStyle} />
          </div>
        </div>
        <div>
          <label htmlFor="lead-interest" className={labelClass} style={labelStyle}>Interested in</label>
          <input id="lead-interest" value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="e.g. cement, iron sheets" className={inputClass} style={inputStyle} />
        </div>

        {!isEdit && (
          <>
            <div>
              <label htmlFor="lead-note" className={labelClass} style={labelStyle}>What was said</label>
              <textarea id="lead-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Prices shared, what they asked for, when to call" className={inputClass} style={inputStyle} />
            </div>
            <div>
              <span className={labelClass} style={labelStyle}>Reach out</span>
              <FollowUpPicker value={pick} onChange={setPick} />
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="lead-source" className={labelClass} style={labelStyle}>Source</label>
            <input id="lead-source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Site visit, Referral" className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="lead-email" className={labelClass} style={labelStyle}>Email</label>
            <input id="lead-email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} style={inputStyle} />
          </div>
        </div>
      </form>
    </Drawer>
  );
}
