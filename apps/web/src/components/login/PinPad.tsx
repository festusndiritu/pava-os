'use client';

import { useEffect, useState } from 'react';
import { Delete } from 'lucide-react';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

// A compact keypad: flat 56px-high keys, thumb sized without taking over the screen.
const GRID = 'grid w-full max-w-[17rem] grid-cols-3 gap-2.5';
const KEY = 'flex h-14 items-center justify-center rounded-2xl text-xl font-semibold shadow-sm transition active:scale-95 active:brightness-125 disabled:opacity-50';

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
    backgroundColor: 'var(--color-surface)',
    boxShadow: 'var(--shadow-card)',
    color: 'var(--color-ink-900)',
  };

  return (
    <div className="flex w-full flex-col items-center gap-4">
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

      <div className={`flex gap-4 ${shake ? 'animate-shake' : ''}`}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className="h-3 w-3 rounded-full border transition-colors"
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
          className={`${KEY} shadow-none`}
          style={{
            color: 'var(--color-ink-600)',
          }}
        >
          <Delete size={20} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}