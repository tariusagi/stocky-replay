/**
 * Builds the data pack the site serves (`public/data`) from Stocky's database.
 *
 *   DATABASE_URL=postgresql://... pnpm pack:export [outDir]
 *
 * Every symbol of the replay archive with daily bars, VN-Index's daily bars and the Vietnamese trading calendar. Read-only.
 */
import postgres from 'postgres';
import type { Candle } from '@stocky/core';
import { writePack } from './pack-writer';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL to the Stocky database.');
  process.exit(1);
}
const outDir = process.argv[2] ?? 'public/data';
const sql = postgres(url, { max: 2 });

interface BarRow {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const toCandle = (row: BarRow): Candle => ({
  time: Number(row.time),
  open: Number(row.open),
  high: Number(row.high),
  low: Number(row.low),
  close: Number(row.close),
  volume: Number(row.volume),
});

try {
  const symbols = await sql<
    Array<{ id: string; market: string; ticker: string; name: string; currency: string; base_asset: string | null; quote_asset: string | null; tick_size: string | null; key: number }>
  >`
    select a.symbol_id as id, s.market, s.ticker, s.name, s.currency, s.base_asset, s.quote_asset, s.tick_size, a.id as key
    from archive_symbols a join symbols s on s.id = a.symbol_id
    where exists (select 1 from archive_bars b where b.symbol = a.id and b.interval = '1d')
    order by a.symbol_id`;
  const bars = new Map<string, Candle[]>();
  for (const symbol of symbols) {
    const rows = await sql<BarRow[]>`
      select time::float8 as time, open, high, low, close, volume
      from archive_bars where symbol = ${symbol.key} and interval = '1d' order by time`;
    bars.set(symbol.id, rows.map(toCandle));
    console.log(symbol.id, rows.length);
  }
  const vnindex = await sql<BarRow[]>`
    select open_time::float8 as time, open::float8 as open, high::float8 as high, low::float8 as low, close::float8 as close, volume::float8 as volume
    from candles where symbol_id = 'HOSE:VNINDEX' and interval = '1d' order by open_time`;
  const days = await sql<Array<{ day: string | Date }>>`select day from trading_days order by day`;
  const index = writePack(
    {
      symbols: symbols.map((s) => ({
        id: s.id,
        market: s.market,
        ticker: s.ticker,
        name: s.name,
        currency: s.currency,
        baseAsset: s.base_asset,
        quoteAsset: s.quote_asset,
        tickSize: s.tick_size === null ? null : Number(s.tick_size),
      })),
      bars,
      vnindex: vnindex.map(toCandle),
      tradingDays: days.map((row) => (row.day instanceof Date ? row.day.toISOString().slice(0, 10) : String(row.day))),
    },
    outDir,
  );
  console.log(`${index.symbols.length} symbols, ${index.symbols.reduce((n, s) => n + s.bars, 0)} bars, ${vnindex.length} VN-Index bars -> ${outDir}`);
} finally {
  await sql.end();
}
