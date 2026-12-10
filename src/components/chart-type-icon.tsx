import type { ChartType } from '@/lib/chart-settings';

/**
 * The icon for a bar style: candles, OHLC bars, a line, or an area. Drawn in the current text colour, so it follows the button's
 * state. The button names it with the style's word (its aria-label and tooltip), not with text.
 */
export function ChartTypeIcon({ type, size = 14 }: { type: ChartType; size?: number }) {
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
  switch (type) {
    case 'candlestick':
      return (
        <svg {...common}>
          <path d="M5 2v2.5M5 11.5V14M11 3.5v2M11 10.5V13" />
          <rect x="3.25" y="4.5" width="3.5" height="7" rx="0.5" />
          <rect x="9.25" y="5.5" width="3.5" height="5" rx="0.5" />
        </svg>
      );
    case 'bar':
      return (
        <svg {...common}>
          <path d="M5 2.5v11M3 5.5h2M5 10.5h2M11 3.5v10M9 7h2M11 11h2" />
        </svg>
      );
    case 'line':
      return (
        <svg {...common}>
          <path d="M2 11l3.5-4 3 2.5L13.5 4.5" />
        </svg>
      );
    case 'area':
      return (
        <svg {...common}>
          <path d="M2 11l3.5-4 3 2.5L13.5 4.5V13.5H2z" fill="currentColor" fillOpacity="0.2" />
          <path d="M2 11l3.5-4 3 2.5L13.5 4.5" />
        </svg>
      );
  }
}
