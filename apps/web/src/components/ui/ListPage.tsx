import type { ReactNode } from 'react';

/**
 * The frame for a page that is mostly one long table.
 *
 * From `md` up the page is exactly as tall as the screen below the top bar and never scrolls itself:
 * the title stays where it is and only the rows move, under column headings that stay put (give the
 * `DataTable` inside it `fill`). On a phone the page scrolls as normal, since rows are cards there.
 */
export function ListPage({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    // 3.5rem is the top bar (h-14 in Topbar).
    <div className="mx-auto flex w-full max-w-[1400px] flex-col p-4 sm:p-6 md:h-[calc(100dvh-3.5rem)]">
      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title" style={{ color: 'var(--color-ink-900)' }}>
            {title}
          </h1>
          {subtitle && (
            <p className="mt-0.5 text-sm" style={{ color: 'var(--color-ink-600)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {action}
      </div>
      <div className="mt-5 flex flex-col md:min-h-0 md:flex-1">{children}</div>
    </div>
  );
}
