import type { DrawingKind } from '@/lib/drawings';

/**
 * The icon for each drawing tool: a trend line with its two ends, a level across with its ends, a price measure as a span between
 * two prices, a range's volume profile as bars, and an anchored VWAP as a curve from its anchor. Drawn in the current text colour.
 */
export function DrawingToolIcon({ kind, size = 14 }: { kind: DrawingKind; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (kind) {
    case 'trend':
      return (
        <svg {...common}>
          <path d="M3 13L13 3" />
          <circle cx="3" cy="13" r="1.4" fill="currentColor" />
          <circle cx="13" cy="3" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'ray':
      return (
        <svg {...common}>
          <path d="M3 13L13 3M13 3h0" />
          <path d="M9 3h4v4" />
          <circle cx="3" cy="13" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'level':
      return (
        <svg {...common}>
          <path d="M1.5 8h13" />
          <circle cx="4" cy="8" r="1.4" fill="currentColor" />
          <circle cx="12" cy="8" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'measure':
      return (
        <svg {...common}>
          <path d="M2.5 3h11M2.5 13h11M8 3v10M8 3L6.4 4.6M8 3l1.6 1.6M8 13l-1.6-1.6M8 13l1.6-1.6" />
        </svg>
      );
    case 'timemeasure':
      return (
        <svg {...common}>
          <path d="M3 2.5v11M13 2.5v11M3 8h10M3 8l1.6-1.6M3 8l1.6 1.6M13 8l-1.6-1.6M13 8l-1.6 1.6" />
        </svg>
      );
    case 'frvp':
      return (
        <svg {...common} strokeWidth={1.8}>
          <path d="M2 3.5h7M2 6.5h10M2 9.5h5M2 12.5h8" />
        </svg>
      );
    case 'avwap':
      return (
        <svg {...common}>
          <path d="M3 12c2.5-.5 4-5 10-8" />
          <circle cx="3" cy="12" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'rect':
      return (
        <svg {...common}>
          <rect x="2.5" y="4" width="11" height="8" rx="0.5" />
        </svg>
      );
    case 'circle':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" />
        </svg>
      );
    case 'arc':
      return (
        <svg {...common}>
          <path d="M2.5 12.5A8 8 0 0 1 13.5 12.5" />
          <circle cx="2.5" cy="12.5" r="1.2" fill="currentColor" />
          <circle cx="13.5" cy="12.5" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'fib':
      return (
        <svg {...common}>
          <path d="M2 3h12M2 6.5h12M2 9.5h12M2 13h12" strokeWidth={1.2} />
          <path d="M3 13L13 3" strokeDasharray="1.5 1.5" />
        </svg>
      );
    case 'long':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="11" height="5" rx="0.5" strokeWidth={1.1} />
          <rect x="2.5" y="7.5" width="11" height="6" rx="0.5" strokeWidth={1.1} />
          <path d="M8 12.5v-3M6.6 10.9L8 9.5l1.4 1.4" />
        </svg>
      );
    case 'short':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="11" height="6" rx="0.5" strokeWidth={1.1} />
          <rect x="2.5" y="8.5" width="11" height="5" rx="0.5" strokeWidth={1.1} />
          <path d="M8 3.5v3M6.6 5.1L8 6.5l1.4-1.4" />
        </svg>
      );
    case 'note':
      return (
        <svg {...common}>
          <path d="M3 3.5h10v6H8.5L5.5 12v-2.5H3z" />
          <path d="M5.5 6h5M5.5 7.8h3" strokeWidth={1.1} />
        </svg>
      );
  }
}
