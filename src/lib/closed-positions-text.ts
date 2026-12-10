/**
 * The closed positions as plain text, a table with aligned columns, for pasting elsewhere (the replay review's Export). Text columns
 * are left-aligned, numeric ones right-aligned, and every column is as wide as its longest cell.
 */

export interface ClosedRow {
  symbol: string;
  side: string;
  quantity: string;
  entry: string;
  exit: string;
  pnl: string;
  percent: string;
  reason: string;
  opened: string;
  closed: string;
  idea: string;
}

export interface ClosedColumn {
  key: keyof ClosedRow;
  label: string;
  /** Numbers line up on their right edge. */
  right?: boolean;
}

/** A cell on one line: line breaks and runs of spaces become one space. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function closedPositionsTable(columns: readonly ClosedColumn[], rows: readonly ClosedRow[]): string {
  const cells = rows.map((row) => columns.map((column) => oneLine(row[column.key])));
  const widths = columns.map((column, at) => Math.max([...column.label].length, ...cells.map((line) => [...line[at]!].length)));
  const pad = (text: string, at: number): string => {
    const gap = ' '.repeat(widths[at]! - [...text].length);
    return columns[at]!.right ? gap + text : text + gap;
  };
  const line = (values: readonly string[]) => values.map((value, at) => pad(value, at)).join('  ').trimEnd();
  return [
    line(columns.map((column) => column.label)),
    line(widths.map((width) => '-'.repeat(width))),
    ...cells.map(line),
  ].join('\n');
}

/** A closed trade as plain values: what a row of the export is made from. */
export interface ClosedTradeValues {
  side: string;
  quantity: string;
  entryPrice: string;
  exitPrice: string | null;
  realizedPnl: string | null;
  openedAt: number;
  closedAt: number | null;
  idea: string | null;
}

/** Trailing zeros off a decimal quantity: "100.000" → "100". */
function plainQuantity(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

/** The export's row for a closed trade, with the symbol, its exit reason and its times already in words. */
export function closedRow(
  trade: ClosedTradeValues,
  words: { symbol: string; reason: string; timeOf: (time: number) => string },
): ClosedRow {
  const pnl = Number(trade.realizedPnl ?? 0);
  const cost = Number(trade.entryPrice) * Number(trade.quantity);
  return {
    symbol: words.symbol,
    side: trade.side,
    quantity: plainQuantity(trade.quantity),
    entry: String(Number(trade.entryPrice)),
    exit: trade.exitPrice === null ? '' : String(Number(trade.exitPrice)),
    pnl: String(Math.round(pnl * 100) / 100),
    percent: cost > 0 ? `${((pnl / cost) * 100).toFixed(2)}%` : '',
    reason: words.reason,
    opened: words.timeOf(trade.openedAt),
    closed: trade.closedAt === null ? '' : words.timeOf(trade.closedAt),
    idea: trade.idea ?? '',
  };
}

/** The export's columns, labelled by the caller's own messages (ClosedExport). */
export function closedColumns(label: (key: keyof ClosedRow) => string): ClosedColumn[] {
  const numeric = new Set<keyof ClosedRow>(['quantity', 'entry', 'exit', 'pnl', 'percent']);
  return (['symbol', 'side', 'quantity', 'entry', 'exit', 'pnl', 'percent', 'reason', 'opened', 'closed', 'idea'] as const).map((key) => ({
    key,
    label: label(key),
    ...(numeric.has(key) ? { right: true } : {}),
  }));
}
