'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMediaQuery } from '../../lib/use-media-query';
import { isWhatsAppLink, onWhatsAppLinkClick } from '../../lib/whatsapp';
import { useOverlayHistory } from '../../lib/use-overlay-history';

export interface RowAction {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  /** Makes the item a link (tel:, wa.me, a page) instead of a button. */
  href?: string;
  external?: boolean;
  tone?: 'default' | 'danger' | 'accent';
  disabled?: boolean;
  /** A second, smaller line: why an item is disabled, or what it will do. */
  hint?: string;
  separatorBefore?: boolean;
}

export type RowActionInput = RowAction | false | null | undefined;

export const actionList = (items: RowActionInput[]): RowAction[] => items.filter((i): i is RowAction => !!i);

const TONES = { default: 'var(--color-ink-900)', danger: 'var(--color-status-bad)', accent: 'var(--color-accent)' } as const;

/** The "⋮" button at the end of a row, and the menu it opens. */
export function ActionMenu({ actions, label, heading, outlined }: { actions: RowAction[];  label: string;  heading?: string;
  /** A bordered trigger the height of a page button, for use beside one. */
  outlined?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const menuId = useId();
  const sheet = useMediaQuery('(max-width: 767px)');

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setPos(null);
    if (returnFocus) triggerRef.current?.focus();
  }, []);
  // On a phone the menu is a bottom sheet: Back closes it rather than leaving the page.
  useOverlayHistory(() => close(false), open && sheet);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);

  useLayoutEffect(() => {
    if (!open || sheet || !triggerRef.current || !menuRef.current) return;
    const t = triggerRef.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    let top = t.bottom + gap;
    if (top + m.height > window.innerHeight - margin && t.top - gap - m.height >= margin) top = t.top - gap - m.height;
    top = Math.max(margin, Math.min(top, window.innerHeight - m.height - margin));
    const left = Math.max(margin, Math.min(t.right - m.width, window.innerWidth - m.width - margin));
    setPos({ top, left });
  }, [open, sheet, actions.length]);

  useEffect(() => {
    if (!open) return;
    const list = items();
    (focusOnOpen.current === 'last' ? list[list.length - 1] : list[0])?.focus();
  }, [open, pos === null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if (!sheet) close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, sheet, close]);

  // Escape closes this menu only, not the drawer or dialog the page may have open behind it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      close(true);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  function onTriggerKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      focusOnOpen.current = e.key === 'ArrowUp' ? 'last' : 'first';
      setOpen(true);
    }
  }

  function onMenuKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const list = items();
    if (list.length === 0) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length].focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i <= 0 ? list.length - 1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') {
      e.preventDefault();
      close(true);
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const ordered = [...list.slice(i + 1), ...list.slice(0, i + 1)];
      const hit = ordered.find((el) => el.textContent?.trim().toLowerCase().startsWith(ch));
      if (hit) {
        e.preventDefault();
        hit.focus();
      }
    }
  }

  function choose(action: RowAction) {
    close(true);
    action.onClick?.();
  }

  if (actions.length === 0) return null;

  const baseItem = 'flex w-full items-center gap-3 px-3 text-left text-sm outline-none transition-colors focus:bg-[var(--color-bg)] aria-disabled:cursor-not-allowed aria-disabled:opacity-45';
  const itemSize = sheet ? 'min-h-12' : 'min-h-10 pointer-coarse:min-h-11';

  const menu = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-label={heading ?? label}
      onKeyDown={onMenuKeyDown}
      onClick={(e) => e.stopPropagation()}
      className={
        sheet
          ? 'fixed inset-x-0 bottom-0 z-[71] max-h-[80vh] overflow-y-auto rounded-t-xl border-t pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-xl'
          : 'fixed z-[71] min-w-[13rem] max-w-[18rem] overflow-y-auto rounded-lg border py-1 shadow-lg'
      }
      style={{
        borderColor: 'var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        ...(sheet ? {} : { top: pos?.top ?? 0, left: pos?.left ?? 0, maxHeight: 'calc(100vh - 16px)', visibility: pos ? 'visible' : 'hidden' }),
      }}
    >
      {sheet && heading && (
        <p className="truncate px-4 pb-1 pt-3 text-xs font-medium uppercase" style={{ color: 'var(--color-ink-600)', letterSpacing: '0.04em' }}>
          {heading}
        </p>
      )}
      {actions.map((a, i) => {
        const Icon = a.icon;
        const content = (
          <>
            {Icon && <Icon size={16} strokeWidth={2} aria-hidden style={{ flexShrink: 0 }} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{a.label}</span>
              {a.hint && (
                <span className="block text-xs" style={{ color: 'var(--color-ink-600)' }}>
                  {a.hint}
                </span>
              )}
            </span>
          </>
        );
        const common = {
          role: 'menuitem' as const,
          tabIndex: -1,
          'aria-disabled': a.disabled || undefined,
          className: `${baseItem} ${itemSize} ${a.hint ? 'py-1.5' : ''}`,
          style: { color: TONES[a.tone ?? 'default'] },
        };
        return (
          <div key={`${a.label}-${i}`}>
            {a.separatorBefore && i > 0 && <div role="separator" className="my-1 border-t" style={{ borderColor: 'var(--color-border)' }} />}
            {a.href && !a.disabled ? (
              <a {...common} href={a.href} {...(a.external ? { target: '_blank', rel: 'noreferrer' } : {})} onClick={(e) => {
                if (isWhatsAppLink(a.href)) onWhatsAppLinkClick(e, a.href);
                close(false);
              }}>
                {content}
              </a>
            ) : (
              <button {...common} type="button" onClick={() => (a.disabled ? undefined : choose(a))}>
                {content}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title="Actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation(); // the row itself opens the record; the menu button must not
          focusOnOpen.current = 'first';
          if (open) close(false);
          else setOpen(true);
        }}
        onKeyDown={onTriggerKeyDown}
        className={`flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--color-bg)] ${outlined ? 'h-10 w-10 border pointer-coarse:h-11 pointer-coarse:w-11' : 'h-11 w-11 md:h-9 md:w-9'}`}
        style={{ color: 'var(--color-ink-600)', borderColor: 'var(--color-border)', backgroundColor: open ? 'var(--color-bg)' : outlined ? 'var(--color-surface)' : undefined }}
      >
        <MoreVertical size={17} strokeWidth={2} aria-hidden />
      </button>
      {open &&
        createPortal(
          <>
            {sheet && <div aria-hidden className="fixed inset-0 z-[70]" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }} onClick={(e) => { e.stopPropagation(); close(false); }} />}
            {menu}
          </>,
          document.body,
        )}
    </>
  );
}
