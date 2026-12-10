'use client';

import { type RefObject, useLayoutEffect } from 'react';

/**
 * Sets a textarea as tall as its text: grows as lines are added, shrinks as they are removed, no scrollbar. Does nothing to
 * a hidden textarea (it measures 0), so call it again once it is shown.
 */
export function fitTextareaHeight(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  // The text's height plus the border (offset minus client size), since the box is border-box.
  el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
}

/** Keeps a textarea fitted to `value`, measured before paint so there is no jump. */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, value: string): void {
  useLayoutEffect(() => fitTextareaHeight(ref.current), [ref, value]);
}
