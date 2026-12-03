# Structured Products Forwardtester

Anand Rathi Wealth desk app for **GBM Monte Carlo forward paths** on Nifty and Sensex.

UI matches the [Structured Products Backtester](https://structured-products-backtester.vercel.app). Path math follows the Gift AIF Forwardtester:

- `μ` = mean daily simple return  
- `σ` = sample stdev (Excel STDEV)  
- `drift = μ − ½σ²`  
- `S_t = S_{t-1} · exp(drift + σ · Z)`, `Z ~ N(0,1)`

## Features (v1)

| Control | Options |
|---------|---------|
| Underlying | Nifty / Sensex |
| Paths | 5,000 / 10,000 |
| Tenor | Calendar days (default **1,940**) |
| μ / σ | Historical window (from **2001-01-01**) **or** manual daily entry |
| Export | **Download Excel** — Parameters, full Path × date grid, Terminals, Percentile Bands |
| Spot / μ / σ | Yahoo sync on every API hit (15m TTL) + weekday cron **11:30 UTC** (`/api/sync`) |

Display/input rates use **3 decimal places**. Ann. block shows **μ / σ / Drift**.

```bash
npm run verify   # local accuracy + sync + generate + Excel pipeline
```

## Quick start

```bash
npm install
npm run dev    # http://localhost:3011
```

## Deploy

Stack: Next.js 15 App Router, TypeScript, Tailwind, Vercel (`bom1`).

- Live: https://structured-products-forwardtester.vercel.app  
- Repo: https://github.com/ShibayanBiswas/structured-products-forwardtester  
- Vercel: https://vercel.com/shibayan-biswas-projects/structured-products-forwardtester

```bash
vercel --prod
```

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Home · index tips |
| `/forwardtester` | Generate paths, fan chart, terminal stats |
| `/intel` | Bundled market history meta |
