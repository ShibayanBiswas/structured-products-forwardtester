# 07 Testing

## Scripts

| Command | Checks |
|---|---|
| `npm run typecheck` | TypeScript, app and scripts (`scripts/tsconfig.json`) |
| `npm run verify:master` | Every row of `reference/Product Master.xlsx`: columns F, G, H, K, L, M, N, O recomputed by the engine from the row's own Final Fixing Level at the workbook's valuation date and rates; column D rebuilt from Yahoo closes for fully historical products |
| `npm run verify:engine` | 54 checks: path set resolution and horizon, determinism and path independence, sparse equals full generation, GBM moments over 10,000 paths, Excel formula semantics and rejection of bad formulas, LaTeX for every payoff, valuation floor, expiry mapping, template round trip |
| `npm run stress -- <url>` | End to end HTTP suite: pages, health, master, market, estimates, 8 path set configurations, slices and determinism, 40 forward tests recomputed path by path on the client, error paths, a 36 request burst, templates, upload validation, sync, latency table |

## Results on 5 Dec 2026

- Master parity: 2,087 of 2,087 rows; worst relative difference 4.7e−16 (machine precision); 12 matured products floored to their Final Value; 138 of 172 fully historical products reproduce column D to the paisa from Yahoo closes, the rest within 0.1% (the workbook used other closes on a few dates).
- Engine: 55 of 55 checks, including the forward calendar (248.9 sessions a year against 246.7 in 2019 to 2025). First step log return mean z = 0.30, σ within 0.5%; Monte Carlo mean after 500 sessions 34,005.71 against the GBM forward 34,013.14 (z −0.07).
- Production stress (https://structured-products-forwardtester.vercel.app), final run: 295 passed, 0 failed, one network retry; forward test p50 203 ms, p95 436 ms; 24 parallel forward tests in about 3 s. Earlier run: 296 passed. Path summaries 0.3 to 0.8 s on the server for 10,000 paths; max |z| of the Monte Carlo mean against S_0 e^{μt} over all simulated expiries 1.55; forward test p50 266 ms; a burst of 36 parallel requests in 5.3 s with no failure.
- Local production server (`next build`, `next start`): 293 passed, 0 failed.
- Production after the calendar change: 292 passed, 0 failed (39 client network retries on a slow connection; server time under a second per summary).
- Publish in production with the Desk Key: the unchanged master republished as MongoDB version 20261205152518479 (2,087 products, 0 added, removed or changed); every instance served it within 35 seconds; a forward test gave the identical mean value before and after; a wrong key returned 401.
- Downloads: Expiry Grid for 10,000 Nifty paths built in the browser (2.7 MB, 55 dates) and checked cell for cell against the server (largest difference 4.9e−5, the four decimal rounding); Daily Paths for 10,000 paths × 829 sessions builds in about a minute (37 MB, 10 sheets).
- Browser QA: Home, Forwardtester (Nifty and Sensex links), Intel and Upload at 390 px, 1037 px and 1440 px widths, light and dark themes; no console errors, no horizontal page overflow. Payoff plot: hover shows coupon, bin count and kernel density; clicking a bin selects a path from it. Upload page: dropping the sample template validates it and shows the diff. Full Forward Test workbook: Summary, selected path, Path Ledger and Observation Levels with 10,000 rows each.

## Bugs found and fixed during testing

- Bundled Nifty history held eight intraday prints (Jul to Oct 2026); rebuilt from Yahoo.
- An unstable config object made effects refetch in a loop and froze pages; configs are now memoised per underlying.
- Summation noise made a constant sample report a tiny standard deviation (and a huge z for σ = 0); compensated summation and an exact constant case.
- Charts started 900 px wide and stretched an auto grid column on phones; charts now start narrow and grids use minmax(0, 1fr).
- A Sensex product opened by link could run once on the Nifty path set; the run now requires matching underlyings.
- Annualisation used the forward calendar's sessions a year; it now uses the estimation window's, so median growth matches the window CAGR.
- Independent code review: the summary cache is now keyed on the master version; a fresh master read waits for loads in flight; forced syncs run at most once a minute; a historical Final Expiry with no close is an error instead of NaN; uploads check the declared and the unzipped size before parsing.
- Upload page warns when publishing would remove live products (the sample template alone would replace the 2,087 product master).
