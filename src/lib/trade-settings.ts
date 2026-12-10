/**
 * Order-ticket defaults a user keeps: whether orders are sized by quantity or
 * by risk, and the risk to use. Saved to the account (`user_preferences`).
 */
export interface TradeSettings {
  /** Quantity typed (or picked by % of cash), or derived from the risk. */
  sizing: 'quantity' | 'risk';
  /** Risk as a % of equity, or as a fixed dollar amount. */
  riskUnit: 'percent' | 'amount';
  /** The number typed, kept as text so it round-trips exactly. */
  riskValue: string;
  /** Whether risk sizing uses leverage (isolated margin) at all. */
  leverageOn: boolean;
  /** The leverage used when on; 0 is unlimited. */
  leverage: number;
}

/** The leverage menu, in order; 0 is unlimited. Mirrors LEVERAGE_CHOICES. */
export const LEVERAGE_OPTIONS: readonly number[] = [25, 50, 100, 200, 500, 1000, 2000, 0];

export const DEFAULT_TRADE_SETTINGS: TradeSettings = {
  sizing: 'quantity',
  riskUnit: 'percent',
  riskValue: '1',
  leverageOn: true,
  leverage: 100,
};

/** Settings from anywhere untrusted, falling back field by field to the defaults. */
export function sanitizeTradeSettings(value: unknown): TradeSettings {
  if (typeof value !== 'object' || value === null) return DEFAULT_TRADE_SETTINGS;
  const { sizing, riskUnit, riskValue, leverageOn, leverage } = value as Record<string, unknown>;
  return {
    leverageOn: typeof leverageOn === 'boolean' ? leverageOn : DEFAULT_TRADE_SETTINGS.leverageOn,
    leverage:
      typeof leverage === 'number' && LEVERAGE_OPTIONS.includes(leverage)
        ? leverage
        : DEFAULT_TRADE_SETTINGS.leverage,
    sizing: sizing === 'risk' || sizing === 'quantity' ? sizing : DEFAULT_TRADE_SETTINGS.sizing,
    riskUnit:
      riskUnit === 'percent' || riskUnit === 'amount' ? riskUnit : DEFAULT_TRADE_SETTINGS.riskUnit,
    riskValue:
      typeof riskValue === 'string' && /^\d*\.?\d+$/.test(riskValue) && riskValue.length <= 20
        ? riskValue
        : DEFAULT_TRADE_SETTINGS.riskValue,
  };
}
