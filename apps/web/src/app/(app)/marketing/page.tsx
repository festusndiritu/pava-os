'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, RotateCcw, Search, Share2 } from 'lucide-react';
import { productsApi, type Product } from '../../../lib/products-api';
import { thicknessLabel } from '../../../lib/shape-config';
import { settingsApi, type BusinessSettings } from '../../../lib/settings-api';
import { shareImageBlob, shareNotice } from '../../../lib/pdf';
import { drawPoster, posterCategoriesFromProducts, posterToBlob } from '../../../lib/poster';
import { fmtNumber } from '../../../lib/format';
import { Checkbox } from '../../../components/ui/Checkbox';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { toast } from '../../../components/ui/Toast';
import { NumericInput, toNumber } from '../../../components/ui/inputs';

// Mirrors the row-density tiers in lib/poster.ts (16 / 22 / 30 items) so the picker can tell the
// person when they're about to leave the roomiest tier — purely an informational echo, the poster
// itself is still the source of truth.
function posterDensityHint(count: number): { label: string; tone: 'ok' | 'warn' } | null {
  if (count === 0) return null;
  if (count <= 16) return { label: 'Comfortable spacing', tone: 'ok' };
  if (count <= 22) return { label: 'Snug — still readable', tone: 'ok' };
  if (count <= 30) return { label: 'Dense — smaller text', tone: 'warn' };
  return { label: 'Very dense — consider splitting into two posters', tone: 'warn' };
}

