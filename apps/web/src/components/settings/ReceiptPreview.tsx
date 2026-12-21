import { useState } from 'react';
import { ThermalDocument } from '../documents/ThermalDocument';
import type { DocumentViewModel } from '../../lib/document-view-model';

const ITEMS = [
  { id: '1', description: 'Cement 50kg', qty: 4, unitPrice: 780, lineTotal: 3120 },
  { id: '2', description: 'Steel bar Y12', qty: 6, unitPrice: 950, lineTotal: 5700 },
  { id: '3', description: 'Binding wire 1kg', qty: 2, unitPrice: 190, lineTotal: 380 },
];

/** The real thermal layout with made-up items, so what is previewed is what prints. */
export function ReceiptPreview({ letterhead, numbers }: { letterhead: Record<string, unknown>; numbers: { RECEIPT: string; INVOICE: string } }) {
  const [type, setType] = useState<'RECEIPT' | 'INVOICE'>('RECEIPT');
  const vm = {
    type,
    title: type === 'RECEIPT' ? 'Receipt' : 'Invoice',
    number: numbers[type],
    createdAt: new Date().toISOString(),
    customerName: 'Walk-in customer',
    letterhead,
    items: ITEMS,
    subtotalLine: null,
    showTransportLine: false,
    discount: 0,
    total: 9200,
    paymentLabel: 'M-Pesa',
  } as unknown as DocumentViewModel;

  return (
    <div>
      <div className="mb-2 flex gap-1">
        {(['RECEIPT', 'INVOICE'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setType(t)} aria-pressed={type === t} className="rounded-md px-2.5 py-1 text-xs font-medium" style={{ backgroundColor: type === t ? 'var(--color-accent-soft)' : 'transparent', color: type === t ? 'var(--color-accent)' : 'var(--color-ink-600)' }}>
            {t === 'RECEIPT' ? 'Receipt' : 'Invoice'}
          </button>
        ))}
      </div>
      {/* A torn paper edge along the bottom. */}
      <div className="mx-auto max-w-[320px] bg-white pb-3" style={{ mask: 'conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 12px 100%' }}>
        <ThermalDocument vm={vm} variant="preview" blurItems />
      </div>
    </div>
  );
}
