'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Drawer } from '../ui/Drawer';
import { contactsApi, type Contact, type ContactRole } from '../../lib/contacts-api';
import { ApiError } from '../../lib/api';
import { PhoneInput } from '../ui/inputs';
import { toast } from '../ui/Toast';

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const labelClass = 'mb-1.5 block text-xs font-semibold uppercase';
const labelStyle = { color: 'var(--color-ink-600)', letterSpacing: '0.06em' };

export function ContactFormDrawer({ open, onClose, onSaved, contact, roles, onRolesChanged }: { open: boolean; onClose: () => void; onSaved: () => void; contact: Contact | null; roles: ContactRole[]; onRolesChanged: () => void }) {
  const isEdit = !!contact;
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [newRole, setNewRole] = useState('');
  const [addingRole, setAddingRole] = useState(false);
  const [phone, setPhone] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(contact?.name ?? '');
    setCompany(contact?.company ?? '');
    setRoleIds(contact?.roles.map((r) => r.id) ?? []);
    setNewRole('');
    setPhone(contact?.phone ?? '');
    setAltPhone(contact?.altPhone ?? '');
    setNotes(contact?.notes ?? '');
  }, [open, contact]);

  function toggleRole(id: string) {
    setRoleIds((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]));
  }

  async function addRole() {
    const name = newRole.trim();
    if (!name) return;
    const existing = roles.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      setRoleIds((prev) => (prev.includes(existing.id) ? prev : [...prev, existing.id]));
      setNewRole('');
      return;
    }
    setAddingRole(true);
    try {
      const created = await contactsApi.createRole(name);
      onRolesChanged();
      setRoleIds((prev) => [...prev, created.id]);
      setNewRole('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't add role");
    } finally {
      setAddingRole(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        company: company || undefined,
        roleIds,
        phone: phone || undefined,
        altPhone: altPhone || undefined,
        notes: notes || undefined,
      };
      if (isEdit && contact) await contactsApi.update(contact.id, { ...payload, company: company || null, phone: phone || null, altPhone: altPhone || null, notes: notes || null });
      else await contactsApi.create(payload);
      toast.success('Contact saved');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save contact");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      guardUnsaved
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit contact' : 'New contact'}
      footer={
        <div className="flex items-center gap-3">
          <button type="submit" form="contact-form" disabled={saving} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add contact'}
          </button>
        </div>
      }
    >
      <form id="contact-form" onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div>
          <label htmlFor="contactformdrawer-name" className={labelClass} style={labelStyle}>Name</label>
          <input id="contactformdrawer-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </div>
        <div>
          <label htmlFor="contactformdrawer-company" className={labelClass} style={labelStyle}>Company</label>
          <input id="contactformdrawer-company" value={company} onChange={(e) => setCompany(e.target.value)} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="contactformdrawer-phone" className={labelClass} style={labelStyle}>Phone</label>
            <PhoneInput id="contactformdrawer-phone" value={phone} onChange={setPhone} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
          </div>
          <div>
            <label htmlFor="contactformdrawer-alternate-phone" className={labelClass} style={labelStyle}>Alternate phone</label>
            <PhoneInput id="contactformdrawer-alternate-phone" value={altPhone} onChange={setAltPhone} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
          </div>
        </div>
        <div>
          <span id="contactformdrawer-roles" className={labelClass} style={labelStyle}>Roles</span>
          <div role="group" aria-labelledby="contactformdrawer-roles" className="flex flex-wrap gap-1.5">
            {roles.map((r) => {
              const on = roleIds.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleRole(r.id)}
                  className="min-h-8 pointer-coarse:min-h-10 rounded-full border px-3 text-sm"
                  style={on ? { borderColor: 'var(--color-accent)', backgroundColor: 'var(--color-accent-soft)', color: 'var(--color-accent)' } : { borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}
                >
                  {r.name}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex gap-1.5">
            <input
              aria-label="New role name"
              value={newRole}
              disabled={addingRole}
              onChange={(e) => setNewRole(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addRole();
                }
              }}
              placeholder="Add a role, e.g. Supplier"
              className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
              style={inputStyle}
            />
            <button type="button" onClick={() => void addRole()} disabled={addingRole || !newRole.trim()} aria-label="Add role" className="flex icon-btn shrink-0 items-center justify-center rounded-md border disabled:opacity-60" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
              <Plus size={15} strokeWidth={2} />
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="contactformdrawer-notes" className={labelClass} style={labelStyle}>Notes</label>
          <textarea id="contactformdrawer-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </div>
      </form>
    </Drawer>
  );
}