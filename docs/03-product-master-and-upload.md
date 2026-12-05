# 03 Product Master And Upload

## Columns (`lib/workbook/parse.ts`)

Read by header text on any of the first 30 rows of the first sheet with a Product Code header; order and extra columns do not matter.

| Header | Required | Rule |
|---|---|---|
| Product Code | yes | unique |
| Underlying | no | Nifty or Sensex; blank means Sensex when the code has SX, else Nifty |
| Final Expiries | yes | comma separated dates (24-Feb-26, 2026-02-24, 24/02/2026 or Excel dates) |
| Initial Level | yes | positive |
| Issue Price | yes | positive (header may read Issue Price (FV * Upcapture)) |
| Payoff Formula or Coupon | yes | text formula in Z, or a live Excel formula on the Underlying Return column |
| Debt Component | no | zero or positive; blank means the Issue Price |
| Maturity Date | yes | a date |

Warnings (published as they are): a Nifty level above 50,000 or Sensex below 40,000, the last Final Expiry after the Maturity Date.

## Payoff formula (`lib/engine/formula.ts`)

Excel syntax in Z (the Underlying Return): numbers, percent literals (15%), + − * / ^, unary minus, comparisons = <> < > <= >=, IF, MIN, MAX, AND, OR, NOT, ABS, ROUND, TRUE, FALSE. Excel precedence: negation, %, ^, * /, + −, comparisons (so −2^2 = 4, ^ is left associative). A reference to the Underlying Return column (F3, $F$3) becomes Z; any other cell reference is rejected. Parsed to an AST, compiled to closures (no eval), and checked to give a finite coupon for Z from −100% to +300%. Every formula also renders as LaTeX (IF chains as cases).

## Upload pipeline (`app/api/upload/route.ts`, `/upload`)

1. Drop a workbook: the server parses and validates every row, dry runs every product (coupon at a flat, −30% and +30% fixing) and compares with the live master (added, changed, removed, unchanged). Nothing is written.
2. Enter the Desk Key and publish: refused when any row has an error. Takes a two minute upload lock, writes one versioned snapshot document, records an audit row, reloads and confirms the new version.

## Templates (`/api/template`)

- `?sample=1`: three worked examples (Nifty, Sensex, a split Debt Component) with a Read Me sheet.
- default: the live master in template form, ready to edit and upload back. Round trip is exact (checked by `verify:engine`).
