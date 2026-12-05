# Structured Products Forwardtester

Anand Rathi Wealth desk app. It forward tests every Nifty and Sensex structured product in the product master on 5,000 or 10,000 Monte Carlo GBM index paths, column for column like the desk workbook. The UI is the Structured Products Backtester's.

- Live: https://structured-products-forwardtester.vercel.app
- Repo: https://github.com/ShibayanBiswas/structured-products-forwardtester
- Vercel: `shibayan-biswas-projects/structured-products-forwardtester` (region `bom1`)

## Pages

| Route | What it does |
|---|---|
| `/` | Product master by underlying (dropdown). Global expiry dates: every unique Final Expiries date with its price, which is the Yahoo close up to the as-of and the chosen path's level after it. Path and underlying dropdowns, plus a fan chart. |
| `/forwardtester` | Inputs: underlying, product, valuation date (oldest global expiry to today), the Nifty and Sensex close on that date, debt discount rate (7%), derivative discount rate (12%). Results on every path, with a path selector: **Path Table** (expiries, levels, running average, a ledger of every path), **Path Cards** (one card per master column with its LaTeX formula and the numbers substituted in), **Statistics** (mean, median, min, max, percentiles for any parameter, a histogram and the payoff curve). |
| `/intel` | **GBM Paths**: 5,000 or 10,000 paths, historical window (from 1 Jan 2001) or custom daily μ and σ, the mathematics, and the forward check (Monte Carlo mean against S0·e^(μt) on every expiry). **Path Grid**: on-screen grids and the two Excel downloads. **Market DB**: daily closes. |
| `/upload` | Drop a product master. It is validated row by row, compared with the live master and dry run. Publishing needs the Desk Key. Sample and live-master templates are available to download. |

## Model

- Daily simple returns in the window give μ and σ (sample, ddof 1). Drift ν = μ − σ²/2.
- Path p: ln S_k = ln S_0 + Σ(ν + σZ). S_0 is the latest close. Z comes from a per-path seeded xoshiro128** generator with Marsaglia polar normals, so any path regenerates alone and identically on the server and in the browser.
- The paths run from the latest close to the **last global expiry** of the underlying, over Monday to Friday sessions less projected exchange holidays (the Gift AIF rule).
- Final Fixing Level D = average of the index on the Final Expiries dates. History is the Yahoo close on the session on or before each date; a later date reads the path.
- F = D/C − 1, G = payoff(F) (the product's Excel formula, parsed safely), H = E(1+G), K = H − J, L = max(0, Maturity − Valuation Date), M = J/(1+r_d)^(L/365), N = K/(1+r_v)^(L/365), O = M + N.
- Derivatives Component in the master = Issue Price − Debt Component. Debt Component defaults to the Issue Price and can be replaced by upload.

## Data

- `lib/data/products.json`: bundled product master (2,087 products). An uploaded master lives in MongoDB (`rbi_sp_forwardtester`) and reaches every instance within 30 seconds.
- `lib/data/nifty.json`, `sensex.json`: Yahoo daily closes (Nifty before 17 Sep 2007 from NSE). Merged with fresh Yahoo bars every 15 minutes per instance and by a weekday cron (`/api/sync`).

## Commands

```bash
npm install
npm run dev                  # http://localhost:3011
npm run verify               # typecheck, master parity, engine checks
npm run stress -- <base url> # end to end HTTP suite, e.g. the production URL
npm run bake:market          # refresh bundled closes from Yahoo
npm run bake:products -- "reference/Product Master.xlsx"
vercel --prod
```

## Environment

`MONGODB_URI` and `DESK_WRITE_KEY` (uploads), and optionally `FT_MONGODB_DB`. Without them the app runs on the bundled master and publishing is disabled.
