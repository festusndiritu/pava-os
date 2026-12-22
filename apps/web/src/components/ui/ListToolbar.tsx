'use client';

import type { ReactNode } from 'react';
import { Search, X } from 'lucide-react';

/** The one row above a list: which view on the left, search and filters on the right. Wraps on narrow screens. */
export function ListToolbar({ view, children }: { view?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-2">
      {view}
      {children && <div className={`flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1 ${view ? 'sm:justify-end' : ''}`}>{children}</div>}
    </div>
  );
}

export function SearchField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative w-full sm:w-auto sm:min-w-56 sm:max-w-sm sm:flex-1">
      <Search size={15} strokeWidth={2} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-ink-600)' }} />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-10 w-full rounded-md border py-2 pl-8 pr-9 text-sm outline-none focus:border-[var(--color-accent)] pointer-coarse:min-h-11 [&::-webkit-search-cancel-button]:hidden"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-ink-900)' }}
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="icon-btn absolute right-1 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-md" style={{ color: 'var(--color-ink-600)' }}>
          <X size={14} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}
