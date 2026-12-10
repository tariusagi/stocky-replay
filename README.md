# Stocky Replay

Bar replay for stocks, running entirely in the browser. Pick a symbol and a point in its history, play it forward one daily bar at a time, and trade with virtual cash without knowing what comes next. It is the bar-replay part of [Stocky](https://stockyinvest.com), made static so it can be hosted anywhere, GitHub Pages included.

- **No server, no login, no database.** The bars are static files; sessions are saved in your browser (IndexedDB) and settings in localStorage.
- **Every session is set up the same way**: a random stock on HOSE or HNX (average volume of at least 100,000 shares, none replayed before), hidden until the session is finished; a random start date with dates hidden; daily bars; a balance of 1,000,000,000 ₫; a 0.15% fee and 0.1% sales tax. New session asks only for a name and a description.
- **Daily bars** for every symbol of the pack, with weekly bars built from them. VN-Index is there for the relative-strength pane.
- **The same replay engine and chart** as Stocky: market orders (filled at the next day's open), stop loss and take profit, T+2 settlement for Vietnamese stocks, indicators, drawings, ideas on trades, statistics, review of a finished session.
- Vietnamese by default (English with the switch in the bar) and a light theme by default (dark with the other switch).

Sessions live only in the browser that made them, and clearing site data deletes them. To keep them safe or move them to another browser, use **Export all sessions** (or tick some and export those) on the sessions list: it saves a `.json` file, and **Import sessions** adds the sessions of such a file back as new ones. A file holds the whole session (trades, drawings, ideas), including the symbol of a session whose symbol is still hidden.

## Video guide

A 30-second walkthrough in Vietnamese: a new session, replaying, a market order, adjusting the risk, stop loss and target, partial profit, trailing the stop, closing the position, the statistics and back to the list.

[![Watch the 30-second guide](media/guide-poster.png)](media/stocky-replay-guide.mp4)

## Develop

```bash
pnpm install
pnpm dev          # http://localhost:3100
pnpm test
pnpm build        # static site in out/
```

The site needs the data pack in `public/data` (see below). For a build served under a path (as GitHub Pages does), set `NEXT_PUBLIC_BASE_PATH=/stocky-replay`.

## The data pack

```
public/data/
  index.json          the symbols (id, name, currency, tick size, first and last bar)
  bars/<symbol>.json  one symbol's daily bars, as columns
  vnindex.json        VN-Index daily bars
  trading-days.json   the Vietnamese trading calendar (for T+2 settlement)
```

It is built from Stocky's database; nothing in the site reads the database:

```bash
DATABASE_URL=postgresql://... pnpm pack:export
```

A symbol's file is fetched when a session on it is opened, and the browser caches it.

## Deploy

Pushing to `main` builds the site and publishes it with GitHub Actions (`.github/workflows/pages.yml`). In the repository's settings, Pages must have **Source: GitHub Actions**.

## Where the code comes from

`src/` and `packages/` are copied from Stocky's web app and packages (`@stocky/core`, `@stocky/indicators`, and the pure parts of `@stocky/db`: money, paper trading, the replay engine). What differs is in `src/local/` and the pages: the server's database calls are answered in the browser (`src/local/repository.ts`, `src/local/api.ts`).
