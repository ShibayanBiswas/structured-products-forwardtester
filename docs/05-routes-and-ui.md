# 05 Routes And UI

The look is the Structured Products Backtester's: maroon and gold desk cards, KPI tiles (label and value), virtualised tables with sticky headers and pinned first column, LaTeX Mathematical Logic panels, branded Excel downloads, light and dark themes, phone to desktop layouts.

## Home `/`

- KPI tiles: products, Nifty and Sensex products, Nifty and Sensex closes.
- Product Master: underlying dropdown; Product Code, Final Expiries, Initial Level, Issue Price, Payoff Formula, Debt Component, Derivatives Component, Maturity Date; search; double click opens the Forwardtester; Excel download.
- Global Expiry Dates: underlying dropdown and path picker; Expiry Date and Price (History tag for Yahoo closes, Simulated tag for path levels); fan chart with the chosen path and the expiries; Excel download.

## Forwardtester `/forwardtester`

- Inputs: Underlying, Product, Valuation Date (oldest global expiry to today), Valuation Date Nifty and Sensex (close on or before), Debt Discount Rate 7%, Derivative Discount Rate 12%, Run Forward Test. Links like `?code=...` run automatically.
- Selected product: KPI tiles, payoff in LaTeX, payoff plot with index move calculator and kink dots.
- Result: KPI tiles, path picker with lowest, median and highest value paths, three tabs:
  - Path Table: Final Expiries with session used, source, level and running average; fan chart; Path Ledger (every path's valuation row, click selects).
  - Path Cards: one card per master column A to O for the selected path.
  - Statistics: parameter dropdown (Final Fixing Level, Underlying Return, Coupon, Final Value, Derivative Component, Deriv Disc Value, Curr Prd Value/deb), mean, median, min, max, standard deviation, mean fixing method, histogram, and the full statistics table.
- Download Full Forward Test: Summary, selected path, Path Ledger, Observation Levels (every path on every Final Expiry).

## Intel `/intel`

- GBM Paths: configuration (5,000 or 10,000 paths; historical window or custom μ and σ; horizon set by the master), live estimate in LaTeX, Generate Paths; GBM Parameters tiles with LaTeX labels and fan chart; Forward Check tiles and table.
- Path Grid: Expiry Grid (paths by global expiries) and Daily Grid (sessions by paths) on screen; Download Expiry Grid and Download Daily Paths for all paths with progress.
- Market DB: daily closes and returns with download.

## Upload `/upload`

Live master facts, Sample Template and Live Master As Template downloads, drop zone with automatic validation, validation report (counts, added, changed, removed, every issue), Desk Key and Publish.
