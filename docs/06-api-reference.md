# 06 API Reference

All routes run on Node. Errors are JSON `{ "error": "..." }`: 400 bad input, 401 wrong Desk Key, 404 unknown product, 409 upload in progress, 413 file too large, 422 rejected workbook, 503 publishing disabled or MongoDB down, 500 server fault (detail only in the log).

A path config is `{ underlying: "nifty"|"sensex", nPaths: 5000|10000, mode: "historical"|"custom", windowStart, windowEnd, mu, sigma, asof? }` (dates ISO, mu and sigma daily decimals, `asof` pins the path set).

| Route | Method | Body or query | Returns |
|---|---|---|---|
| `/api/health` | GET | | master version, source, counts, index tips, uploads enabled, sync status |
| `/api/products` | GET | `v` = version | the product master; immutable CDN cache when `v` matches |
| `/api/market/at-date` | GET | `date` | Nifty and Sensex close on the session on or before |
| `/api/market/history` | GET | `underlying` | full daily closes |
| `/api/gbm/estimate` | POST | `underlying, windowStart, windowEnd` | μ, σ, drift, returns, window |
| `/api/paths/summary` | POST | `config` | meta, sessions per year, 141 percentile bands, terminal distribution, every global expiry with distribution and GBM moments and z, 40 sample paths, two years of history |
| `/api/paths/slice` | POST | `config, mode: "expiries"|"daily", pathFrom, pathTo, dateFrom?, dateTo?` | columns and row major values, at most 400,000 cells |
| `/api/paths/path` | POST | `config, path` | every session of one path |
| `/api/forwardtest` | POST | `config, productCode, valuationDate, debtRate, derivRate` | product, path set, valuation, observations, levels (paths × observations), per path metrics, statistics, probabilities, mean fixing row |
| `/api/upload` | POST multipart | `file`, `commit` "0"/"1", `key` | validation report; with commit, the new version |
| `/api/template` | GET | `sample=1` optional | upload template workbook |
| `/api/sync` | GET | | forces a Yahoo refresh (weekday cron) |
