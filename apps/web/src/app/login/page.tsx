'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { ApiError } from '../../lib/api';
import { toast } from '../../components/ui/Toast';
import { Avatar } from '../../components/Avatar';
import { ThemeToggle } from '../../components/ThemeToggle';
import { homePath } from '../../lib/home-path';
import { BrandPanel } from '../../components/login/BrandPanel';
import { StaffGrid } from '../../components/login/StaffGrid';
import { PinPad } from '../../components/login/PinPad';
import { AdminLoginForm } from '../../components/login/AdminLoginForm';

interface StaffOption {
  id: string;
  name: string;
  avatar: string | null;
}

type Mode = 'staff-grid' | 'staff-pin' | 'admin';

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, offlineSession, loginWithPin } = useAuth();

  const [mode, setMode] = useState<Mode>('staff-grid');
  const [selectedStaff, setSelectedStaff] = useState<StaffOption | null>(null);
  const [pinError, setPinError] = useState(false);
  const [pinSubmitting, setPinSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace(homePath(offlineSession));
    }
  }, [loading, user, offlineSession, router]);

  async function handlePinComplete(pin: string) {
    if (!selectedStaff) return;

    setPinSubmitting(true);
    setPinError(false);

    try {
      await loginWithPin(selectedStaff.id, pin);
      router.replace(homePath());
    } catch (err) {
      setPinError(true);
      toast.error(err instanceof ApiError ? err.message : "Couldn't sign in");
    } finally {
      setPinSubmitting(false);
    }
  }

  return (
    <main
      className="min-h-screen lg:grid lg:grid-cols-2"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <BrandPanel />

      <div className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 py-12">
        <svg aria-hidden="true" viewBox="0 0 400 140" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-36 w-full" style={{ fill: 'var(--color-accent)' }}>
          <path opacity="0.08" d="M0 70C80 20 160 110 250 75S360 30 400 45V140H0Z" />
          <path opacity="0.12" d="M0 105C90 70 170 140 260 112S360 80 400 95V140H0Z" />
        </svg>
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>

        <div className="mb-6 flex items-center gap-2.5 lg:hidden">
          <img
            src="/icons/icon-192.png"
            alt="Pava OS"
            width={32}
            height={32}
            className="rounded-lg"
          />

          <h1
            className="text-lg font-semibold tracking-tight"
            style={{ color: 'var(--color-ink-900)' }}
          >
            Pava OS
          </h1>
        </div>

        <div className="w-full max-w-sm">
          {mode !== 'staff-pin' && <p
            className="mb-6 text-center text-sm"
            style={{ color: 'var(--color-ink-600)' }}
          >
            {mode === 'admin'
              ? 'Administrator sign-in'
              : 'Select your account to continue'}
          </p>}

          {mode === 'staff-grid' && (
            <StaffGrid
              onSelect={(staff) => {
                setSelectedStaff(staff);
                setMode('staff-pin');
                setPinError(false);
              }}
            />
          )}

          {mode === 'staff-pin' && selectedStaff && (
            <div className="flex w-full flex-col items-center gap-4">
              <Avatar
                name={selectedStaff.name}
                avatar={selectedStaff.avatar}
                size={64}
              />

              <p
                className="text-sm font-medium"
                style={{ color: 'var(--color-ink-900)' }}
              >
                {selectedStaff.name}
              </p>

              <PinPad
                onComplete={handlePinComplete}
                error={pinError}
                disabled={pinSubmitting}
                onErrorClear={() => setPinError(false)}
              />

              <button
                type="button"
                onClick={() => {
                  setMode('staff-grid');
                  setSelectedStaff(null);
                  setPinError(false);
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium"
                style={{ color: 'var(--color-accent)' }}
              >
                <ArrowLeft size={15} strokeWidth={2} />
                Not you?
              </button>
            </div>
          )}

          {mode === 'admin' && (
            <AdminLoginForm
              onSuccess={() => router.replace(homePath())}
            />
          )}

          {mode !== 'staff-pin' && (
            <div
              className="mt-8 border-t pt-4 text-center"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <button
                type="button"
                onClick={() =>
                  setMode(mode === 'admin' ? 'staff-grid' : 'admin')
                }
                className="inline-flex items-center gap-1.5 text-sm"
                style={{ color: 'var(--color-ink-600)' }}
              >
                {mode === 'admin' ? (
                  <>
                    <ArrowLeft size={14} strokeWidth={2} />
                    Back to staff sign-in
                  </>
                ) : (
                  <>
                    <ShieldCheck size={14} strokeWidth={2} />
                    Sign in as administrator
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}