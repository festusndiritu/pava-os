'use client';

import type { ReactNode } from 'react';
import { ActionMenu, actionList, type RowActionInput } from './ActionMenu';

/**
 * A page header's buttons: the main one (`children`) always shows; the rest sit beside it on wide screens
 * and move into a "⋮" menu on phones.
 */
export function HeaderActions({ secondary, children }: { secondary: RowActionInput[]; children?: ReactNode }) {
  const items = actionList(secondary);
  return (
    <div className="flex items-center gap-2">
      {items.map((a) => {
        const Icon = a.icon;
        return (
          <button
            key={a.label}
            type="button"
            onClick={a.onClick}
            disabled={a.disabled}
            className="hidden min-h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-medium disabled:opacity-50 pointer-coarse:min-h-11 md:flex"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)', backgroundColor: 'var(--color-surface)' }}
          >
            {Icon && <Icon size={15} strokeWidth={2} aria-hidden />}
            {a.label}
          </button>
        );
      })}
      {children}
      {items.length > 0 && (
        <div className="md:hidden">
          <ActionMenu outlined actions={items} label="More actions" />
        </div>
      )}
    </div>
  );
}
