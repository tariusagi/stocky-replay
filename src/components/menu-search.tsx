'use client';

/**
 * The search box at the top of a dropdown menu. It takes the focus as the menu opens, so the reader can type straight away; the menu
 * is closed by Escape as before.
 */
export function MenuSearch({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }) {
  return (
    <div className="sticky top-0 z-10 bg-surface px-2 pb-1 pt-1.5">
      <input
        type="search"
        autoFocus
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // A key typed here is for the search, not for whatever the page does with keys; Escape still closes the menu.
          if (event.key !== 'Escape') event.stopPropagation();
        }}
        placeholder={label}
        aria-label={label}
        className="w-full rounded-inner border border-border-subtle bg-bg px-2.5 py-1.5 text-[12px] text-text outline-none focus:border-primary"
      />
    </div>
  );
}
