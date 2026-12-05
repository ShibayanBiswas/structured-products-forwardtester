# 08 Deploy

- Vercel project `shibayan-biswas-projects/structured-products-forwardtester`, region `bom1`, cron `/api/sync` at 11:30 UTC on weekdays (`vercel.json`).
- GitHub `ShibayanBiswas/structured-products-forwardtester`, branch `main`.
- Production environment: `MONGODB_URI` (shared SP desk cluster), `DESK_WRITE_KEY` (same key as the Backtester). Optional `FT_MONGODB_DB` (default `rbi_sp_forwardtester`).

Release:

```bash
npm run typecheck && npx eslint components lib app
npm run verify:master && npm run verify:engine
git push origin main
vercel --prod
npm run stress -- https://structured-products-forwardtester.vercel.app
```

Refresh data when needed: `npm run bake:market` (closes), `npm run bake:products -- "reference/Product Master.xlsx"` (bundled master), then commit and deploy. Uploads through `/upload` need no deploy.
