# 02 Calculation Logic

## GBM calibration (`lib/engine/gbm.ts`)

Historical mode, window from 1 Jan 2001 (or later) to the latest close (or earlier):

- Daily simple return between consecutive sessions: r_t = S_t / S_{t−1} − 1
- μ = mean of r_t; σ = sample standard deviation (ddof 1, Excel STDEV.S)
- Drift of ln S per session: ν = μ − σ²/2

Custom mode takes daily μ (|μ| ≤ 1%) and σ (0 to 10%) directly.

Annualisation uses A = sessions per year of the estimation window (about 247 for Nifty since 2001): μ_A = μA, σ_A = σ√A. With this A, the median growth e^{νA} − 1 reproduces the window CAGR (12.37% against 12.36% for Nifty since 2001).

## Paths (`lib/engine/pathset.ts`, `lib/engine/rng.ts`)

- Start S_0 = close of the as-of, the latest settled close.
- End = the last global expiry of the underlying in the product master, so every Final Expiry is covered (minimum 30 days when everything is history).
- Path p: ln S_k = ln S_0 + Σ_{j≤k} (ν + σ Z_{p,j}), S_k = exp(ln S_k).
- Z from xoshiro128** seeded by splitmix32(seed 20260101, p), Marsaglia polar normals. Any path regenerates alone, in any order, identically on server and browser. Sparse generation (only chosen steps) accumulates in the same order and is bit for bit equal to the full path.
- Path n of Nifty and path n of Sensex share their shocks (common random numbers), mirroring the near perfect co-movement of the two indices.

## Calendar (`lib/engine/calendar.ts`)

History uses real sessions. Forward sessions are Monday to Friday less projected holidays: 26 Jan, 1 May, 15 Aug, 2 Oct, 25 Dec; every month and day that was a weekday holiday in at least three of the last six years (the Gift AIF rule); and the month and day of every weekday holiday in the twelve months to the as-of, so movable festivals are counted and a forward year carries about as many sessions as a real one (about 247). An expiry on a projected holiday reads the session before it.

## Global expiries (`lib/engine/expiries.ts`)

Every unique date of the Final Expiries column per underlying. A date on or before the as-of reads the Yahoo close of the session on or before it; a later date reads the path at the last forward session on or before it.

## Valuation (`lib/engine/forwardtest.ts`)

Per path, column for column as the desk product master:

| Col | Name | Formula |
|---|---|---|
| D | Final Fixing Level | average of the levels on the Final Expiries |
| F | Underlying Return | D / C − 1 (C = Initial Level) |
| G | Coupon | payoff(F), the product's Excel formula |
| H | Final Value | E (1 + G) (E = Issue Price) |
| K | Derivative Component | H − J (J = Debt Component) |
| L | Residual Time | max(0, Maturity − Valuation Date) days |
| M | Debt Disc Value | J / (1 + r_d)^{L/365} |
| N | Deriv Disc Value | K / (1 + r_v)^{L/365} |
| O | Curr Prd Value/deb | M + N |

Defaults r_d = 7%, r_v = 12%. A matured product (Maturity ≤ Valuation Date) has L = 0 and is worth its Final Value. The mean fixing method values the product once on the average Final Fixing Level across paths (the desk workbook's single row view); the gap to the mean of path values is the Jensen effect of a non linear payoff.

Derivatives Component in the master view = Issue Price − Debt Component (allocation at issue).

## Statistics (`lib/engine/stats.ts`)

Mean by compensated (Neumaier) summation, sample standard deviation, standard error s/√N, percentiles by linear interpolation (Excel PERCENTILE.INC), min and max with their path numbers. A sample whose values are all equal reports zero dispersion exactly.

## Forward check (`lib/server/paths.ts`)

For every simulated global expiry after t sessions: GBM forward E[S_t] = S_0 e^{μt}, median S_0 e^{νt}, standard deviation S_0 e^{μt}√(e^{σ²t} − 1), compared with the Monte Carlo mean, median and standard deviation; z = (mean − S_0 e^{μt}) / (s/√N). The GBM forward grows at μA continuously: a real world forward that includes the equity risk premium, against the risk neutral S_0 e^{(r−q)τ}.
