'use client';

import { ChevronRight, KeyRound } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { api, ApiError } from '../../../lib/api';
import { DEFAULT_AVATAR } from '../../../lib/constants';
import { Avatar, AvatarPicker } from '../../../components/Avatar';
import { Switch } from '../../../components/ui/Switch';
import { PinPad } from '../../../components/login/PinPad';
import { Modal } from '../../../components/ui/Modal';
import { FormSection } from '../../../components/ui/FormSection';
import { toast } from '../../../components/ui/Toast';
import { disablePush, enablePush, getPushStatus, type PushStatus } from '../../../lib/push';

function NameAvatarCard() {
  const { user, refreshMe } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [avatar, setAvatar] = useState(user?.avatar ?? DEFAULT_AVATAR);
  const [saving, setSaving] = useState(false);

  const dirty = name.trim() !== (user?.name ?? '');

  async function save(next: { name: string; avatar: typeof avatar }, message: string) {
    setSaving(true);
    try {
      await api.patch('/auth/profile', next);
      await refreshMe();
      toast.success(message);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save profile");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function pickAvatar(next: typeof avatar) {
    if (saving || next === avatar) return;
    const previous = avatar;
    setAvatar(next);
    // The saved name, so a half-typed one is not committed by picking a colour.
    if (!(await save({ name: user?.name ?? name, avatar: next }, 'Avatar updated'))) setAvatar(previous);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || !name.trim()) return;
    if (await save({ name: name.trim(), avatar }, 'Name saved')) setName(name.trim());
  }

  return (
    <FormSection title="Profile" description="Your display name and avatar">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="field-label">
            Display name
          </label>
          <input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={saving}
            className="field"
          />
        </div>

        <div>
          <p className="field-label">
            Avatar
          </p>
          <AvatarPicker name={name} value={avatar} onChange={pickAvatar} />
        </div>

        {dirty && (
          <div className="flex items-center gap-2">
            <button type="submit" disabled={saving || !name.trim()} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
              {saving ? 'Saving…' : 'Save name'}
            </button>
            <button type="button" onClick={() => setName(user?.name ?? '')} disabled={saving} className="rounded-md px-3 py-2 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>
              Cancel
            </button>
          </div>
        )}
      </form>
    </FormSection>
  );
}

