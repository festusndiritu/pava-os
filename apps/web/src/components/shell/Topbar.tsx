'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  ShoppingCart,
  User as UserIcon, ChevronRight } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { Avatar } from '../Avatar';
import { ThemeToggle } from '../ThemeToggle';
import { QuickCalculator } from './QuickCalculator';
import { GlobalSearch } from './GlobalSearch';
import { notificationsApi } from '../../lib/push';

function useTodayLabel() {
  const format = () =>
    new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date());

  const [label, setLabel] = useState(format);

  useEffect(() => {
    const id = setInterval(() => setLabel(format()), 60_000);
    return () => clearInterval(id);
  }, []);

  return label;
}

function useUnreadCount(enabled: boolean) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const load = () =>
      notificationsApi
        .unreadCount()
        .then((r) => !stale && setCount(r.count))
        .catch(() => {});
    load();
    // Push and the app's own events deliver changes promptly; the timer is only a slow safety net,
    // and it does nothing while the tab is hidden.
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 4 * 60_000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    // The service worker tells open tabs when a push arrives.
    const onWorkerMessage = (e: MessageEvent) => e.data?.type === 'pava:push' && load();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pava:notifications-changed', load);
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
    return () => {
      stale = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pava:notifications-changed', load);
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage);
    };
  }, [enabled]);

  return count;
}

export function Topbar({ onMenuClick, onExpandSidebar }: { onMenuClick: () => void; onExpandSidebar?: () => void }) {
  const { user, hasPermission, logout } = useAuth();
  const pathname = usePathname();
  const isPos = pathname?.startsWith('/pos') ?? false;

  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const today = useTodayLabel();
  const unread = useUnreadCount(!!user);

  useEffect(() => {
    if (isPos) return;

    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPos]);

  useEffect(() => {
    if (!menuOpen) return;

    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  if (!user) return null;

  return (
    <header
      data-app-topbar
      className="sticky top-0 z-20 flex h-14 items-center justify-between border-b px-4"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {onExpandSidebar && (
          <button type="button" onClick={onExpandSidebar} aria-label="Expand sidebar" title="Expand sidebar" className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--color-bg)] md:flex" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}>
            <ChevronRight size={16} strokeWidth={2} aria-hidden />
          </button>
        )}
        {isPos && (
          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Open menu"
            className="flex icon-btn shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--color-bg)]"
            style={{ color: 'var(--color-ink-600)' }}
          >
            <Menu size={19} strokeWidth={2} />
          </button>
        )}

        {!isPos && (
          <div className="flex shrink-0 items-center gap-2 md:hidden">
            <Image
              src="/icons/icon-192.png"
              alt=""
              width={24}
              height={24}
              className="rounded-md object-contain"
            />
            <span
              className="text-sm font-semibold tracking-tight"
              style={{ color: 'var(--color-ink-900)' }}
            >
              Pava OS
            </span>
          </div>
        )}

        <div
          className="hidden items-center gap-1.5 text-sm md:flex"
          style={{ color: 'var(--color-ink-600)' }}
        >
          <CalendarDays size={15} strokeWidth={2} />
          {today}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {!isPos && (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            title="Search (Ctrl/Cmd+K)"
            className="hidden h-9 w-64 items-center gap-2 rounded-md border px-3 text-left text-sm transition-colors hover:bg-[var(--color-bg)] lg:flex"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-ink-600)',
            }}
          >
            <Search size={16} strokeWidth={2} className="shrink-0" />

            <span className="flex-1 truncate">Search anything...</span>

            <kbd
              className="shrink-0 rounded border px-1.5 py-0.5 text-xs font-medium leading-none"
              style={{
                borderColor: 'var(--color-border)',
                color: 'var(--color-ink-600)',
                backgroundColor: 'var(--color-surface)',
              }}
            >
              Ctrl K
            </kbd>
          </button>
        )}

        {!isPos && (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            title="Search (Ctrl/Cmd+K)"
            className="flex icon-btn items-center justify-center rounded-md transition-colors hover:bg-[var(--color-bg)] lg:hidden"
            style={{ color: 'var(--color-ink-600)' }}
          >
            <Search size={17} strokeWidth={2} />
          </button>
        )}

        {hasPermission('POS') && !isPos && (
          <Link
            href="/pos"
            className="mr-1 flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-on-accent transition-colors"
            style={{ backgroundColor: 'var(--color-accent)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor =
                'var(--color-accent-hover)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor =
                'var(--color-accent)';
            }}
          >
            <ShoppingCart size={15} strokeWidth={2} />
            <span className="hidden sm:inline">POS</span>
          </Link>
        )}

        <QuickCalculator />

        <Link
          href="/notifications"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          title="Notifications"
          className="relative flex icon-btn items-center justify-center rounded-md transition-colors hover:bg-[var(--color-bg)]"
          style={{ color: pathname === '/notifications' ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
        >
          <Bell size={18} strokeWidth={2} />
          {unread > 0 && (
            <span
              className="data-num absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-semibold leading-none text-on-accent"
              style={{ backgroundColor: 'var(--color-status-bad)' }}
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Link>

        <div className="relative" ref={menuRef}>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex h-9 items-center gap-2 rounded-md px-1.5 transition-colors hover:bg-[var(--color-bg)]"
            style={{
              backgroundColor: menuOpen
                ? 'var(--color-bg)'
                : 'transparent',
            }}
          >
            <Avatar name={user.name} avatar={user.avatar} size={28} />

            <span
              className="hidden max-w-32 truncate text-sm font-medium sm:inline"
              style={{ color: 'var(--color-ink-900)' }}
            >
              {user.name}
            </span>

            <ChevronDown
              size={14}
              strokeWidth={2}
              style={{ color: 'var(--color-ink-600)' }}
            />
          </button>

          {menuOpen && (
            <div
              className="absolute right-0 top-full mt-2 w-56 overflow-hidden rounded-lg border py-1"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <div className="flex items-center gap-2.5 px-3 py-2.5">
                <Avatar name={user.name} avatar={user.avatar} size={32} />

                <div className="min-w-0">
                  <div
                    className="truncate text-sm font-medium"
                    style={{ color: 'var(--color-ink-900)' }}
                  >
                    {user.name}
                  </div>
                </div>
              </div>

              <div
                className="my-1 border-t"
                style={{ borderColor: 'var(--color-border)' }}
              />

              <Link
                href="/profile"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 text-sm transition-colors hover:bg-[var(--color-bg)]"
                style={{ color: 'var(--color-ink-900)' }}
              >
                <UserIcon size={15} strokeWidth={2} />
                Profile
              </Link>

              <div className="flex items-center justify-between px-3 py-2">
                <span
                  className="text-sm"
                  style={{ color: 'var(--color-ink-900)' }}
                >
                  Appearance
                </span>

                <ThemeToggle />
              </div>

              <div
                className="my-1 border-t"
                style={{ borderColor: 'var(--color-border)' }}
              />

              <button
                type="button"
                onClick={() => logout()}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--color-bg)]"
                style={{ color: 'var(--color-status-bad)' }}
              >
                <LogOut size={15} strokeWidth={2} />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>

      {searchOpen && (
        <GlobalSearch onClose={() => setSearchOpen(false)} />
      )}
    </header>
  );
}