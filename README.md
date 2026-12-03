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
- **Sample data on first visit, your data in a popup:** the first visit shows the fictional sample data from the brief straight away. The **Upload CSV** button in the filter row opens the *Add your test data* popup to upload your own CSV (add to or replace the current data), see the data checks, switch back to the sample or clear the data. The last data used is remembered in that browser (`localStorage`, re-validated on every load), so a reload keeps the results; nothing is sent to a server. Clearing is remembered too, so a reload stays empty until you add data.
- **Side-by-side variants** for all required metrics: sessions, add to cart, checkout started, conversion rate, AOV, revenue per visitor, upsell take rate, subscription rate (plus purchases/revenue as supporting inputs).
- **Filters:** test, market (All / per market), baseline variant, variant visibility, metric group, metric search. Filters are kept in the URL so a view can be shared.
- **Lift vs baseline** (relative % and absolute difference), best variant highlighted, lower-is-better metrics handled (e.g. refund rate).
- **Test result (show/hide, open by default):** one section holds the verdict and the decision cards, with a "Hide result" button; the choice is remembered in the browser. The result is judged on conversion rate (purchases ÷ sessions), and the headline always names it ("V2-FAQ has a 12.26% higher conversion rate than Control"), with the real rates and the change in percentage points on the next line, so "better" is never ambiguous. Four cards follow: the recommendation (ship, keep the baseline, or keep testing), the revenue change per 30 days (revenue-per-visitor gap × all visitors in the selected markets, scaled from the test length; an estimate), the 95% range for the conversion change, and how many markets the variant leads in. Below them, "Side effects" lists every other rate or average (new metrics from a CSV appear here automatically) as Better / No change / Watch, and "Market by market" runs the conversion test in each market. The logic lives in `src/lib/goals.ts` and `src/lib/decision.ts`, computed from the same numbers as the table and tested against an independent recount of the CSV. There is no chart over time: each test in the sample has a single reporting period, so a trend line would show one point.
- **Explanations on hover, focus or tap:** an (i) beside each metric gives its definition, how markets combine, its direction and colour meaning; every value shows its exact calculation (e.g. "Purchases ÷ Sessions = 1,440 ÷ 33,200") and change vs the baseline. Each decision card and panel has an (i) with its formula, the numbers behind it and what its colours mean. Tooltips work with a mouse, the keyboard (Escape closes) and touch, and are never clipped by scrolling tables.
- **Verdict first:** a plain-language result for conversion rate. **Conversion significance:** two-sided two-proportion z-test at 95%. **Traffic-split (SRM) check:** chi-square test against an equal split, shown as "Traffic split is even / uneven".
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
src/components/   UI (DataProvider data + browser memory, Dashboard, UploadDialog, ComparisonTable, MarketBreakdown, ResultSection, Select)
```

## Security
- Strict CSP with no third-party origins, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and no `X-Powered-By`.
- Uploads: `.csv` only, 5 MB / 50,000-row limits, strict numeric/date/key validation, never sent to the server.
- No raw-HTML rendering (React escapes all CSV text). The remote data URL comes from the server env only (no user-controlled fetches / SSRF), uses https only, and has a timeout and a size cap.
