# A/B Test Dashboard

Next.js 15 + TypeScript dashboard that compares A/B test variants side by side.
All figures in `data/ab-test-data.csv` are the fictional EXAMPLE sample data from the assessment.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # calculation and validation tests
npm run build && npm start
```

## Features
- **Starts empty, data in a popup:** the first visit opens the *Add your test data* popup. Choose **Use the sample data** (the fictional data from the brief) or upload your own CSV. The **Upload CSV** button in the filter row reopens it to add or replace files, see the data checks or clear the data. The last data used is remembered in that browser (`localStorage`, re-validated on every load), so a reload keeps the results; nothing is sent to a server.
- **Side-by-side variants** for all required metrics: sessions, add to cart, checkout started, conversion rate, AOV, revenue per visitor, upsell take rate, subscription rate (plus purchases/revenue as supporting inputs).
- **Filters:** test, market (All / per market), baseline variant, variant visibility, metric group, metric search. Filters are kept in the URL so a view can be shared.
- **Lift vs baseline** (relative % and absolute difference), best variant highlighted, lower-is-better metrics handled (e.g. refund rate).
- **Visual summary:** headline number cards per variant (conversion rate, revenue per visitor, AOV, revenue), a purchase funnel as a share of sessions, a "what changed" chart of each rate and average vs the baseline (with the 95% interval for conversion rate), rates side by side, and small bars in the by-market table. Charts are plain HTML/CSS (no chart library), use the same numbers as the table, show a tooltip on hover or keyboard focus, and stay inside their panels for large data: long lists scroll, names truncate, 9+ variants turn grey with text labels, and the market filter becomes a dropdown past 5 markets.
- **Verdict first:** a plain-language result for conversion rate. **Conversion significance:** two-sided two-proportion z-test. **Traffic-split (SRM) check:** chi-square test.
- **Market breakdown** for any metric, with the blended total.
- **Built-in ratios from inputs:** if a file has sessions, purchases and revenue but not the ratios, conversion rate, AOV and revenue per visitor are calculated from them.
- **Data checks:** every row is validated, and the reported ratios are re-derived from their components and compared.

## Accuracy: how metrics are combined across markets
| Metric | Rule |
|---|---|
| Sessions, add to cart, checkout started, purchases, revenue | Sum |
| Conversion rate | Σ purchases ÷ Σ sessions |
| AOV | Σ revenue ÷ Σ purchases |
| Revenue per visitor | Σ revenue ÷ Σ sessions |
| Upsell take rate, subscription rate | Weighted by purchases (per-order rates) |
| New/unknown rate metrics | Weighted by sessions (can be overridden, see below) |

Rates are never summed or simply averaged. For a single market the values match the CSV exactly.

## Reporting periods
Each test is treated as one-time data covering its `period_start` to `period_end`. If a file has several periods for a test (for example one row per week), they are combined with the same rules as markets. True duplicates (same period) are rejected and overlapping periods are flagged, because combining them would double-count days.

## Scalability: adding metrics without a rebuild
The data is long-format (one row per test/variant/market/metric). Uploaded CSVs are read in the browser and the sample data is **read at request time**, not at build time.
- Add rows with a new `metric` key and a `value_format` (`integer`, `currency_usd`, `rate`). The new metric is detected, formatted and shown under *Additional* automatically.
- Optional columns: `metric_label`, `higher_is_better`, `aggregation` (`sum`, `ratio:<num>/<den>`, `weighted_mean:<metric>`).
- Upload a CSV in the popup ("Add to current" or "Replace current"). New metrics, variants and tests show at once. A template is at `/templates/new-metric-template.csv`.
- The sample data comes from `data/ab-test-data.csv`, or from `DATA_CSV_URL` (https only, e.g. a published Google Sheet CSV, cached 60 s) when set.

## Structure
```
src/lib/        pure logic (unit-tested)
  csv.ts          parsing + validation + size/row limits
  metrics.ts      metric registry, auto-discovery, aggregation rules
  analysis.ts     segments (market × period), aggregation, lift, z-test, CI, SRM, data checks
  view-model.ts   table/overview data
  format.ts       number formatting
  load-data.ts    server-only data loading
src/app/page.tsx  the dashboard page (loads the sample data on the server)
src/components/   UI (DataProvider data + browser memory, Dashboard, UploadDialog, ComparisonTable, MarketBreakdown, VerdictHero, Select)
```

## Security
- Strict CSP with no third-party origins, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and no `X-Powered-By`.
- Uploads: `.csv` only, 5 MB / 50,000-row limits, strict numeric/date/key validation, never sent to the server.
- No raw-HTML rendering (React escapes all CSV text). The remote data URL comes from the server env only (no user-controlled fetches / SSRF), uses https only, and has a timeout and a size cap.
