'use client';

import { useLayoutEffect, useRef } from 'react';

/** "1234567.5" → "1,234,567.5". A trailing "." or trailing zeros stay as typed. */
export function groupThousands(raw: string): string {
  const [whole = '', fraction] = raw.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/**
 * What was typed or pasted, as a plain number: separators and anything else
 * dropped. Several dots mean they were thousands separators ("1.000.000", as
 * Vietnamese writes it); one is the decimal point.
 */
export function ungroup(text: string): string {
  const cleaned = text.replace(/[^\d.]/g, '');
  const dots = cleaned.split('.').length - 1;
  if (dots > 1) return cleaned.replace(/\./g, '');
  return cleaned;
}

/** Digits and the decimal point: the characters a caret position is counted in. */
function significant(text: string): number {
  return text.replace(/[^\d.]/g, '').length;
}

/** The position in `formatted` just after its `count`-th significant character. */
function positionAfter(formatted: string, count: number): number {
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/[\d.]/.test(formatted[i]!)) seen += 1;
    if (seen === count) return i + 1;
  }
  return formatted.length;
}

type NumberInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  /** The number as a plain string, e.g. "1000000.5", or "" when empty. */
  value: string;
  onValueChange: (value: string) => void;
};

/**
 * A number field that shows thousand separators as it is typed in
 * ("1,000,000,000") while handing its owner the plain number ("1000000000").
 * The caret stays after the digit just typed, however the commas move.
 */
export function NumberInput({ value, onValueChange, ...props }: NumberInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  // Digits before the caret after the last edit, to put it back after them.
  const caret = useRef<number | null>(null);
  const shown = groupThousands(value);

  useLayoutEffect(() => {
    const input = ref.current;
    if (!input || caret.current === null || document.activeElement !== input) return;
    const at = positionAfter(shown, caret.current);
    input.setSelectionRange(at, at);
    caret.current = null;
  }, [shown]);

  return (
    <input
      {...props}
      ref={ref}
      type="text"
      inputMode="decimal"
      value={shown}
      onChange={(event) => {
        const typed = event.target.value;
        caret.current = significant(typed.slice(0, event.target.selectionStart ?? typed.length));
        onValueChange(ungroup(typed));
      }}
    />
  );
}
