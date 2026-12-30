import { ChevronRight } from 'lucide-react';

/** Fields most entries don't need. Closed by default; pass `open` when the record already has something in them. */
export function MoreDetails({ open, children }: { open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--color-accent)' }}>
        <ChevronRight size={15} strokeWidth={2} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        More details
      </summary>
      <div className="flex flex-col gap-3.5 pt-2">{children}</div>
    </details>
  );
}
