'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { COLOUR_PALETTE_ROWS } from '@/lib/colour-palette';

const HEX = /^#[0-9a-f]{6}$/i;
/** Space between a swatch and its palette, and the least a palette keeps from the screen's edge. */
const GAP_PX = 6;
const EDGE_PX = 8;

/**
 * A colour chosen from swatches: the button shows the colour, and opens a palette of greys and hues. A custom colour is one "+"
 * away, the browser's own picker, for a colour the palette does not have.
 */
export function ColourSwatch({ value, label, onChange }: { value: string; label: string; onChange: (hex: string) => void }) {
  const t = useTranslations('ColourPicker');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  const customRef = useRef<HTMLInputElement>(null);
  const current = value.toLowerCase();

  // The palette is fixed to the screen beside its swatch: the dialog that holds it scrolls, and would clip a palette that hangs off it.
  // Below the swatch when it fits there, else above; kept within the screen's sides.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current;
      const palette = paletteRef.current;
      if (!button || !palette) return;
      const anchor = button.getBoundingClientRect();
      const height = palette.offsetHeight;
      const width = palette.offsetWidth;
      const below = window.innerHeight - anchor.bottom;
      const top = below >= height + GAP_PX || below >= anchor.top ? anchor.bottom + GAP_PX : Math.max(EDGE_PX, anchor.top - height - GAP_PX);
      const left = Math.min(Math.max(EDGE_PX, anchor.left), window.innerWidth - width - EDGE_PX);
      palette.style.top = `${top}px`;
      palette.style.left = `${left}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // Closed by a press outside it, or Escape, as the other small menus are. Escape stops there, so it does not also close the dialog.
  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPress);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPress);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={current}
        onClick={() => setOpen((previous) => !previous)}
        style={{ backgroundColor: current }}
        className="h-7 w-10 cursor-pointer rounded border border-border-subtle transition-shadow hover:shadow-[0_0_0_2px_var(--border-strong)] focus-visible:ring-2 focus-visible:ring-primary/50"
      />
      {open && (
        <div
          ref={paletteRef}
          role="dialog"
          aria-label={label}
          className="fixed z-[60] w-[248px] rounded-inner border border-border-subtle bg-surface p-3 shadow-xl"
        >
          <div className="space-y-1">
            {COLOUR_PALETTE_ROWS.map((row, index) => (
              <div key={index} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
                {row.map((swatch) => {
                  const picked = swatch.toLowerCase() === current;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={swatch}
                      aria-pressed={picked}
                      title={swatch}
                      onClick={() => {
                        onChange(swatch.toLowerCase());
                        setOpen(false);
                      }}
                      style={{ backgroundColor: swatch }}
                      className={`h-[18px] w-full rounded-sm border-2 transition-transform hover:scale-110 ${
                        picked ? 'border-text' : 'border-transparent'
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex items-center">
            <button
              type="button"
              aria-label={t('custom')}
              title={t('custom')}
              onClick={() => customRef.current?.click()}
              className="flex h-6 w-6 items-center justify-center rounded border border-border-subtle text-[15px] leading-none text-text-muted hover:text-text"
            >
              +
            </button>
            <input
              ref={customRef}
              type="color"
              tabIndex={-1}
              aria-hidden="true"
              value={HEX.test(current) ? current : '#000000'}
              onChange={(event) => onChange(event.target.value.toLowerCase())}
              className="sr-only"
            />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * An opacity from `min` to `max` percent, as a slider over the colour it applies to, on a checkerboard so the see-through part
 * shows. The figure beside it is the value itself.
 */
export function OpacitySlider({
  label,
  value,
  min,
  max,
  colour,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  colour: string;
  onChange: (next: number) => void;
}) {
  const track = `linear-gradient(to right, transparent, ${colour}), repeating-conic-gradient(#d4d4d8 0% 25%, #ffffff 0% 50%) 0 0 / 10px 10px`;
  return (
    <label className="block">
      <span className="mb-1.5 flex justify-between text-[12px] font-medium text-text-muted">
        <span>{label}</span>
        <span className="tabular text-text">{value}%</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ ['--opacity-track' as string]: track }}
        className="opacity-slider w-full"
      />
    </label>
  );
}
