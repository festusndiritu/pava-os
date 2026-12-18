'use client';

import { useEffect, useState } from 'react';
import { Delete } from 'lucide-react';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

// The pad fills the width it is given (the login column is max-w-sm) instead of sitting in the middle as
// a small cluster, so keys are big enough to hit with a thumb. The cap keeps it tidy on desktop, and the
// short-screen rule shrinks it on small or landscape phones so the whole pad still fits without scrolling.
const GRID =
  'mx-auto grid w-full max-w-[19rem] grid-cols-3 gap-4 [@media(max-height:720px)]:max-w-[14rem] [@media(max-height:720px)]:gap-3';
const KEY =
  'aspect-square w-full rounded-full border text-2xl font-medium transition-all active:scale-95 disabled:opacity-50 [@media(max-height:720px)]:text-xl';

export function PinPad({
  onComplete,
  error,
  disabled,
  onErrorClear,
}: {
  onComplete: (pin: string) => void;
  error?: boolean;
  disabled?: boolean;
  onErrorClear?: () => void;
}) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (disabled) return;

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        append(e.key);
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [disabled, pin, error]);

  useEffect(() => {
    if (!error) return;

    setShake(true);

    const clearShake = setTimeout(() => {
      setShake(false);
    }, 400);

    const clearPin = setTimeout(() => {
      setPin('');
      setSubmitted(false);
    }, 450);

    return () => {
      clearTimeout(clearShake);
      clearTimeout(clearPin);
    };
  }, [error]);

  function commit(next: string) {
    setPin(next);

    if (next.length === 4 && !submitted) {
      setSubmitted(true);

      setTimeout(() => {
        onComplete(next);
      }, 120);
    }
  }

  function append(digit: string) {
    if (disabled || pin.length >= 4) return;

    if (error) {
      onErrorClear?.();
    }

    commit((pin + digit).slice(0, 4));
  }

  function backspace() {
    if (disabled) return;

    if (error) {
      onErrorClear?.();
    }

    setPin((current) => current.slice(0, -1));
    setSubmitted(false);
  }

  const keyStyle = {
    borderColor: 'var(--color-border)',
    backgroundColor: 'var(--color-surface)',
    color: 'var(--color-ink-900)',
  };

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div className={`flex gap-4 ${shake ? 'animate-shake' : ''}`}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="h-3.5 w-3.5 rounded-full border transition-colors"
            style={{
              borderColor: error
                ? 'var(--color-status-bad)'
                : 'var(--color-ink-600)',
              backgroundColor:
                i < pin.length
                  ? error
                    ? 'var(--color-status-bad)'
                    : 'var(--color-ink-900)'
                  : 'transparent',
            }}
          />
        ))}
      </div>

      <p
        className="h-5 text-xs font-medium"
        style={{
          color: error
            ? 'var(--color-status-bad)'
            : 'var(--color-ink-600)',
        }}
      >
        Enter your 4-digit PIN
      </p>

      <div className={GRID}>
        {KEYS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => append(digit)}
            className={KEY}
            style={keyStyle}
          >
            {digit}
          </button>
        ))}

        <span aria-hidden />

        <button
          type="button"
          disabled={disabled}
          onClick={() => append('0')}
          className={KEY}
          style={keyStyle}
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={backspace}
          aria-label="Backspace"
          className={`${KEY} flex items-center justify-center`}
          style={{
            ...keyStyle,
            color: 'var(--color-ink-600)',
          }}
        >
          <Delete size={24} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}