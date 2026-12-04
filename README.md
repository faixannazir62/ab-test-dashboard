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
- **Sample data on first visit, your data in a popup:** the first visit shows the fictional sample data from the brief straight away. The **Upload CSV** button in the page header opens the *Add your test data* popup to upload your own CSV (add to or replace the current data), see the data checks, switch back to the sample or clear the data. The last data used is remembered in that browser and re-validated on every load, so a reload keeps the results; nothing is sent to a server. Up to 5 MB is kept in `localStorage`; anything bigger (or anything that doesn't fit) goes to IndexedDB, with only a small pointer in `localStorage` (`src/lib/storage.ts`). Files are parsed and checked in a Web Worker (`src/lib/csv.worker.ts`), so the page stays responsive, and the popup shows a progress bar while a file is checked and saved; a reload with saved data shows one too. The worker sends rows to the page in a compact form (each distinct text once, numbers in typed arrays; `src/lib/row-transfer.ts`), dates are checked once each rather than on every row, and the over-time chart carries running totals forward instead of re-adding every earlier day. Measured on an 18.7 MB file (129,600 rows) with a 10-variant test on screen: an upload finishes in about 0.35 s (was 0.64 s), with no page freeze over 0.1 s (was 0.19 s). Clearing is remembered too, so a reload stays empty until you add data.
- **Side-by-side variants** for all required metrics: sessions, add to cart, checkout started, conversion rate, AOV, revenue per visitor, upsell take rate, subscription rate (plus purchases/revenue as supporting inputs).
- **Filters:** test, market (All / per market), baseline variant, variant visibility, metric group, metric search. Filters are kept in the URL so a view can be shared.
- **Lift vs baseline** (relative % and absolute difference), best variant highlighted, lower-is-better metrics handled (e.g. refund rate).
- **Result summary (show/hide, open by default):** one section holds the verdict and the decision cards, with a "Hide summary" button; the choice is remembered in the browser. The winner is picked on conversion rate (purchases ÷ sessions), and the headline always names it ("V2-FAQ has a 12.26% higher conversion rate than Control"), so "better" is never ambiguous. Under it sit two boxes, 70 / 30 (stacked on phones, chart first). **The chart** shows conversion rate per variant: **By market** is grouped bars, one bar per variant in each market plus "All markets" (hover or focus a bar for purchases ÷ sessions); **Over time** appears when the data has more than one reporting period (e.g. daily rows) and draws the running conversion rate per variant from the first day, because single days jump around too much to read. Both use the same `computeMetric` as the tables (`src/lib/chart-data.ts`), drawn in plain SVG with no chart library. **About this test** lists the dates, markets, visitors and the traffic-split check. Four cards follow: the recommendation (ship, keep the baseline, or keep testing), the revenue change per 30 days (revenue-per-visitor gap × all visitors in the selected markets, scaled from the test length; an estimate), the 95% range for the conversion change, and how many markets the variant leads in. Below them, "Side effects" lists every other rate or average (new metrics from a CSV appear here automatically) as Better / No change / Watch, and "Market by market" runs the conversion test in each market. The logic lives in `src/lib/goals.ts` and `src/lib/decision.ts`, computed from the same numbers as the table and tested against an independent recount of the CSV. **Variant colours** (`src/lib/variant-colors.ts`): each variant keeps one colour everywhere (chart, legend, a dot in the table headers), set by its place in the test, so filters never repaint it. The first variant (usually Control) is the dashboard ink; green and red are left out because they mean better and worse here. The six hues pass a colour-blindness check (worst neighbouring pair ΔE 11.8, target 8); from the 8th variant the hues repeat as striped bars and dashed lines.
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
Each test covers its `period_start` to `period_end`. If a file has several periods for a test (for example one row per day, week or month), they are combined with the same rules as markets. True duplicates (same period) are rejected and overlapping periods are flagged, because combining them would double-count days.

**Dates filter** (right end of the Filters row): always shown. A test with only one period (like each sample test) can't be split, so only **All dates** works there; the other options are greyed out with the reason. Options: **All dates** (default), **Last 7 / 14 / 21 / 30 days** and a **Custom range** calendar. Presets count back from the last date in the data, and a preset is offered only when the data is longer than it. A range only includes whole periods that lie inside it, so a week or month is never split: with weekly rows "Last 30 days" covers the last 4 weeks (the dates shown say so), and monthly rows offer All dates plus custom ranges of whole months. A range must cover at least 7 days. Anything under 14 days (including a file with only one week of data) is marked "Short range: treat this as an early read. Decide on 2+ weeks." Every section follows the range: verdict, cards, table and market breakdown. The range is kept in the URL (`?range=14d`, or `?range=custom&from=…&to=…`). **Clear filters** (right of the Filters title) resets market, baseline, variants and dates to their defaults and keeps the chosen test; it is greyed out when nothing is changed.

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
src/components/   UI (DataProvider data + browser memory (lib/storage.ts), Dashboard, UploadDialog, ComparisonTable, MarketBreakdown, ResultSection, Select)
```

## Security
- Strict CSP with no third-party origins, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and no `X-Powered-By`.
- Uploads: `.csv` only, 25 MB / 250,000-row limits, strict numeric/date/key validation, never sent to the server.
- No raw-HTML rendering (React escapes all CSV text). The remote data URL comes from the server env only (no user-controlled fetches / SSRF), uses https only, and has a timeout and a size cap.
