import type { ReactNode } from 'react';

/**
 * The frame for a page that is mostly one long table.
 *
 * From `md` up the page is exactly as tall as the screen below the top bar and never scrolls itself:
 * the title (and any filters you put above the table) stays where it is and only the rows move, under
 * column headings that stay put. Put the table in a `ListTableSlot` and give the `DataTable` `fill`.
 * On a phone the page scrolls as normal, since rows are cards there.
 */
export function ListPage({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    // 3.5rem is the top bar (h-14 in Topbar).
    <div className="mx-auto flex w-full max-w-[1400px] flex-col p-4 sm:p-6 md:h-[calc(100dvh-3.5rem)]">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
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
      {/* Filters and the like go here, each with its own top margin. */}
      {children}
    </div>
  );
}

/** Holds the `DataTable` and gives it whatever height is left under the header and filters (never less than about six rows; on a very short screen the page scrolls instead). */
export function ListTableSlot({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col md:min-h-72 md:flex-1">{children}</div>;
}
