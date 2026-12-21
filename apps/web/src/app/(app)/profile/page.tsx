'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { api, ApiError } from '../../../lib/api';
import { DEFAULT_AVATAR } from '../../../lib/constants';
import { Avatar, AvatarPicker } from '../../../components/Avatar';
import { Switch } from '../../../components/ui/Switch';
import { PinPad } from '../../../components/login/PinPad';
import { FormSection } from '../../../components/ui/FormSection';
import { toast } from '../../../components/ui/Toast';
import { disablePush, enablePush, getPushStatus, type PushStatus } from '../../../lib/push';

function NameAvatarCard() {
  const { user, refreshMe } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [avatar, setAvatar] = useState(user?.avatar ?? DEFAULT_AVATAR);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch('/auth/profile', { name, avatar });
      await refreshMe();
      toast.success('Profile saved');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save profile");
    } finally {
      setSaving(false);
    }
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
          <AvatarPicker name={name} value={avatar} onChange={setAvatar} />
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md px-4 py-2 text-sm font-medium text-on-accent transition-colors disabled:opacity-60"
            style={{ backgroundColor: 'var(--color-accent)' }}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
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

function ChangePinCard() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'current' | 'new'>('current');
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

  if (!open) {
    return (
      <FormSection title="PIN">
        <button type="button" onClick={() => setOpen(true)} className="self-start rounded-md border px-4 py-2 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          Change PIN
        </button>
      </FormSection>
    );
  }

  return (
    <FormSection title="Change PIN" description={step === 'current' ? 'Current PIN' : 'New PIN'}>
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
            } else {
              submitNewPin(pin);
            }
          }}
        />
      </div>
      <button type="button" onClick={reset} disabled={saving} className="mt-2 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>
        Cancel
      </button>
    </FormSection>
  );
}

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success('Password changed');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't change password");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormSection title="Change password">
      <form onSubmit={handleSubmit} className="flex max-w-sm flex-col gap-4">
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

        <button
          type="submit"
          disabled={saving}
          className="self-start rounded-md px-4 py-2 text-sm font-medium text-on-accent transition-colors disabled:opacity-60"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          {saving ? 'Saving…' : 'Update password'}
        </button>
      </form>
    </FormSection>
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
          {user.role === 'STAFF' ? <ChangePinCard /> : <ChangePasswordCard />}
          <NotificationsCard />
        </div>
      </div>
    </div>
  );
}
