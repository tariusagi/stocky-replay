'use client';

import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * An explanation — a single line of prose, or several paragraphs of it — held to
 * one line however long it is. What does not fit is cut off there and the line
 * ends with "...": the link that opens the whole of it, over as many paragraphs
 * as it has, and puts "Collapse" at its end to put it back. An explanation that
 * already fits its line keeps no link, as nothing is hidden: only the browser can
 * tell which it is, so it is measured before the first paint, and again whenever
 * the line's width changes.
 *
 * The paragraphs are one explanation, not one apiece: closed, the whole of it is
 * the one line, and the second paragraph on are behind the link with the rest.
 *
 * Everything it draws is a span carrying the display it needs, so an explanation
 * can sit inside a label, beside the control it explains, and still be a block.
 *
 * A line that cannot wrap is as wide as the whole explanation to anything that
 * sizes itself to its content — a fieldset, whose own default is min-inline-size:
 * min-content — so the line carries inline-size containment (where the browser has
 * it) and such a container is given min-w-0 as well.
 */
export function ExpandableHint({
  paragraphs,
  className,
  spacingClassName = 'space-y-2',
}: {
  /** The explanation, one entry per paragraph. Closed, all of them are the single line, run together. */
  paragraphs: ReactNode[];
  /** What the explanation is drawn as — its size and colour — carried by the element that holds it all. */
  className?: string;
  /** Between the paragraphs once it is open. */
  spacingClassName?: string;
}) {
  const t = useTranslations('Hints');
  const [open, setOpen] = useState(false);
  /** Longer than the line it is given. Long is assumed until something is measured, so the link is never missing. */
  const [long, setLong] = useState(true);
  const text = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = text.current;
    // Open, it is drawn over as many lines and paragraphs as it has: measuring it here would call it short and take the Collapse link away.
    if (!element || open) return;
    const measure = (): void => setLong(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, paragraphs]);

  // Closed, the whole explanation is cut to its one line. It is cut whether the line is full or not, so that a shorter dialog can still be measured.
  if (!open) {
    return (
      <span className={`${className ?? ''} flex items-baseline gap-1`}>
        {/* The paragraphs run together on the one line, cut to the room left beside the link. */}
        <span ref={text} className="min-w-0 flex-1 overflow-hidden whitespace-nowrap [contain:inline-size]">
          {paragraphs.map((paragraph, index) => (
            <Fragment key={index}>
              {index > 0 && ' '}
              <span>{paragraph}</span>
            </Fragment>
          ))}
        </span>
        {long && (
          <button type="button" onClick={() => setOpen(true)} aria-label={t('expand')} className="shrink-0 text-primary hover:underline">
            ...
          </button>
        )}
      </span>
    );
  }

  return (
    <span className={`${className ?? ''} block ${spacingClassName}`}>
      {paragraphs.map((paragraph, index) => (
        <span key={index} className="block">
          {paragraph}
          {index === paragraphs.length - 1 && (
            <button type="button" onClick={() => setOpen(false)} className="ml-1 text-primary hover:underline">
              {t('collapse')}
            </button>
          )}
        </span>
      ))}
    </span>
  );
}
