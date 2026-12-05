# 04 Data

## Index closes

- `lib/data/nifty.json`, `lib/data/sensex.json`: `{ source, dates[], closes[] }`, daily closes rounded to two decimals. Nifty from Yahoo `^NSEI` since 17 Sep 2007 with NSE closes before that from 1 Jan 2001; Sensex from Yahoo `^BSESN` since 2 Jan 2001.
- `npm run bake:market` rebuilds both from Yahoo. The rebuild replaced eight intraday prints the earlier bundle carried for Jul to Oct 2026 (for example 25 Aug 2026: 24,175.65 against the close 24,334.55).
- At runtime `lib/market/series.ts` merges fresh Yahoo bars (last ten days) every 15 minutes per instance; a bar is kept only after 16:00 IST. `/api/sync` (weekday cron 11:30 UTC) forces a refresh.

## Product master

- Bundled: `lib/data/products.json` (2,087 products: 1,572 Nifty, 515 Sensex), baked from `reference/Product Master.xlsx` with `npm run bake:products`.
- Live since 5 Dec 2026: MongoDB version 20261205152518479, the same 2,087 products published through `/upload`. Deleting the `product-master` document returns the app to the bundled master.
- Uploaded: MongoDB database `rbi_sp_forwardtester` (shared SP desk cluster), collection `meta`, document `_id: "product-master"` with `version`, `updatedAt`, `sources`, `products`. Each upload also writes a row to `uploads`. Readers re-check the version at most every 30 seconds; the bundled master answers when MongoDB is unset or unreachable.

## Paths

Never stored. Any path, slice or grid is regenerated from the path set meta (see 02).
