/**
 * What the browser needs from the gateway's module: how many bars a chart loads, and the websocket's address. Kept apart from
 * `gateway.ts`, which reads the visitor's session on the server and so must never be bundled into a client component.
 */

/**
 * Bars a price chart loads: 2,000 reaches back about three weeks on 15-minute
 * bars (crypto) and further for a market that trades only part of the day.
 */
export const CHART_BARS = 2_000;

/** Browser-facing websocket URL, which does need to be publicly reachable. */
export function gatewayWsUrl(): string {
  return process.env.NEXT_PUBLIC_GATEWAY_WS_URL ?? 'ws://localhost:4000/ws';
}
