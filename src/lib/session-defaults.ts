/** Every new session is set up the same way: nothing about it is chosen in the New session dialog. */
export const SESSION_DEFAULTS = {
  exchanges: ['HOSE', 'HNX'] as const,
  minAverageVolume: 100_000,
  initialBalance: '1000000000',
  interval: '1d' as const,
  feePct: 0.15,
  sellTaxPct: 0.1,
} as const;
