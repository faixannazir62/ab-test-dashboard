# A/B Test Dashboard

Next.js 15 + TypeScript dashboard that compares A/B test variants side by side.
All figures in `data/ab-test-data.csv` are the fictional EXAMPLE sample data from the assessment.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # calculation, date-range and validation tests
npm run build && npm start
```

## Features
- **Two pages in a left menu:** Dashboard (`/`) shows the results; Upload CSV (`/data`) holds the data source, CSV upload and data checks. The menu can be closed with the arrow at its top to give the results more room; on phones it slides over the page. An uploaded CSV stays in the browser tab and shows on the dashboard too.
- **Side-by-side variants** for all required metrics: sessions, add to cart, checkout started, conversion rate, AOV, revenue per visitor, upsell take rate, subscription rate (plus purchases/revenue as supporting inputs).
- **Filters:** test, market (All / per market), baseline variant, variant visibility, dates, metric group, metric search. Filters are kept in the URL so a view can be shared.
- **Date filter:** a dropdown of Today, Yesterday, Last 7, 14 or 30 days (the default), plus a separate Custom range button that opens a two-month calendar with Cancel and Apply. Presets count back from the latest date in the test's data on the server (not today). Only reporting periods that fall wholly inside the range are combined, so nothing is estimated for part of a period. Presets that contain no whole period are greyed out (if Last 30 days has none, the test opens on its full date range), and any period that runs past the range edge is reported as left out.
- **Lift vs baseline** (relative % and absolute difference), best variant highlighted, lower-is-better metrics handled (e.g. refund rate).
- **Verdict first:** a plain-language result plus a 95% confidence-interval plot of conversion lift for each variant. **Conversion significance:** two-sided two-proportion z-test. **Traffic-split (SRM) check:** chi-square test.
- **Market breakdown** for any metric, with the blended total.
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

## Adding data over time
Each row has its own `period_start` and `period_end`, so new data is just more rows for new dates (for example one row per week per variant, market and metric). The same metric may appear once per period; true duplicates (same period) are rejected and overlapping periods are flagged, because combining them would double-count days. Periods are combined with the same rules as markets (see the table above). `public/templates/weekly-example.csv` is a fictional 42-week example you can upload to try the date filter.

## Scalability: adding metrics without a rebuild
The data is long-format (one row per test/variant/market/metric) and is **read at request time**, not at build time.
- Add rows with a new `metric` key and a `value_format` (`integer`, `currency_usd`, `rate`). The new metric is detected, formatted and shown under *Additional* automatically.
- Optional columns: `metric_label`, `higher_is_better`, `aggregation` (`sum`, `ratio:<num>/<den>`, `weighted_mean:<metric>`).
- Data sources: `data/ab-test-data.csv`, or set `DATA_CSV_URL` (https only, e.g. a published Google Sheet CSV, cached 60 s) to update with no redeploy.
- Users can also upload a CSV in the UI ("Add rows" or "Replace"). It is parsed only in the browser. A template is at `/templates/new-metric-template.csv`.

## Structure
```
src/lib/        pure logic (unit-tested)
  csv.ts          parsing + validation + size/row limits
  metrics.ts      metric registry, auto-discovery, aggregation rules
  analysis.ts     segments (market × period), aggregation, lift, z-test, CI, SRM, data checks
  date-range.ts   date presets and range maths
  view-model.ts   table/overview data
  format.ts       number formatting
  load-data.ts    server-only data loading
src/app/(app)/   layout.tsx loads the data once; page.tsx = Dashboard, data/page.tsx = Upload CSV
src/components/ UI (AppShell menu, DataProvider shared state, Dashboard, ComparisonTable, MarketBreakdown, DataPanel, Select, DateRangePicker)
```

## Security
- Strict CSP with no third-party origins, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and no `X-Powered-By`.
- Uploads: `.csv` only, 5 MB / 50,000-row limits, strict numeric/date/key validation, never sent to the server.
- No raw-HTML rendering (React escapes all CSV text). The remote data URL comes from the server env only (no user-controlled fetches / SSRF), uses https only, and has a timeout and a size cap.
