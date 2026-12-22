'use client';

import { useEffect, useRef } from 'react';
import { Check, Minus } from 'lucide-react';

/** A checkbox styled to match the rest of the app instead of the browser's native chrome. The look lives in `.pava-check` (globals.css). */
export function Checkbox({
  checked,
  onChange,
  ariaLabel,
  disabled,
  indeterminate,
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
  disabled?: boolean;
  /** Some, not all: shows a dash. Only while unchecked. */
  indeterminate?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const some = !!indeterminate && !checked;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <span className="relative inline-flex shrink-0">
      <input ref={ref} type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={ariaLabel} className="pava-checkbox-input" />
      <span aria-hidden data-on={checked || some} className="pava-check" style={{ opacity: disabled ? 0.5 : undefined }}>
        {checked ? <Check size={12} strokeWidth={3} /> : some ? <Minus size={12} strokeWidth={3} /> : null}
      </span>
    </span>
  );
}
