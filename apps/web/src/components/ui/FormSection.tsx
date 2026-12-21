/** A titled card. */
export function FormSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
      <header className="border-b px-5 py-3.5" style={{ borderColor: 'var(--color-border)' }}>
        <h2 className="text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>{title}</h2>
        {description && <p className="mt-0.5 text-xs" style={{ color: 'var(--color-ink-600)' }}>{description}</p>}
      </header>
      <div className="flex min-w-0 flex-col gap-4 p-5">{children}</div>
    </section>
  );
}
