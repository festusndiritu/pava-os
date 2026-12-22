'use client';

import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ChevronsUpDown, Minus } from 'lucide-react';
import type { PaginationState, RowSelection, SortDir, SortState } from '../../lib/use-data-table';
import { fmtNumber } from '../../lib/format';
import { TablePagination } from './TablePagination';
import { Select } from './inputs';
import { ActionMenu, actionList, type RowActionInput } from './ActionMenu';

export interface Column<T> {
  id: string;
  header: ReactNode;
  label?: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  sortable?: boolean;
  defaultDir?: SortDir;
  hideBelow?: 'lg' | 'xl';
  /** Fixed share of the table, so headings don't shift when the rows change (another view, or none at all). */
  width?: string;
  className?: string;
}

const HIDE_BELOW = { lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' } as const;
const border = { borderColor: 'var(--color-border)' };
// Column headings carry their own background and bottom line (a border on a sticky cell would scroll away with the rows).
const HEAD_STYLE = { backgroundColor: 'var(--color-surface)', boxShadow: 'inset 0 -1px 0 var(--color-border)' } as const;

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | null;
  rowKey: (row: T) => string;
  caption: string;
  rowLabel?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** What can be done to this row, collected behind one "⋮" button at its end (a popover on desktop, a bottom sheet on phones). */
  actions?: (row: T) => RowActionInput[];
  renderCard: (row: T) => ReactNode;
  /** Extra content under a row, opened by a chevron (or by the row itself when it has no onRowClick). */
  detail?: (row: T) => ReactNode;

  sort?: SortState | null;
  onSortChange?: (next: SortState) => void;

  selection?: RowSelection<T>;
  bulkActions?: ReactNode;
  selectAllMatching?: () => Promise<T[]>;

  pagination?: PaginationState;
  /** True while the next page or sort is loading; the rows on screen dim instead of vanishing. */
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** What to show when there are no rows (and no error). */
  empty: ReactNode;
  skeletonRows?: number;
  /** Which view the rows on screen belong to; when it changes they fade in. */
  viewKey?: string;
  /** A figure about the whole list (a total, say), shown at the right of the footer. */
  summary?: ReactNode;
  /**
   * Fill the height the parent gives (use inside `ListPage`): the rows scroll inside the table, the
   * column headings stay at its top and the pagination at its bottom. Phones are unaffected.
   */
  fill?: boolean;
}

function SortButton<T>({ column, sort, onSortChange }: { column: Column<T>; sort?: SortState | null; onSortChange: (next: SortState) => void }) {
  const active = sort?.id === column.id;
  const next: SortDir = active ? (sort!.dir === 'asc' ? 'desc' : 'asc') : (column.defaultDir ?? 'asc');
  const Icon = !active ? ChevronsUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
  const name = column.label ?? (typeof column.header === 'string' ? column.header : column.id);
  return (
    <button
      type="button"
      onClick={() => onSortChange({ id: column.id, dir: next })}
      title={`Sort by ${name}, ${next === 'asc' ? 'ascending' : 'descending'}`}
      className="-mx-1.5 inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded px-1.5 font-medium transition-colors hover:bg-[var(--color-border)]"
      style={{ color: active ? 'var(--color-ink-900)' : 'var(--color-ink-600)' }}
    >
      {column.header}
      <Icon size={13} strokeWidth={2} aria-hidden style={{ opacity: active ? 1 : 0.5 }} />
    </button>
  );
}

