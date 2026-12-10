import { priceStep } from '@stocky/db/pure';
import { priceCurrency } from './format';

/**
 * The level an alert is set at from a price picked on a chart, which comes
 * with many decimals: on the price step for Vietnamese stocks, six
 * significant digits otherwise.
 */
export function alertLevel(symbolId: string, price: number): number {
  if (priceCurrency(symbolId) === 'USD') return Number(price.toPrecision(6));
  const step = priceStep(symbolId, price) ?? 1;
  return Math.round(price / step) * step;
}
