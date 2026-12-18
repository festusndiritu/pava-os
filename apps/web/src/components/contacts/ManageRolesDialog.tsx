'use client';

import { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { toast } from '../ui/Toast';
import { ApiError } from '../../lib/api';
import { contactsApi, type ContactRoleWithCount } from '../../lib/contacts-api';

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const fieldClass = 'min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm outline-none focus:border-[var(--color-accent)]';
const iconBtn = 'flex icon-btn shrink-0 items-center justify-center rounded-md border';

/** Rename, add and remove the roles a contact can have. Removing a role never removes contacts. */
export function ManageRolesDialog({ roles, onClose, onChanged }: { roles: ContactRoleWithCount[]; onClose: () => void; onChanged: () => void }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<ContactRoleWithCount | null>(null);

  async function run(task: () => Promise<unknown>, failMessage: string) {
    setBusy(true);
    try {
      await task();
      onChanged();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failMessage);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function rename(role: ContactRoleWithCount) {
    const name = (edits[role.id] ?? role.name).trim();
    if (!name || name === role.name) return;
    if (await run(() => contactsApi.renameRole(role.id, name), "Couldn't rename role")) {
      setEdits(({ [role.id]: _dropped, ...rest }) => rest);
    }
  }

  async function add() {
    const name = newName.trim();
    if (!name) return;
    if (await run(() => contactsApi.createRole(name), "Couldn't add role")) setNewName('');
  }

  return (
    <>
      <Modal onClose={onClose} label="Manage roles" placement="center" dismissOnBackdrop={false} className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-md">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--color-border)' }}>
          <h2 className="text-base font-semibold" style={{ color: 'var(--color-ink-900)' }}>
            Manage roles
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex icon-btn items-center justify-center rounded-md" style={{ color: 'var(--color-ink-600)' }}>
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="flex flex-col gap-2 overflow-y-auto px-5 py-4">
          {roles.length === 0 && (
            <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              No roles yet. Add one below, for example Supplier or Driver.
            </p>
          )}
          {roles.map((r) => {
            const value = edits[r.id] ?? r.name;
            const changed = value.trim() !== r.name && value.trim() !== '';
            return (
              <div key={r.id} className="flex items-center gap-1.5">
                <input
                  aria-label={`Rename ${r.name}`}
                  value={value}
                  disabled={busy}
                  onChange={(e) => setEdits((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void rename(r);
                    }
                  }}
                  className={fieldClass}
                  style={inputStyle}
                />
                <span className="w-14 shrink-0 text-right text-xs" style={{ color: 'var(--color-ink-600)' }}>
                  {r._count.contacts} {r._count.contacts === 1 ? 'contact' : 'contacts'}
                </span>
                {changed && (
                  <button type="button" onClick={() => void rename(r)} disabled={busy} aria-label={`Save name for ${r.name}`} className={iconBtn} style={{ borderColor: 'var(--color-border)', color: 'var(--color-accent)' }}>
                    <Check size={15} strokeWidth={2} />
                  </button>
                )}
                <button type="button" onClick={() => setRemoving(r)} disabled={busy} aria-label={`Delete ${r.name}`} className={iconBtn} style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
                  <Trash2 size={15} strokeWidth={2} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 border-t px-5 py-3.5" style={{ borderColor: 'var(--color-border)' }}>
          <input
            aria-label="New role name"
            value={newName}
            disabled={busy}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
            placeholder="New role, e.g. Supplier"
            className={fieldClass}
            style={inputStyle}
          />
          <button type="button" onClick={() => void add()} disabled={busy || !newName.trim()} className="flex min-h-10 pointer-coarse:min-h-11 shrink-0 items-center gap-1 rounded-md px-3 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
            <Plus size={15} strokeWidth={2} />
            Add
          </button>
        </div>
      </Modal>

      {removing && (
        <ConfirmDialog
          title={`Delete “${removing.name}”?`}
          description={removing._count.contacts > 0 ? `It will be taken off ${removing._count.contacts} contact${removing._count.contacts === 1 ? '' : 's'}. The contacts themselves stay.` : 'No contacts have this role.'}
          confirmLabel="Delete role"
          busy={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const role = removing;
            if (await run(() => contactsApi.deleteRole(role.id), "Couldn't delete role")) setRemoving(null);
          }}
        />
      )}
    </>
  );
}
