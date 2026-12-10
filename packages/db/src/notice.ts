/**
 * A message for the user, as a key the app translates plus the values it
 * needs. The trading rules and the replay engine never word messages
 * themselves, so paper trading and bar replay read in the user's language;
 * the web app holds the wording, under `Trading.<key>`.
 *
 * Money values arrive already formatted (e.g. "$20,000.00"). A `field` value
 * names a form field, which the app translates too.
 */
export interface Notice {
  key: NoticeKey;
  values?: Record<string, string | number>;
}

export type NoticeKey =
  // order and protection rules
  | 'stopLossNotPositive'
  | 'stopLossWrongSide'
  | 'takeProfitNotPositive'
  | 'takeProfitWrongSide'
  | 'quantityNotPositive'
  | 'enterLimitPrice'
  | 'limitNotPositive'
  | 'enterStopPrice'
  | 'stopNotPositive'
  | 'noPrice'
  | 'stopAlreadyPassed'
  | 'leverageUnavailable'
  | 'unlimitedNeedsStop'
  | 'stopBeyondLiquidation'
  | 'notEnoughCash'
  // market rules (Vietnamese exchanges) and settlement
  | 'noShortSelling'
  | 'wholeLots'
  | 'offPriceStep'
  | 'outsideBand'
  | 'notSettled'
  | 'marketClosed'
  // risk sizing
  | 'riskNotPositive'
  | 'noEntryToSize'
  | 'stopEqualsEntry'
  | 'liquidatedBeforeStop'
  | 'riskTooSmall'
  | 'chooseRiskUnit'
  | 'riskOver100'
  | 'riskNeedsStop'
  | 'stopLossLocked'
  | 'stopBelowOriginal'
  // input
  | 'chooseSide'
  | 'orderTypeUnsupported'
  | 'amountRequired'
  | 'amountNotNumber'
  | 'amountNotPositive'
  // outcomes
  | 'marketFilled'
  | 'orderPlaced'
  | 'marketQueued'
  | 'marketNextOpen'
  | 'orderNotPending'
  | 'orderCancelled'
  | 'noPendingOrders'
  | 'cancelledOrders'
  | 'noLimitPrice'
  | 'noStopPrice'
  | 'stopAlreadyTriggered'
  | 'orderUpdated'
  | 'positionAlreadyClosed'
  | 'closeAtMost'
  | 'closedPosition'
  | 'closedPartial'
  | 'noOpenPositions'
  | 'closedPositions'
  | 'protectionUpdated'
  | 'stopLimitTriggered'
  | 'priceAlertHit'
  | 'fillRejected'
  | 'orderFilled'
  | 'exitClosed';

export function notice(key: NoticeKey, values?: Notice['values']): Notice {
  return values ? { key, values } : { key };
}
