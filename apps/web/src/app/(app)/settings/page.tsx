'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { settingsApi, type BusinessSettings } from '../../../lib/settings-api';
import { ApiError } from '../../../lib/api';
import { toast } from '../../../components/ui/Toast';
import { NumericInput, PhoneInput, toNumber } from '../../../components/ui/inputs';
import { PrinterSetup } from '../../../components/settings/PrinterSetup';

const TABS = [
  { id: 'business', label: 'Business', hint: 'Name and contacts' },
  { id: 'documents', label: 'Documents', hint: 'Numbering, payment, footer' },
  { id: 'stock', label: 'Sales and stock', hint: 'Pricing and reordering' },
  { id: 'printer', label: 'Printer', hint: 'This device only' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const line = { borderColor: 'var(--color-border)' };
const muted = { color: 'var(--color-ink-600)' };

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border" style={{ ...line, backgroundColor: 'var(--color-surface)' }}>
      <h2 className="border-b px-5 py-3.5 text-sm font-medium" style={line}>{title}</h2>
      <div className="divide-y divide-[var(--color-border)]">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] sm:items-center sm:gap-6">
      <span>
        <span className="block text-sm" style={{ color: 'var(--color-ink-900)' }}>{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed" style={muted}>{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export default function SettingsPage() {
  const { hasPermission } = useAuth();
  const [tab, setTab] = useState<TabId>('business');
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [form, setForm] = useState<Partial<BusinessSettings>>({});
  const [saving, setSaving] = useState(false);
  // Held as text while editing so the fields can be emptied and retyped.
  const [rounding, setRounding] = useState('');
  const [lowStock, setLowStock] = useState('');
  const [validityDays, setValidityDays] = useState('');
  const [leadDays, setLeadDays] = useState('');
  const [coverDays, setCoverDays] = useState('');
  const [serviceLevel, setServiceLevel] = useState('');

  useEffect(() => {
    settingsApi.get().then((s) => {
      setSettings(s);
      setForm(s);
      setRounding(String(s.roundingIncrement));
      setLowStock(String(s.lowStockThreshold));
      setValidityDays(String(s.quoteValidityDays));
      setLeadDays(String(s.leadTimeDays));
      setCoverDays(String(s.coverDays));
      setServiceLevel(String(s.serviceLevel));
    });
  }, []);

  if (!hasPermission('SETTINGS')) {
    return (
      <div className="mx-auto w-full max-w-[1400px] p-4 sm:p-6">
        <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
          You don't have access to this page.
        </p>
      </div>
    );
  }

  const saved = settings;
  const textFields = ['businessName', 'address', 'phone', 'email', 'quotePrefix', 'invoicePrefix', 'receiptPrefix', 'deliveryNotePrefix', 'documentFooter', 'paymentDetails'] as const;
  const numberFields: ReadonlyArray<readonly [string, number, (v: string) => void]> = saved
    ? ([[rounding, saved.roundingIncrement, setRounding], [lowStock, saved.lowStockThreshold, setLowStock], [validityDays, saved.quoteValidityDays, setValidityDays], [leadDays, saved.leadTimeDays, setLeadDays], [coverDays, saved.coverDays, setCoverDays], [serviceLevel, saved.serviceLevel, setServiceLevel]] as const)
    : [];
  const dirty = !!saved && (textFields.some((k) => (form[k] ?? '') !== (saved[k] ?? '')) || numberFields.some(([text, value]) => text !== String(value)));

  function discard() {
    if (saved) setForm(saved);
    numberFields.forEach(([, value, set]) => set(String(value)));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const roundingIncrement = toNumber(rounding);
    const lowStockThreshold = toNumber(lowStock);
    const quoteValidityDays = toNumber(validityDays);
    if (roundingIncrement === null || roundingIncrement < 1) {
      toast.error('Rounding increment must be at least KSh 1');
      return;
    }
    if (lowStockThreshold === null) {
      toast.error('Enter a low-stock threshold');
      return;
    }
    if (quoteValidityDays === null || quoteValidityDays < 1 || quoteValidityDays > 365) {
      toast.error('Quote validity must be between 1 and 365 days');
      return;
    }
    const leadTimeDays = toNumber(leadDays);
    const coverDaysValue = toNumber(coverDays);
    const serviceLevelValue = toNumber(serviceLevel);
    if (leadTimeDays === null || leadTimeDays < 0 || leadTimeDays > 60) {
      toast.error('Restock time must be between 0 and 60 days');
      return;
    }
    if (coverDaysValue === null || coverDaysValue < 1 || coverDaysValue > 180) {
      toast.error('Days of stock to order must be between 1 and 180');
      return;
    }
    if (serviceLevelValue === null || serviceLevelValue < 80 || serviceLevelValue > 99) {
      toast.error('Service level must be between 80 and 99 percent');
      return;
    }
    setSaving(true);
    try {
      const updated = await settingsApi.update({
        businessName: form.businessName,
        address: form.address ?? undefined,
        phone: form.phone ?? undefined,
        email: form.email ?? undefined,
        quotePrefix: form.quotePrefix,
        invoicePrefix: form.invoicePrefix,
        receiptPrefix: form.receiptPrefix,
        deliveryNotePrefix: form.deliveryNotePrefix,
        roundingIncrement,
        lowStockThreshold,
        quoteValidityDays,
        leadTimeDays,
        coverDays: coverDaysValue,
        serviceLevel: serviceLevelValue,
        documentFooter: form.documentFooter ?? undefined,
        paymentDetails: form.paymentDetails ?? undefined,
      });
      setSettings(updated);
      setForm(updated);
      setRounding(String(updated.roundingIncrement));
      setLowStock(String(updated.lowStockThreshold));
      setValidityDays(String(updated.quoteValidityDays));
      setLeadDays(String(updated.leadTimeDays));
      setCoverDays(String(updated.coverDays));
      setServiceLevel(String(updated.serviceLevel));
      toast.success('Settings saved');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't save settings");
    } finally {
      setSaving(false);
    }
  }

  if (!settings) {
    return (
      <div className="mx-auto w-full max-w-[1400px] p-4 sm:p-6">
        <div className="h-64 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--color-border)' }} />
      </div>
    );
  }

  const year = new Date().getFullYear();

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 p-4 sm:p-6">
      <h1 className="page-title" style={{ color: 'var(--color-ink-900)' }}>Settings</h1>

      <div className="grid items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:sticky lg:top-20 lg:flex-col">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined} className="shrink-0 rounded-lg px-3 py-2 text-left" style={{ backgroundColor: tab === t.id ? 'var(--color-accent-soft)' : 'transparent' }}>
              <span className="block text-sm font-medium" style={{ color: tab === t.id ? 'var(--color-accent)' : 'var(--color-ink-900)' }}>{t.label}</span>
              <span className="hidden text-xs lg:block" style={muted}>{t.hint}</span>
            </button>
          ))}
        </nav>

        <div className={`grid min-w-0 items-start gap-5 ${tab === 'business' || tab === 'documents' ? 'xl:grid-cols-[minmax(0,1fr)_320px]' : 'max-w-3xl'}`}>
          <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-5">
            {tab === 'business' && (
              <Panel title="Business">
              <Row label="Business name">
                <input value={form.businessName ?? ''} onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))} className="field" />
              </Row>
              <Row label="Address">
                <input value={form.address ?? ''} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="field" />
              </Row>
              <Row label="Phone">
                <PhoneInput value={form.phone ?? ''} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} className="field" />
              </Row>
              <Row label="Email">
                <input value={form.email ?? ''} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="field" />
              </Row>
              </Panel>
            )}

            {tab === 'documents' && (
              <>
              <Panel title="Numbering">
              <Row label="Quote prefix" hint={`Next: ${settings.quotePrefix}-${year}-${String(settings.nextQuoteSeq).padStart(6, '0')}`}>
                <input value={form.quotePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, quotePrefix: e.target.value }))} className="field" />
              </Row>
              <Row label="Invoice prefix" hint={`Next: ${settings.invoicePrefix}-${year}-${String(settings.nextInvoiceSeq).padStart(6, '0')}`}>
                <input value={form.invoicePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, invoicePrefix: e.target.value }))} className="field" />
              </Row>
              <Row label="Receipt prefix" hint={`Next: ${settings.receiptPrefix}-${year}-${String(settings.nextReceiptSeq).padStart(6, '0')}`}>
                <input value={form.receiptPrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, receiptPrefix: e.target.value }))} className="field" />
              </Row>
              <Row label="Delivery note prefix" hint={"Uses the same number as its order."}>
                <input value={form.deliveryNotePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, deliveryNotePrefix: e.target.value }))} className="field" />
              </Row>
              </Panel>
              <Panel title="Printed text">
              <Row label="Payment details" hint={"Shown on quotes and invoices."}>
                <textarea rows={3} value={form.paymentDetails ?? ''} onChange={(e) => setForm((f) => ({ ...f, paymentDetails: e.target.value }))} className="field" />
              </Row>
              <Row label="Footer" hint={"Printed at the bottom of documents."}>
                <textarea rows={2} value={form.documentFooter ?? ''} onChange={(e) => setForm((f) => ({ ...f, documentFooter: e.target.value }))} className="field" />
              </Row>
              </Panel>
              </>
            )}

            {tab === 'stock' && (
              <>
              <Panel title="Sales">
              <Row label="Price rounding (KSh)" hint="Round POS prices up to a multiple of this.">
                <NumericInput min={1} value={rounding} onChange={setRounding} className="field data-num" />
              </Row>
              <Row label="Quote validity (days)" hint="How long new quotes hold their prices.">
                <NumericInput min={1} value={validityDays} onChange={setValidityDays} className="field data-num" />
              </Row>
              </Panel>
              <Panel title="Stock and reordering">
              <Row label="Low-stock threshold" hint="Flag items at or below this quantity.">
                <NumericInput value={lowStock} onChange={setLowStock} className="field data-num" />
              </Row>
              <Row label="Restock time (days)" hint="From ordering to arrival. Override single items on the Reorder tab.">
                <NumericInput value={leadDays} onChange={setLeadDays} className="field data-num" />
              </Row>
              <Row label="Order covers (days)" hint="How many days of sales an order should last.">
                <NumericInput min={1} value={coverDays} onChange={setCoverDays} className="field data-num" />
              </Row>
              <Row label="Service level (%)" hint="Higher keeps a bigger safety buffer (80–99).">
                <NumericInput min={80} value={serviceLevel} onChange={setServiceLevel} className="field data-num" />
              </Row>
              </Panel>
              </>
            )}

        {dirty && (
          <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-xl border px-4 py-3 max-md:bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))]" style={{ backgroundColor: 'var(--color-surface-raised)', borderColor: 'var(--color-border)' }}>
            <p className="mr-auto text-sm" style={{ color: 'var(--color-ink-600)' }}>Unsaved changes</p>
            <button type="button" onClick={discard} disabled={saving} className="rounded-md px-3 py-2 text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>Discard</button>
            <button type="submit" disabled={saving} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        )}
          </form>

          {tab === 'printer' && <PrinterSetup />}

          {(tab === 'business' || tab === 'documents') && (
            <aside aria-label="Document preview" className="xl:sticky xl:top-20">
              <p className="mb-2 text-xs" style={muted}>How your documents will read</p>
              <div className="printable-doc break-words rounded-xl p-5 text-xs leading-relaxed">
                <p className="text-base font-semibold">{form.businessName || 'Business name'}</p>
                <p>{form.address}</p>
                <p>{[form.phone, form.email].filter(Boolean).join(' · ')}</p>
                <p className="mt-4 border-y py-2 font-medium">Invoice {form.invoicePrefix}-{year}-{String(settings.nextInvoiceSeq).padStart(6, '0')}</p>
                {form.paymentDetails && <p className="mt-4 whitespace-pre-line">{form.paymentDetails}</p>}
                {form.documentFooter && <p className="mt-4 whitespace-pre-line text-center">{form.documentFooter}</p>}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
