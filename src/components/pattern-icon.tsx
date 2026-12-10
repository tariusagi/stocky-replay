import type { ChartPatternKind } from '@/lib/patterns';

/**
 * Each chart pattern drawn as a small line picture on a 16 by 16 grid, in the current colour: the formation's outline, with the
 * price's zigzag where it helps tell the shape apart. Drawn to be read at 14 pixels, so the strokes are plain and few.
 */
const PATHS: Record<ChartPatternKind, string[]> = {
  // A box, the price moving between its top and bottom.
  rectangle: ['M2 4.5h12v7H2z', 'M2 9.5l3.5-3 3 3.5 3.5-3.5 2 1.5'],
  // A flat top the price meets, and a rising floor under it.
  ascendingTriangle: ['M2 4.5h11.5', 'M2 4.5v8', 'M2 12.5l11.5-8'],
  // A flat floor, and a falling top the price meets.
  descendingTriangle: ['M2 11.5h11.5', 'M2 4.5v7', 'M2 4.5l11.5 7'],
  // Three peaks, the middle one the highest, and the neckline they rest on.
  headShoulders: ['M1.5 12.5L4 7l2.5 2.5L8 3l1.5 6.5L12 7l2.5 5.5', 'M1.5 12.5h13'],
  // The same shape upside down: three troughs, the middle one the lowest.
  inverseHeadShoulders: ['M1.5 3.5L4 9l2.5-2.5L8 13l1.5-6.5L12 9l2.5-5.5', 'M1.5 3.5h13'],
  // Two troughs with a peak between them: a W.
  doubleBottom: ['M1.5 4L5 12.5 8 7l3 5.5L14.5 4'],
  // Two peaks with a trough between them: an M.
  doubleTop: ['M1.5 12L5 3.5 8 9l3-5.5L14.5 12'],
  // A falling price with two troughs, the second lower, and the arrow drawn between them.
  rsiDivergence: ['M1.5 3.5l2.5 6.5 3-3.5 4 6.5 3.5-3', 'M5 10.4l5.2 2.2M8.6 12.9l1.9-.3-.8-1.7'],
};

/** A chart pattern's picture, drawn in the colour of the text around it. */
export function PatternIcon({ kind, size = 14 }: { kind: ChartPatternKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
