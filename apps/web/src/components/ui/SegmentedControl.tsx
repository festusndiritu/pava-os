'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface Segment<V extends string> {
  value: V;
  label: string;
  badge?: ReactNode;
}

/** One-of-a-few view switch. The highlight slides to the chosen segment (instantly for people who ask for reduced motion). */
export function SegmentedControl<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: readonly Segment<NoInfer<V>>[]; onChange: (value: NoInfer<V>) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  // The first placement must not animate in from the edge.
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const active = track.querySelector<HTMLElement>('[aria-pressed="true"]');
      setThumb(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    measure();
    // Widths change with the window, a late font or a badge appearing.
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    track.querySelectorAll('button').forEach((b) => observer.observe(b));
    return () => observer.disconnect();
  }, [value, options.length]);

  useLayoutEffect(() => {
    if (!thumb || animate) return;
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [thumb, animate]);

  return (
    <div ref={trackRef} role="group" aria-label={label} className="relative flex w-full shrink-0 gap-1 rounded-lg border p-0.5 sm:w-auto" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
      {thumb && (
        <span
          aria-hidden
          className={`absolute inset-y-0.5 left-0 rounded-md ${animate ? 'transition-[transform,width] duration-200 ease-out motion-reduce:transition-none' : ''}`}
          style={{ width: thumb.width, transform: `translateX(${thumb.left}px)`, backgroundColor: 'var(--color-accent-soft)' }}
        />
      )}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`relative flex min-h-[2.125rem] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors pointer-coarse:min-h-11 sm:flex-none ${active ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-600)] hover:text-[var(--color-ink-900)]'}`}
          >
            {o.label}
            {o.badge}
          </button>
        );
      })}
    </div>
  );
}
