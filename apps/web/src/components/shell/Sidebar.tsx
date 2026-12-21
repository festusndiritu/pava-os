'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import Link from 'next/link';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { iconFor } from './nav-icons';
import { useNav } from './use-nav';
import type { ModuleKey } from '../../lib/constants';

type Item = { module: ModuleKey; href: string; label: string };

/**
 * The rail has no room for text, so the name appears beside the icon on hover and on keyboard focus.
 * It is drawn in a portal at the document root: the sidebar scrolls, and a scrolling box would clip it.
 */
function RailTip({ label, anchor }: { label: string; anchor: HTMLElement }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    setPos({ top: r.top + r.height / 2, left: r.right + 10 });
  }, [anchor]);
  if (!pos) return null;
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium"
      style={{ top: pos.top, left: pos.left, backgroundColor: 'var(--color-ink-900)', color: 'var(--color-surface)', boxShadow: '0 2px 8px rgba(16, 24, 40, 0.18)' }}
    >
      {label}
    </div>,
    document.body,
  );
}

function NavItem({ item, active, rail }: { item: Item; active: boolean; rail: boolean }) {
  const Icon = iconFor(item);
  const ref = useRef<HTMLAnchorElement>(null);
  const [tip, setTip] = useState(false);
  return (
    <>
      <Link
        ref={ref}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        onMouseEnter={() => rail && setTip(true)}
        onMouseLeave={() => setTip(false)}
        onFocus={() => rail && setTip(true)}
        onBlur={() => setTip(false)}
        className={`relative flex h-9 items-center rounded-md text-sm font-medium transition-colors ${rail ? 'justify-center' : 'gap-3 px-3'} ${
          active
            ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
            : 'text-[var(--color-ink-600)] hover:bg-[var(--color-bg)] hover:text-[var(--color-ink-900)]'
        }`}
      >
        {/* The current page is marked by more than colour: a bar on the leading edge. */}
        {active && <span aria-hidden className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r-full" style={{ backgroundColor: 'var(--color-accent)' }} />}
        <Icon size={18} strokeWidth={2} className="shrink-0" aria-hidden />
        <span className={rail ? 'sr-only' : 'truncate'}>{item.label}</span>
      </Link>
      {rail && tip && ref.current && <RailTip label={item.label} anchor={ref.current} />}
    </>
  );
}

function Group({ label, items, isActive, rail, first }: { label: string; items: Item[]; isActive: (href: string) => boolean; rail: boolean; first: boolean }) {
  // A group of one (Dashboard) needs no heading of its own.
  const heading = items.length > 1;
  return (
    <div className={first ? '' : 'mt-1'}>
      {heading &&
        (rail ? (
          !first && <div role="separator" className="mx-3 my-2 border-t" style={{ borderColor: 'var(--color-border)' }} />
        ) : (
          <h2 className="px-3 pb-1 pt-4 text-xs font-medium" style={{ color: 'var(--color-ink-400)' }}>
            {label}
          </h2>
        ))}
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.href}>
            <NavItem item={item} active={isActive(item.href)} rail={rail} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { sections, isActive } = useNav();
  const main = sections.filter((s) => !s.footer);
  const footer = sections.filter((s) => s.footer);
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [toggleTip, setToggleTip] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <div className={`flex h-16 shrink-0 items-center ${collapsed ? 'justify-center' : 'gap-3 px-5'}`}>
        <Image src="/icons/icon-192.png" alt={collapsed ? 'Pava OS' : ''} width={28} height={28} className="shrink-0 rounded-md object-contain" priority />
        {!collapsed && (
          <span className="truncate text-sm font-semibold tracking-tight" style={{ color: 'var(--color-ink-900)' }}>
            Pava OS
          </span>
        )}
      </div>

      <nav aria-label="Main" className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {main.map((section, i) => (
          <Group key={section.label} label={section.label} items={section.items} isActive={isActive} rail={collapsed} first={i === 0} />
        ))}
      </nav>

      <div className="shrink-0 border-t px-3 py-2" style={{ borderColor: 'var(--color-border)' }}>
        {footer.length > 0 && (
          <nav aria-label="Admin">
            {footer.map((section) => (
              <ul key={section.label} className="flex flex-col gap-0.5">
                {section.items.map((item) => (
                  <li key={item.href}>
                    <NavItem item={item} active={isActive(item.href)} rail={collapsed} />
                  </li>
                ))}
              </ul>
            ))}
          </nav>
        )}
        <button
          ref={toggleRef}
          type="button"
          onClick={onToggle}
          aria-pressed={collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onMouseEnter={() => collapsed && setToggleTip(true)}
          onMouseLeave={() => setToggleTip(false)}
          onFocus={() => collapsed && setToggleTip(true)}
          onBlur={() => setToggleTip(false)}
          className={`mt-1 flex h-9 w-full items-center rounded-md text-sm font-medium transition-colors hover:bg-[var(--color-bg)] hover:text-[var(--color-ink-900)] ${collapsed ? 'justify-center' : 'gap-3 px-3'}`}
          style={{ color: 'var(--color-ink-600)' }}
        >
          <ToggleIcon size={18} strokeWidth={2} className="shrink-0" aria-hidden />
          {!collapsed && 'Collapse'}
        </button>
        {collapsed && toggleTip && toggleRef.current && <RailTip label="Expand sidebar" anchor={toggleRef.current} />}
      </div>
    </div>
  );
}
