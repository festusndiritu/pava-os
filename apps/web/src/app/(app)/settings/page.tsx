'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { settingsApi, type BusinessSettings } from '../../../lib/settings-api';
import { ApiError } from '../../../lib/api';
import { toast } from '../../../components/ui/Toast';
import { NumericInput, PhoneInput, toNumber } from '../../../components/ui/inputs';
import { PrinterSetup } from '../../../components/settings/PrinterSetup';

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };
const labelClass = 'mb-1.5 block text-xs font-semibold uppercase';
const labelStyle = { color: 'var(--color-ink-600)', letterSpacing: '0.06em' };

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-6" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
      <h2 className="text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
        {title}
      </h2>
      {description && (
        <p className="mt-1 text-sm" style={{ color: 'var(--color-ink-600)' }}>
          {description}
        </p>
      )}
      <div className="mt-4 flex flex-col gap-3.5">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const { hasPermission } = useAuth();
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
        <div className="h-40 animate-pulse rounded-lg" style={{ backgroundColor: 'var(--color-border)' }} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="page-title" style={{ color: 'var(--color-ink-900)' }}>
          Settings
        </h1>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--color-ink-600)' }}>
          Business identity, document numbering, and commercial defaults.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <Section title="Business identity" description="Shown on documents">
          <div>
            <label htmlFor="settings-business-name" className={labelClass} style={labelStyle}>Business name</label>
            <input id="settings-business-name" value={form.businessName ?? ''} onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
          </div>
          <div>
            <label htmlFor="settings-address" className={labelClass} style={labelStyle}>Address</label>
            <input id="settings-address" value={form.address ?? ''} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-phone" className={labelClass} style={labelStyle}>Phone</label>
              <PhoneInput id="settings-phone" value={form.phone ?? ''} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
            </div>
            <div>
              <label htmlFor="settings-email" className={labelClass} style={labelStyle}>Email</label>
              <input id="settings-email" value={form.email ?? ''} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
            </div>
          </div>
        </Section>

        <Section title="Document numbering" description="Prefixes for new documents">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="settings-quote-prefix" className={labelClass} style={labelStyle}>Quote prefix</label>
              <input id="settings-quote-prefix" value={form.quotePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, quotePrefix: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Next: {settings.quotePrefix}-{new Date().getFullYear()}-{String(settings.nextQuoteSeq).padStart(6, '0')}</p>
            </div>
            <div>
              <label htmlFor="settings-invoice-prefix" className={labelClass} style={labelStyle}>Invoice prefix</label>
              <input id="settings-invoice-prefix" value={form.invoicePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, invoicePrefix: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Next: {settings.invoicePrefix}-{new Date().getFullYear()}-{String(settings.nextInvoiceSeq).padStart(6, '0')}</p>
            </div>
            <div>
              <label htmlFor="settings-receipt-prefix" className={labelClass} style={labelStyle}>Receipt prefix</label>
              <input id="settings-receipt-prefix" value={form.receiptPrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, receiptPrefix: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Next: {settings.receiptPrefix}-{new Date().getFullYear()}-{String(settings.nextReceiptSeq).padStart(6, '0')}</p>
            </div>
            <div>
              <label htmlFor="settings-delivery-note-prefix" className={labelClass} style={labelStyle}>Delivery note prefix</label>
              <input id="settings-delivery-note-prefix" value={form.deliveryNotePrefix ?? ''} onChange={(e) => setForm((f) => ({ ...f, deliveryNotePrefix: e.target.value }))} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>A delivery note reuses its order&apos;s number: {settings.invoicePrefix}-{new Date().getFullYear()}-000012 prints as {form.deliveryNotePrefix || settings.deliveryNotePrefix}-{new Date().getFullYear()}-000012</p>
            </div>
          </div>
        </Section>

        <Section title="Commercial defaults">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="settings-rounding-increment-ksh" className={labelClass} style={labelStyle}>Rounding increment (KSh)</label>
              <NumericInput id="settings-rounding-increment-ksh" min={1} required value={rounding} onChange={setRounding} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Round POS prices up to a multiple of this.</p>
            </div>
            <div>
              <label htmlFor="settings-low-stock-threshold" className={labelClass} style={labelStyle}>Low-stock threshold</label>
              <NumericInput id="settings-low-stock-threshold" required value={lowStock} onChange={setLowStock} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Low-stock threshold</p>
            </div>
            <div>
              <label htmlFor="settings-quote-validity-days" className={labelClass} style={labelStyle}>Quote validity (days)</label>
              <NumericInput id="settings-quote-validity-days" min={1} required value={validityDays} onChange={setValidityDays} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>New quotes hold their prices this long.</p>
            </div>
          </div>
        </Section>

        <Section title="Reorder planning">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="settings-lead-time-days" className={labelClass} style={labelStyle}>Restock takes (days)</label>
              <NumericInput id="settings-lead-time-days" required value={leadDays} onChange={setLeadDays} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Usual time from ordering to stock arriving. Set a longer time for single items (like cement) on the Reorder tab.</p>
            </div>
            <div>
              <label htmlFor="settings-cover-days" className={labelClass} style={labelStyle}>Order covers (days)</label>
              <NumericInput id="settings-cover-days" min={1} required value={coverDays} onChange={setCoverDays} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>How many days of sales an order should last. Keep it low if space is tight.</p>
            </div>
            <div>
              <label htmlFor="settings-service-level" className={labelClass} style={labelStyle}>Don&apos;t run out (%)</label>
              <NumericInput id="settings-service-level" min={80} required value={serviceLevel} onChange={setServiceLevel} className="w-full rounded-md border px-3 py-2 text-sm data-num outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
              <p className="mt-1 text-xs" style={{ color: 'var(--color-ink-600)' }}>Higher keeps a bigger safety buffer (80–99).</p>
            </div>
          </div>
        </Section>

        <Section title="Payment details" description="Shown on quotes and invoices">
          <textarea
            value={form.paymentDetails ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, paymentDetails: e.target.value }))}
            rows={3}
            placeholder={'e.g.\nM-Pesa Till: 123456\nBank: Equity, Acc. 0123456789'}
            className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
            style={inputStyle}
          />
        </Section>

        <Section title="Document footer" description="Printed on documents">
          <textarea value={form.documentFooter ?? ''} onChange={(e) => setForm((f) => ({ ...f, documentFooter: e.target.value }))} rows={2} className="w-full rounded-md border px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" style={inputStyle} />
        </Section>

        <div className="flex items-center gap-3">
          <button type="submit" disabled={saving} className="rounded-md px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-60" style={{ backgroundColor: 'var(--color-accent)' }}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>

      <PrinterSetup />
    </div>
  );
}