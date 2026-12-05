# 01 Architecture

## Stack

Next.js 15 App Router, React 19, TypeScript, Tailwind 3 with the backtester design system (`app/globals.css`), KaTeX for every formula, ExcelJS for desk workbooks, fflate for streamed path workbooks, MongoDB driver for the uploaded master. Hosted on Vercel, region `bom1`, Node runtime for every API route.

## Folders

| Path | Role |
|---|---|
| `app/` | Pages (`/`, `/forwardtester`, `/intel`, `/upload`) and API routes (`app/api/*`) |
| `components/` | Page components, desk UI kit (`ui.tsx`, `data-table.tsx`, `math.tsx`, `controls.tsx`), SVG charts (`charts.tsx`) |
| `lib/engine/` | Pure calculation engine, shared by server and browser: `rng`, `calendar`, `gbm`, `pathset`, `expiries`, `formula`, `forwardtest`, `stats` |
| `lib/server/` | Server services: path summaries, slices, expiry grids with caches; forward test assembly |
| `lib/market/` | Yahoo client and the live index series |
| `lib/data/` | Bundled closes and product master, MongoDB master store |
| `lib/workbook/` | Product master reader (upload and bake) |
| `lib/export/` | Desk Excel (ExcelJS), streamed path workbooks (worker), upload template |
| `scripts/` | Bake, verify and stress scripts |
| `reference/` | The desk product master workbook used for parity checks |

## Request flow

1. Every page reads `/api/health` (master version, index tips) and `/api/products?v=<version>` (CDN cached per version).
2. The path store (`lib/path-store.tsx`) keeps one path configuration per underlying in the browser and asks `/api/paths/summary` for it. The first summary pins the as-of for the session so every later call uses the same path set.
3. Home asks `/api/paths/slice` (one path, global expiries) and `/api/paths/path` (one full path). The Forwardtester asks `/api/forwardtest`. Intel asks summaries and slices.
4. Downloads of path grids are built in a Web Worker with the same engine after a parity check against `/api/paths/slice`.

## Determinism and caches

A path set is fully described by its meta (as-of, spot, μ, σ, sessions, seed). Path p is generated from its own seeded stream, so nothing is stored. Per instance caches (LRU) hold summaries (12) and expiry grids (6), keyed by a hash of the meta (and the master version for grids). Market closes refresh every 15 minutes per instance; the master version is re-checked every 30 seconds.
