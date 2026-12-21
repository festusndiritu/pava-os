'use client';

import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Avatar } from '../Avatar';

interface StaffOption {
  id: string;
  name: string;
  avatar: string | null;
}

export function StaffGrid({
  onSelect,
}: {
  onSelect: (staff: StaffOption) => void;
}) {
  const [staff, setStaff] = useState<StaffOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<StaffOption[]>('/auth/staff', { auth: false })
      .then(setStaff)
      .catch(() =>
        setError(
          'Could not reach the server. Check your connection and try again.',
        ),
      );
  }, []);

  if (error) {
    return (
      <div className="py-10 text-center">
        <p
          className="text-sm"
          style={{ color: 'var(--color-status-bad)' }}
        >
          {error}
        </p>
      </div>
    );
  }

  if (!staff) {
    return (
      <div className="flex flex-col gap-3">
        {[0, 1].map((i) => (
          <div key={i} className="h-[4.5rem] animate-pulse rounded-2xl" style={{ backgroundColor: 'var(--color-border)' }} />
        ))}
      </div>
    );
  }

  if (staff.length === 0) {
    return (
      <div className="px-4 py-10 text-center">
        <p
          className="font-medium"
          style={{ color: 'var(--color-ink-900)' }}
        >
          No active staff accounts yet
        </p>

        <p
          className="mt-1 text-sm"
          style={{ color: 'var(--color-ink-600)' }}
        >
          Ask an administrator to create one under Users &amp; Access.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {staff.map((s) => (
        <button key={s.id} type="button" onClick={() => onSelect(s)} className="flex w-full items-center gap-4 rounded-2xl border p-3 pr-4 text-left transition hover:border-[var(--color-accent)] active:scale-[0.98]" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)', boxShadow: 'var(--shadow-card)' }}>
          <Avatar name={s.name} avatar={s.avatar} size={48} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>{s.name}</span>
          <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-ink-400)' }} />
        </button>
      ))}
    </div>
  );
}