export default function MarketingPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Prices typed for THIS poster / pricelist only (productId -> what's in the box).
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [pickerSearch, setPickerSearch] = useState('');
  const [settings, setSettings] = useState<BusinessSettings | null>(null);

  const [headline, setHeadline] = useState("This week's prices");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [posterBusy, setPosterBusy] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  // Phones show one half at a time; from `lg` up both are side by side.
  const [view, setView] = useState<'products' | 'preview'>('products');

  useEffect(() => {
    productsApi
      .list()
      .then((p) => setProducts(p.filter((x) => x.active)))
      .finally(() => setLoadingProducts(false));
    settingsApi.get().then(setSettings).catch(() => {});
  }, []);

  const q = pickerSearch.trim().toLowerCase();
  const grouped = useMemo(() => {
    const byCategory = new Map<string, Product[]>();
    for (const p of products) {
      if (q && !(p.displayName ?? p.name).toLowerCase().includes(q)) continue;
      const key = p.category?.name ?? 'Uncategorised';
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key)!.push(p);
    }
    return Array.from(byCategory.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [products, q]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleCategory(items: Product[]) {
    const allOn = items.every((p) => selected.has(p.id));
    setSelected((prev) => {
      const next = new Set(prev);
      items.forEach((p) => (allOn ? next.delete(p.id) : next.add(p.id)));
      return next;
    });
  }

  const categoryNames = useMemo(
    () => Array.from(new Set(products.map((p) => p.category?.name ?? 'Uncategorised'))).sort((a, b) => a.localeCompare(b)),
    [products],
  );
  // A search looks everywhere, whichever category is picked.
  const shown = q || !category ? grouped : grouped.filter(([name]) => name === category);

  const priceOf = useCallback(
    (p: Product) => {
      const n = toNumber(overrides[p.id] ?? '');
      return n !== null && n > 0 ? n : p.basePrice;
    },
    [overrides],
  );
  const isCustom = (p: Product) => priceOf(p) !== p.basePrice;

  // On leaving the box: an empty, zero or unchanged entry goes back to the list price instead of
  // lingering as a blank field.
  function settlePrice(p: Product) {
    const n = toNumber(overrides[p.id] ?? '');
    if (n === null || n <= 0 || n === p.basePrice) {
      setOverrides((prev) => {
        const { [p.id]: _drop, ...rest } = prev;
        return rest;
      });
    }
  }

  const selectedProducts = products.filter((p) => selected.has(p.id));
  const customCount = selectedProducts.filter(isCustom).length;
  const densityHint = posterDensityHint(selectedProducts.length);

  const groupedSelected = useMemo(() => {
    const byCategory = new Map<string, Product[]>();
    for (const p of selectedProducts) {
      const key = p.category?.name ?? 'Other';
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key)!.push(p);
    }
    return Array.from(byCategory.entries());
  }, [selectedProducts]);

  // Redraws whenever the selection, headline or business details change — the canvas is the source
  // of truth for what gets shared, not a preview of something built separately.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawPoster(canvas, {
      businessName: settings?.businessName || 'Pava Steel Hardware',
      headline: headline.trim() || "This week's prices",
      phone: settings?.phone ?? null,
      categories: posterCategoriesFromProducts(groupedSelected, priceOf),
    });
  }, [groupedSelected, headline, settings, priceOf]);

  async function handlePosterShare() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setPosterBusy(true);
    try {
      const blob = await posterToBlob(canvas);
      if (!blob) throw new Error('canvas produced no blob');
      const filename = `${(headline || 'poster').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'poster'}.png`;
      const result = await shareImageBlob(blob, filename, headline || 'Price poster');
      if (result !== 'cancelled') toast.success(shareNotice(result, 'poster'));
    } catch {
      toast.error("Couldn't generate poster");
    } finally {
      setPosterBusy(false);
    }
  }

  async function handleDownload() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await posterToBlob(canvas);
    if (!blob) {
      toast.error("Couldn't generate poster");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(headline || 'poster').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'poster'}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handlePricelistPdf() {
    setPosterBusy(true);
    try {
      // Loaded on demand — the PDF renderer is heavy and most visits never export one.
      const { sharePricelistAsPdf } = await import('../../../lib/pdf/document-pdf');
      const result = await sharePricelistAsPdf({
        title: headline.trim() || "This week's prices",
        address: settings?.address ?? null,
        phone: settings?.phone ?? null,
        email: settings?.email ?? null,
        categories: posterCategoriesFromProducts(groupedSelected, priceOf),
      });
      if (result !== 'cancelled') toast.success(shareNotice(result, headline.trim() || 'pricelist'));
    } catch {
      toast.error("Couldn't generate PDF");
    } finally {
      setPosterBusy(false);
    }
  }

  const count = selectedProducts.length;
  const none = count === 0;
  const panel = 'flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] lg:flex lg:h-[calc(100dvh-11rem)] lg:min-h-[32rem]';
  const field = 'w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] py-2 text-sm text-[var(--color-ink-900)] outline-none focus:border-[var(--color-accent)]';
  const secondary = 'flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-[var(--color-border)] text-sm font-medium text-[var(--color-ink-900)] disabled:opacity-40';

  return (
    <div className="mx-auto w-full max-w-[1400px] p-4 sm:p-6">
      <h1 className="page-title mb-4 text-[var(--color-ink-900)]">Marketing</h1>

      <div className="mb-3 lg:hidden">
        <SegmentedControl
          label="Marketing view"
          value={view}
          onChange={setView}
          options={[
            { value: 'products', label: 'Products' },
            { value: 'preview', label: none ? 'Poster' : `Poster (${count})` },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]">
        <section aria-label="Products" className={`${panel} ${view === 'products' ? 'flex' : 'hidden'}`}>
          <div className="flex flex-col gap-2 border-b border-[var(--color-border)] p-3">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-ink-600)]" />
              <input value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="Find a product…" aria-label="Find a product" className={`${field} pl-8 pr-3`} />
            </div>
            {!q && categoryNames.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Category">
                {[null, ...categoryNames].map((name) => (
                  <button
                    key={name ?? 'all'}
                    type="button"
                    aria-pressed={category === name}
                    onClick={() => setCategory(name)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${category === name ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'border-[var(--color-border)] text-[var(--color-ink-600)]'}`}
                  >
                    {name ?? 'All'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 lg:overflow-y-auto">
            {loadingProducts ? (
              <p className="p-6 text-center text-sm text-[var(--color-ink-600)]">Loading products…</p>
            ) : shown.length === 0 ? (
              <p className="p-6 text-center text-sm text-[var(--color-ink-600)]">
                {products.length === 0 ? 'No active products yet. Add some in the catalogue first.' : `No products match “${pickerSearch}”.`}
              </p>
            ) : null}
            {shown.map(([name, items]) => (
              <div key={name}>
                <div className="flex items-center justify-between border-y border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-1.5 lg:sticky lg:top-0 lg:z-10">
                  <h2 className="text-xs font-semibold text-[var(--color-ink-900)]">{name}</h2>
                  <button type="button" onClick={() => toggleCategory(items)} className="text-xs font-medium text-[var(--color-accent)]">
                    {items.every((p) => selected.has(p.id)) ? 'Deselect all' : `Select all (${items.length})`}
                  </button>
                </div>
                {items.map((p) => {
                  const gauge = thicknessLabel(p.shape, p.thicknessMm);
                  const on = selected.has(p.id);
                  return (
                    <label key={p.id} className={`flex min-h-11 cursor-pointer items-center gap-3 px-4 py-1 text-sm ${on ? 'bg-[var(--color-accent-soft)]' : 'hover:bg-[var(--color-bg)]'}`}>
                      <Checkbox checked={on} onChange={() => toggle(p.id)} ariaLabel={p.displayName ?? p.name} />
                      <span className="min-w-0 flex-1 text-[var(--color-ink-900)]">
                        {p.displayName ?? p.name}
                        {gauge ? <span className="text-[var(--color-ink-600)]"> · {gauge}</span> : null}
                      </span>
                      {on ? (
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="text-xs text-[var(--color-ink-600)]">KSh</span>
                          <NumericInput
                            aria-label={`Price for ${p.displayName ?? p.name}`}
                            value={overrides[p.id] ?? String(p.basePrice)}
                            onChange={(v) => setOverrides((prev) => ({ ...prev, [p.id]: v }))}
                            onBlur={() => settlePrice(p)}
                            title="Price on this poster only. Catalogue price is unchanged."
                            className={`data-num w-24 rounded border bg-[var(--color-surface)] px-2 py-1 text-right text-sm text-[var(--color-ink-900)] outline-none focus:border-[var(--color-accent)] ${isCustom(p) ? 'border-[var(--color-accent)]' : 'border-[var(--color-border)]'}`}
                          />
                        </span>
                      ) : (
                        <span className="data-num shrink-0 text-[var(--color-ink-600)]">KSh {fmtNumber(p.basePrice)}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            ))}
          </div>

          {!none && (
            <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-2.5 text-xs font-medium text-[var(--color-ink-600)]">
              <span>{count} selected</span>
              <span className="flex gap-4">
                {customCount > 0 && (
                  <button type="button" onClick={() => setOverrides({})} className="flex items-center gap-1">
                    <RotateCcw size={12} />
                    Reset prices
                  </button>
                )}
                <button type="button" onClick={() => setSelected(new Set())}>Clear selection</button>
              </span>
            </div>
          )}
        </section>

        <section aria-label="Poster" className={`${panel} gap-3 p-3 ${view === 'preview' ? 'flex' : 'hidden'}`}>
          <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="This week's prices" aria-label="Poster title" className={`${field} px-3 font-medium`} />

          <div className="flex min-h-0 flex-1 items-center justify-center rounded-lg bg-[var(--color-bg)] p-3">
            {none && (
              <div className="flex flex-col items-center gap-2 py-16 text-[var(--color-ink-600)]">
                <ImageIcon size={28} strokeWidth={1.5} />
                <p className="text-sm">Select products to start.</p>
              </div>
            )}
            {/* Stays mounted so the drawing survives switching views. */}
            <canvas ref={canvasRef} className={`h-auto max-h-[60dvh] w-auto max-w-full lg:max-h-full ${none ? 'hidden' : 'block'}`} style={{ boxShadow: 'var(--shadow-card)' }} />
          </div>

          {densityHint?.tone === 'warn' && <p className="text-xs font-medium text-[var(--color-status-warn)]">{densityHint.label}</p>}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handlePosterShare} disabled={none || posterBusy} className="col-span-2 flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-[var(--color-accent)] text-sm font-medium text-on-accent disabled:opacity-40">
              <Share2 size={15} />
              {posterBusy ? 'Preparing…' : 'Share poster'}
            </button>
            <button type="button" onClick={handleDownload} disabled={none} className={secondary}>
              <Download size={14} />
              Download image
            </button>
            <button type="button" onClick={handlePricelistPdf} disabled={none || posterBusy} className={secondary}>
              <FileText size={14} />
              Pricelist PDF
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