/** `quiet` boxes (the ones on rows) only appear on hover, focus, once something is selected, and on touch screens; see `.pava-check-quiet`. */
function Checkbox({ checked, indeterminate, label, onClick, quiet }: { checked: boolean; indeterminate?: boolean; label: string; onClick: (e: MouseEvent<HTMLInputElement>) => void; quiet?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const some = !!indeterminate && !checked;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    // The whole 36px (44px on touch) cell is the target; the input covers it and the box is drawn in the middle.
    <label className="relative flex h-11 w-11 cursor-pointer items-center justify-center md:h-9 md:w-9">
      {/* The click handler does the work (it can see shiftKey); onChange only keeps React's controlled input quiet. */}
      <input ref={ref} type="checkbox" checked={checked} onChange={() => {}} onClick={onClick} aria-label={label} className="pava-checkbox-input" />
      <span aria-hidden data-on={checked || some} className={`pava-check ${quiet ? 'pava-check-quiet' : ''}`}>
        {checked ? <Check size={12} strokeWidth={3} /> : some ? <Minus size={12} strokeWidth={3} /> : null}
      </span>
    </label>
  );
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  rowLabel,
  onRowClick,
  actions,
  renderCard,
  detail,
  sort,
  onSortChange,
  selection,
  bulkActions,
  selectAllMatching,
  pagination,
  loading,
  error,
  onRetry,
  empty,
  skeletonRows = 5,
  viewKey,
  summary,
  fill,
}: DataTableProps<T>) {
  const HEAD = fill ? 'md:sticky md:top-0 md:z-10' : '';
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectingAll, setSelectingAll] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const lastIndex = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const firstPage = useRef(true);

  useEffect(() => {
    lastIndex.current = null;
    setExpanded(null);
    // Moving to another page of a long table: bring its top back into view (not on first render,
    // and not if the top is already visible).
    if (firstPage.current) firstPage.current = false;
    else if (fill && scrollRef.current) scrollRef.current.scrollTo({ top: 0 });
    else if (rootRef.current && rootRef.current.getBoundingClientRect().top < 0) rootRef.current.scrollIntoView({ block: 'start' });
  }, [pagination?.page, pagination?.pageSize]);

  const selectable = !!selection;
  const hasRows = !!rows && rows.length > 0;
  const status: 'loading' | 'error' | 'empty' | 'rows' = error && !hasRows ? 'error' : rows === null ? 'loading' : rows.length === 0 ? 'empty' : 'rows';
  // Nothing to list: the message takes the whole table and sits in the middle of it.
  const centred = !!fill && (status === 'empty' || status === 'error');
  const bodyKey = viewKey === undefined ? undefined : `${viewKey}:${status === 'loading'}`;
  const bodyFade = viewKey === undefined ? '' : 'pava-fade-in';
  const colCount = (selectable ? 1 : 0) + (detail ? 1 : 0) + columns.length + (actions ? 1 : 0);

  const pageKeys = rows?.map(rowKey) ?? [];
  const selectedOnPage = selection ? pageKeys.filter((k) => selection.has(k)).length : 0;
  const allOnPage = hasRows && selectedOnPage === pageKeys.length;
  const someOnPage = selectedOnPage > 0 && !allOnPage;

  function togglePage() {
    if (!selection || !rows) return;
    selection.setMany(rows, !allOnPage);
    lastIndex.current = null;
  }

  function onCheck(e: MouseEvent<HTMLInputElement>, index: number, row: T) {
    if (!selection || !rows) return;
    if (e.shiftKey && lastIndex.current !== null && lastIndex.current !== index) {
      const [a, b] = [Math.min(lastIndex.current, index), Math.max(lastIndex.current, index)];
      selection.setMany(rows.slice(a, b + 1), !selection.has(rowKey(row)));
    } else {
      selection.toggle(row);
    }
    lastIndex.current = index;
  }

  async function selectEverything() {
    if (!selectAllMatching || !selection) return;
    setSelectingAll(true);
    setSelectError(null);
    try {
      selection.replace(await selectAllMatching());
    } catch {
      setSelectError('Could not select every match. Try again.');
    } finally {
      setSelectingAll(false);
    }
  }

  function activate(row: T) {
    if (onRowClick) onRowClick(row);
    else if (detail) setExpanded((cur) => (cur === rowKey(row) ? null : rowKey(row)));
  }

  function onRowKeyDown(e: KeyboardEvent<HTMLElement>, row: T) {
    // Only the row itself: Enter or Space on a checkbox or button inside it belongs to that control.
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(row);
    }
  }

  const clickable = !!onRowClick || !!detail;
  const sortOptions = columns
    .filter((c) => c.sortable)
    .flatMap((c) => {
      const name = c.label ?? (typeof c.header === 'string' ? c.header : c.id);
      return [
        { value: `${c.id}:asc`, label: `${name} ↑` },
        { value: `${c.id}:desc`, label: `${name} ↓` },
      ];
    });
  const total = pagination?.total ?? rows?.length ?? 0;
  const moreThanPage = !!rows && total > rows.length;
  const everythingSelected = !!selection && moreThanPage && selection.count >= total;

  const errorBlock = (
    <div role="alert" className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <p className="text-sm font-medium" style={{ color: 'var(--color-status-bad)' }}>
        {error}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="min-h-10 pointer-coarse:min-h-11 rounded-md border px-3 text-sm font-medium" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          Try again
        </button>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className={`overflow-hidden rounded-xl border ${fill ? 'md:flex md:min-h-0 md:flex-1 md:flex-col' : ''}`} style={{ ...border, backgroundColor: 'var(--color-surface)' }} aria-busy={loading || status === 'loading'}>
      {selection && selection.count > 0 && (
        <div
          role="region"
          aria-label="Bulk actions"
          // In a filled table the bar sits under the rows (above the pagination). At the top it would push every row down the moment the first one is ticked, and the next click would land on the wrong row.
          className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 ${fill ? 'border-b md:order-1 md:border-b-0 md:border-t' : 'border-b'}`} style={{ ...border, backgroundColor: 'var(--color-accent-soft)' }}>
          <span aria-live="polite" className="text-sm font-semibold data-num" style={{ color: 'var(--color-accent)' }}>
            {fmtNumber(selection.count)} selected
          </span>
          {selectAllMatching && allOnPage && moreThanPage && !everythingSelected && (
            <span className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              All {rows!.length} on this page are selected.{' '}
              <button type="button" onClick={selectEverything} disabled={selectingAll} className="font-medium underline disabled:opacity-60" style={{ color: 'var(--color-accent)' }}>
                {selectingAll ? 'Selecting…' : `Select all ${fmtNumber(total)} matching`}
              </button>
            </span>
          )}
          {everythingSelected && (
            <span className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              All {fmtNumber(total)} matching are selected.
            </span>
          )}
          {selectError && (
            <span role="alert" className="text-sm" style={{ color: 'var(--color-status-bad)' }}>
              {selectError}
            </span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {bulkActions}
            <button type="button" onClick={selection.clear} className="min-h-10 pointer-coarse:min-h-11 rounded-md px-3 text-sm font-medium" style={{ color: 'var(--color-ink-600)' }}>
              Clear selection
            </button>
          </div>
        </div>
      )}

      {error && hasRows && (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-sm" style={{ ...border, backgroundColor: 'var(--color-status-badSoft)', color: 'var(--color-status-bad)' }}>
          <span>{error}</span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="shrink-0 font-medium underline">
              Try again
            </button>
          )}
        </div>
      )}

      <div ref={scrollRef} className={`hidden md:block ${fill ? 'md:min-h-0 md:flex-1 md:overflow-auto' : 'overflow-x-auto'} ${centred ? 'md:flex md:flex-col' : ''}`} data-selecting={!!selection && selection.count > 0}>
        <table className={`w-full text-sm ${centred ? 'flex-1' : ''}`}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className={`text-left text-xs ${centred ? 'h-px' : ''}`}>
              {selectable && (
                <th scope="col" className={`w-12 px-2 py-1 ${HEAD}`} style={HEAD_STYLE}>
                  {hasRows ? <Checkbox checked={allOnPage} indeterminate={someOnPage} label="Select all on this page" onClick={togglePage} /> : <span className="block h-9 w-9" />}
                </th>
              )}
              {detail && (
                <th scope="col" className={`w-10 px-1 ${HEAD}`} style={HEAD_STYLE}>
                  <span className="sr-only">Details</span>
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  aria-sort={c.sortable ? (sort?.id === c.id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                  className={`px-4 py-2.5 font-medium ${HEAD} ${c.align === 'right' ? 'text-right' : ''} ${c.hideBelow ? HIDE_BELOW[c.hideBelow] : ''}`}
                  style={{ ...HEAD_STYLE, color: 'var(--color-ink-600)', width: c.width }}
                >
                  {c.sortable && onSortChange ? <SortButton column={c} sort={sort} onSortChange={onSortChange} /> : c.header}
                </th>
              ))}
              {actions && (
                <th scope="col" className={`w-14 px-2 py-2.5 ${HEAD}`} style={HEAD_STYLE}>
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody key={bodyKey} className={bodyFade} style={{ opacity: loading && status === 'rows' ? 0.55 : 1, transition: 'opacity 120ms' }}>
            {status === 'loading' &&
              [...Array(skeletonRows)].map((_, i) => (
                <tr key={i} className="border-b" style={border}>
                  <td className="px-4 py-3" colSpan={colCount}>
                    <div className="h-4 w-2/3 animate-pulse rounded" style={{ backgroundColor: 'var(--color-border)' }} />
                  </td>
                </tr>
              ))}
            {status === 'error' && (
              <tr>
                <td colSpan={colCount}>{errorBlock}</td>
              </tr>
            )}
            {status === 'empty' && (
              <tr>
                <td colSpan={colCount} className="px-4 py-12 text-center">
                  {empty}
                </td>
              </tr>
            )}
            {status === 'rows' &&
              rows!.map((row, index) => {
                const key = rowKey(row);
                const selected = !!selection?.has(key);
                const open = expanded === key;
                return (
                  <Fragment key={key}>
                    <tr
                      onClick={clickable ? () => activate(row) : undefined}
                      onKeyDown={clickable ? (e) => onRowKeyDown(e, row) : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      className={`border-b transition-colors last:border-0 hover:bg-[var(--color-bg)] focus-visible:bg-[var(--color-bg)] ${clickable ? 'cursor-pointer' : ''}`}
                      style={{ ...border, backgroundColor: selected ? 'var(--color-accent-soft)' : undefined }}
                    >
                      {selectable && (
                        <td className="w-12 px-2 py-1" onClick={(e) => e.stopPropagation()}>
                          <Checkbox quiet checked={selected} label={`Select ${rowLabel ? rowLabel(row) : 'row'}`} onClick={(e) => onCheck(e, index, row)} />
                        </td>
                      )}
                      {detail && (
                        <td className="w-10 px-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${open ? 'Hide' : 'Show'} details${rowLabel ? ` for ${rowLabel(row)}` : ''}`}
                            onClick={() => setExpanded(open ? null : key)}
                            className="flex icon-btn items-center justify-center rounded-md"
                            style={{ color: 'var(--color-ink-600)' }}
                          >
                            {open ? <ChevronDown size={15} strokeWidth={2} /> : <ChevronRight size={15} strokeWidth={2} />}
                          </button>
                        </td>
                      )}
                      {columns.map((c) => (
                        <td key={c.id} className={`px-4 py-3 ${c.align === 'right' ? 'text-right' : ''} ${c.hideBelow ? HIDE_BELOW[c.hideBelow] : ''} ${c.className ?? ''}`}>
                          {c.cell(row)}
                        </td>
                      ))}
                      {actions && (
                        <td className="w-14 px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end">
                            <ActionMenu actions={actionList(actions(row))} label={`Actions for ${rowLabel ? rowLabel(row) : 'row'}`} heading={rowLabel?.(row)} />
                          </div>
                        </td>
                      )}
                    </tr>
                    {open && detail && (
                      <tr className="border-b last:border-0" style={{ ...border, backgroundColor: 'var(--color-bg)' }}>
                        <td colSpan={colCount} className="px-4 py-3">
                          {detail(row)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      <div className="md:hidden">
        {(sortOptions.length > 0 || (selectable && hasRows)) && (
          <div className="flex items-center gap-1 border-b px-2" style={border}>
            {selectable && hasRows && (
              <>
                <Checkbox checked={allOnPage} indeterminate={someOnPage} label="Select all on this page" onClick={togglePage} />
                <span className="text-xs" style={{ color: 'var(--color-ink-600)' }}>
                  Select all
                </span>
              </>
            )}
            {sortOptions.length > 0 && onSortChange && (
              // Phones have no column headers to tap, so sorting lives in a menu.
              <label className="ml-auto flex items-center gap-1.5 py-1.5 pr-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>
                Sort
                <Select
                  inline
                  size="sm"
                  aria-label="Sort by"
                  placeholder="Default order"
                  value={sort ? `${sort.id}:${sort.dir}` : ''}
                  onChange={(v) => {
                    const [id, dir] = v.split(':');
                    onSortChange({ id, dir: dir === 'desc' ? 'desc' : 'asc' });
                  }}
                  options={[...(sort && !sortOptions.some((o) => o.value === `${sort.id}:${sort.dir}`) ? [{ value: `${sort.id}:${sort.dir}`, label: 'Default order' }] : []), ...sortOptions]}
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-ink-900)' }}
                />
              </label>
            )}
          </div>
        )}
        <div key={bodyKey} className={`divide-y divide-[var(--color-border)] ${bodyFade}`} style={{ opacity: loading && status === 'rows' ? 0.55 : 1, transition: 'opacity 120ms' }}>
          {status === 'loading' &&
            [...Array(3)].map((_, i) => (
              <div key={i} className="p-4">
                <div className="h-4 w-2/3 animate-pulse rounded" style={{ backgroundColor: 'var(--color-border)' }} />
              </div>
            ))}
          {status === 'error' && errorBlock}
          {status === 'empty' && <div className="px-4 py-12 text-center">{empty}</div>}
          {status === 'rows' &&
            rows!.map((row, index) => {
              const key = rowKey(row);
              const selected = !!selection?.has(key);
              const open = expanded === key;
              const cardMenu = actions ? actionList(actions(row)) : [];
              const body = renderCard(row);
              return (
                <div key={key} className="px-2 py-3" style={{ backgroundColor: selected ? 'var(--color-accent-soft)' : undefined }}>
                  <div className="flex items-start gap-1">
                    {selectable && <Checkbox checked={selected} label={`Select ${rowLabel ? rowLabel(row) : 'row'}`} onClick={(e) => onCheck(e, index, row)} />}
                    {clickable ? (
                      <button type="button" onClick={() => activate(row)} aria-expanded={detail && !onRowClick ? open : undefined} className={`min-w-0 flex-1 rounded-md py-1 text-left ${selectable ? '' : 'pl-2'} pr-2`}>
                        {body}
                      </button>
                    ) : (
                      <div className={`min-w-0 flex-1 py-1 ${selectable ? '' : 'pl-2'} pr-2`}>{body}</div>
                    )}
                    {cardMenu.length > 0 && <ActionMenu actions={cardMenu} label={`Actions for ${rowLabel ? rowLabel(row) : 'row'}`} heading={rowLabel?.(row)} />}
                  </div>
                  {open && detail && (
                    <div className="mt-2 rounded-md px-3 py-2" style={{ backgroundColor: 'var(--color-bg)' }}>
                      {detail(row)}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>

      {pagination && status !== 'loading' && (
        <div className={`shrink-0 ${fill ? 'md:order-2' : ''}`}>
          <TablePagination {...pagination} summary={summary} />
        </div>
      )}
    </div>
  );
}
