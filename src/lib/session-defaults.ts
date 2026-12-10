/** Every new session is set up the same way: nothing about it is chosen in the New session dialog. */
export const SESSION_DEFAULTS = {
  exchanges: ['HOSE', 'HNX'] as const,
  minAverageVolume: 100_000,
  initialBalance: '1000000000',
  interval: '1d' as const,
  /** A random start leaves at least this many years of bars to play forward. */
  minYears: 5,
  feePct: 0.15,
  sellTaxPct: 0.1,
} as const;