function NotificationsCard() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [status, setStatus] = useState<PushStatus>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    getPushStatus(userId).then((st) => live && setStatus(st));
    return () => {
      live = false;
    };
  }, [userId]);

  async function toggle(on: boolean) {
    setBusy(true);
    try {
      setStatus(on ? await enablePush(userId) : await disablePush(userId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't update notifications");
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormSection title="Notifications" description="Alerts on this device.">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm" style={{ color: 'var(--color-ink-900)' }}>Push notifications</span>
        <Switch label="Push notifications" checked={status === 'on'} disabled={busy || (status !== 'on' && status !== 'off')} onChange={toggle} />
      </div>
    </FormSection>
  );
}

function SecurityRow({ title, hint, onClick }: { title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-[var(--color-bg)]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-accent-soft)', color: 'var(--color-accent)' }}>
        <KeyRound size={18} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>{title}</span>
        <span className="block text-xs" style={{ color: 'var(--color-ink-600)' }}>{hint}</span>
      </span>
      <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" style={{ color: 'var(--color-ink-400)' }} />
    </button>
  );
}

function ChangePinCard() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>('current');
  const [newPin, setNewPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  function reset() {
    setOpen(false);
    setStep('current');
    setCurrentPin('');
  }

  async function submitNewPin(newPin: string) {
    setSaving(true);
    setError(false);
    try {
      await api.post('/auth/change-pin', { currentPin, newPin });
      toast.success('PIN changed');
      reset();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't change PIN");
      setError(true);
      setStep('current');
      setCurrentPin('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SecurityRow title="Change PIN" hint="Used to unlock the app" onClick={() => setOpen(true)} />
      {open && (
        <Modal onClose={() => !saving && reset()} dismissOnBackdrop={false} label="Change PIN" className="max-h-[90dvh] max-w-sm overflow-y-auto p-5">
          <h2 className="text-base font-medium" style={{ color: 'var(--color-ink-900)' }}>Change PIN</h2>
          <p className="mb-4 mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>{step === 'current' ? 'Enter your current PIN' : step === 'new' ? 'Choose a new PIN' : 'Enter the new PIN again'}</p>
      <div className="flex justify-center py-2">
        <PinPad
          key={step}
          disabled={saving}
          error={error}
          onErrorClear={() => setError(false)}
          onComplete={(pin) => {
            if (step === 'current') {
              setCurrentPin(pin);
              setStep('new');
            } else if (step === 'new') {
              setNewPin(pin);
              setStep('confirm');
            } else if (pin === newPin) {
              submitNewPin(pin);
            } else {
              toast.error("PINs don't match. Choose the new PIN again.");
              setStep('new');
            }
          }}
        />
      </div>
      <button type="button" onClick={reset} disabled={saving} className="mt-2 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>
        Cancel
      </button>
        </Modal>
      )}
    </>
  );
}

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm.length > 0 && confirm !== newPassword;

  function close() {
    setOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirm('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirm) return;
    setSaving(true);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success('Password changed');
      close();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't change password");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SecurityRow title="Change password" hint="Used to sign in" onClick={() => setOpen(true)} />
      {open && (
        <Modal onClose={() => !saving && close()} dismissOnBackdrop={false} label="Change password" className="max-h-[90dvh] max-w-sm overflow-y-auto p-5">
          <h2 className="text-base font-medium" style={{ color: 'var(--color-ink-900)' }}>Change password</h2>
          <p className="mb-4 mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>Confirm your current password, then enter the new one twice.</p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="current-password" className="field-label">
            Current password
          </label>
          <input
            id="current-password"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            disabled={saving}
            className="field"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-password" className="field-label">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={saving}
            className="field"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirm-password" className="field-label">Confirm new password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={saving} aria-invalid={mismatch} className="field" />
          {mismatch && <p role="alert" className="text-xs" style={{ color: 'var(--color-status-bad)' }}>Passwords don&apos;t match.</p>}
        </div>

        <div className="flex items-center justify-end gap-2">
          <button type="submit" disabled={saving || !currentPassword || newPassword.length < 8 || confirm !== newPassword} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
            {saving ? 'Saving…' : 'Update password'}
          </button>
          <button type="button" onClick={close} disabled={saving} className="rounded-md px-3 py-2 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>
            Cancel
          </button>
        </div>
      </form>
        </Modal>
      )}
    </>
  );
}

function AdminPinCard() {
  const { user, refreshMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [saving, setSaving] = useState(false);
  const on = !!user?.hasPin;

  function close() {
    setOpen(false);
    setPassword('');
    setPin('');
    setAgain('');
  }

  async function save(next?: string) {
    setSaving(true);
    try {
      await api.post('/auth/admin-pin', { password, pin: next });
      await refreshMe();
      toast.success(next ? 'PIN saved' : 'PIN sign-in turned off');
      close();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save PIN");
    } finally {
      setSaving(false);
    }
  }

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  const ready = !!password && pin.length === 4 && pin === again;

  return (
    <>
      <SecurityRow title="PIN sign-in" hint={on ? 'On. Pick your name and enter your PIN.' : 'Off. Sign in faster with a 4-digit PIN.'} onClick={() => setOpen(true)} />
      {open && (
        <Modal onClose={() => !saving && close()} dismissOnBackdrop={false} label="PIN sign-in" className="max-h-[90dvh] max-w-sm overflow-y-auto p-5">
          <h2 className="text-base font-medium" style={{ color: 'var(--color-ink-900)' }}>{on ? 'Change your PIN' : 'Turn on PIN sign-in'}</h2>
          <p className="mb-4 mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>Your PIN gives full admin access, and your name will show on the sign-in screen.</p>
          <form onSubmit={(e) => { e.preventDefault(); if (ready) save(pin); }} className="flex flex-col gap-4">
            <label className="field-label">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="field mt-1.5" /></label>
            <label className="field-label">New PIN<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} className="field mt-1.5" /></label>
            <label className="field-label">Enter the PIN again<input type="password" inputMode="numeric" autoComplete="off" value={again} onChange={(e) => setAgain(digits(e.target.value))} className="field mt-1.5" /></label>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {on && (
                <button type="button" disabled={saving || !password} onClick={() => save()} className="mr-auto text-sm font-medium disabled:opacity-60" style={{ color: 'var(--color-status-bad)' }}>Turn off</button>
              )}
              <button type="button" onClick={close} disabled={saving} className="rounded-md px-3 py-2 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>Cancel</button>
              <button type="submit" disabled={saving || !ready} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>{saving ? 'Saving…' : 'Save PIN'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export default function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 p-4 sm:p-6">
      <header className="flex items-center gap-4 rounded-xl border p-5" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
        <Avatar name={user.name} avatar={user.avatar} size={72} />
        <div className="min-w-0">
          <h1 className="page-title truncate" style={{ color: 'var(--color-ink-900)' }}>{user.name}</h1>
          <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>{user.role === 'ADMIN' ? 'Administrator' : 'Staff'}</p>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NameAvatarCard />
        <div className="flex flex-col gap-5">
          {user.role === 'STAFF' ? (
            <ChangePinCard />
          ) : (
            <>
              <ChangePasswordCard />
              <AdminPinCard />
            </>
          )}
          <NotificationsCard />
        </div>
      </div>
    </div>
  );
}
