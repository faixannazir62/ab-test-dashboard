import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseAbCsv } from "../csv";
import { buildMetricDefinitions, humanize } from "../metrics";
import {
  buildIndex,
  computeMetric,
  listTests,
  periodDays,
  qualityChecks,
  segmentsFor,
  relativeLift,
  sampleRatioMismatch,
  twoProportionZTest,
} from "../analysis";
import { formatLift, formatValue } from "../format";

const csv = readFileSync(path.join(__dirname, "../../../data/ab-test-data.csv"), "utf8");
const parsed = parseAbCsv(csv);
const defs = buildMetricDefinitions(parsed.rows);
const index = buildIndex(parsed.rows);
const defOf = (k: string) => defs.find((d) => d.key === k)!;
const labelOf = (k: string) => defs.find((d) => d.key === k)?.label ?? humanize(k);
const tests = listTests(parsed.rows);
const testOf = (id: string) => tests.find((t) => t.id === id)!;
/** Segment ids for markets over all dates (the default "All dates" view). */
const segs = (test: string, markets: string[]) => segmentsFor(testOf(test), markets);
const calc = (test: string, variant: string, markets: string[], metric: string) =>
  computeMetric(index, test, variant, segs(test, markets), defOf(metric), labelOf).value;

describe("CSV parsing of the sample file", () => {
  it("reads every data row with no errors or warnings", () => {
    // 132 data rows: T001 = 2 variants × 3 markets × 11 metrics, T002 = 3 variants × 2 markets × 11 metrics
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.rows).toHaveLength(66 + 66);
  });

  it("discovers both tests, variants (Control first) and markets", () => {
    const tests = listTests(parsed.rows);
    expect(tests.map((t) => t.id)).toEqual(["T001-EXAMPLE", "T002-EXAMPLE"]);
    expect(tests[0].variants).toEqual(["Control", "V2-FAQ"]);
    expect(tests[0].markets).toEqual(["US", "GB", "CA"]);
    expect(tests[1].variants).toEqual(["Control", "V1-Headline", "V2-Headline"]);
    expect(tests[1].markets).toEqual(["US", "AU"]);
    expect(periodDays(tests[0].periodStart, tests[0].periodEnd)).toBe(21);
    expect(periodDays(tests[1].periodStart, tests[1].periodEnd)).toBe(14);
  });

  it("includes all 8 required metrics and auto-discovers the extra one", () => {
    const required = defs.filter((d) => d.required).map((d) => d.key);
    expect(required).toEqual([
      "sessions",
      "add_to_cart",
      "checkout_started",
      "conversion_rate",
      "aov",
      "revenue_per_visitor",
      "upsell_take_rate",
      "subscription_rate",
    ]);
    const extra = defOf("first_rebill_refund_rate");
    expect(extra.discovered).toBe(true);
    expect(extra.label).toBe("First rebill refund rate");
    expect(extra.higherIsBetter).toBe(false); // refund → lower is better
  });

  it("finds no inconsistencies between reported and recalculated metrics", () => {
    expect(qualityChecks(index, defs).filter((i) => i.severity === "warning")).toEqual([]);
  });
});

describe("single-market values match the CSV exactly", () => {
  it("T001 Control US", () => {
    expect(calc("T001-EXAMPLE", "Control", ["US"], "sessions")).toBe(18400);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "add_to_cart")).toBe(3128);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "checkout_started")).toBe(2208);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "conversion_rate")).toBeCloseTo(0.04, 10);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "aov")).toBeCloseTo(50, 10);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "revenue_per_visitor")).toBeCloseTo(2, 10);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "upsell_take_rate")).toBe(0.28);
    expect(calc("T001-EXAMPLE", "Control", ["US"], "subscription_rate")).toBe(0.41);
  });

  it("T001 V2-FAQ US (recalculated ratios agree with rounded CSV values)", () => {
    expect(calc("T001-EXAMPLE", "V2-FAQ", ["US"], "conversion_rate")).toBeCloseTo(0.045014, 6); // 817 / 18150
    expect(calc("T001-EXAMPLE", "V2-FAQ", ["US"], "aov")).toBeCloseTo(49.0, 10); // 40033 / 817
    expect(calc("T001-EXAMPLE", "V2-FAQ", ["US"], "revenue_per_visitor")).toBeCloseTo(2.2057, 4); // 40033 / 18150
  });

  it("T002 V2-Headline AU", () => {
    expect(calc("T002-EXAMPLE", "V2-Headline", ["AU"], "conversion_rate")).toBeCloseTo(0.025, 10); // 119 / 4760
    expect(calc("T002-EXAMPLE", "V2-Headline", ["AU"], "revenue_per_visitor")).toBeCloseTo(1.25, 10); // 5950 / 4760
  });
});

describe("cross-market aggregation (All markets)", () => {
  const ALL_T1 = ["US", "GB", "CA"];

  it("sums counts", () => {
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "sessions")).toBe(18400 + 9200 + 6100); // 33,700
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "add_to_cart")).toBe(3128 + 1472 + 1037); // 5,637
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "checkout_started")).toBe(2208 + 1012 + 732); // 3,952
    expect(calc("T001-EXAMPLE", "V2-FAQ", ALL_T1, "sessions")).toBe(18150 + 9050 + 6000); // 33,200
  });

  it("recalculates ratio metrics from summed components (never averages rates)", () => {
    // Control: purchases 1302, revenue 64212, sessions 33700
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "conversion_rate")).toBeCloseTo(1302 / 33700, 12);
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "aov")).toBeCloseTo(64212 / 1302, 12);
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "revenue_per_visitor")).toBeCloseTo(64212 / 33700, 12);
    // V2-FAQ: purchases 1440, revenue 70207, sessions 33200
    expect(calc("T001-EXAMPLE", "V2-FAQ", ALL_T1, "conversion_rate")).toBeCloseTo(1440 / 33200, 12);
    expect(calc("T001-EXAMPLE", "V2-FAQ", ALL_T1, "aov")).toBeCloseTo(70207 / 1440, 12);
    expect(calc("T001-EXAMPLE", "V2-FAQ", ALL_T1, "revenue_per_visitor")).toBeCloseTo(70207 / 33200, 12);
  });

  it("weights per-order rates by purchases", () => {
    const upsell = (0.28 * 736 + 0.25 * 322 + 0.26 * 244) / (736 + 322 + 244);
    const subs = (0.41 * 736 + 0.38 * 322 + 0.4 * 244) / 1302;
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "upsell_take_rate")).toBeCloseTo(upsell, 12);
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "subscription_rate")).toBeCloseTo(subs, 12);
  });

  it("weights an auto-discovered rate by sessions", () => {
    const refund = (0.12 * 18400 + 0.14 * 9200 + 0.13 * 6100) / 33700;
    expect(calc("T001-EXAMPLE", "Control", ALL_T1, "first_rebill_refund_rate")).toBeCloseTo(refund, 12);
  });

  it("handles a market subset", () => {
    expect(calc("T001-EXAMPLE", "Control", ["US", "CA"], "conversion_rate")).toBeCloseTo((736 + 244) / (18400 + 6100), 12);
  });
});

describe("lift and statistics", () => {
  it("computes relative lift", () => {
    expect(relativeLift(0.045, 0.04)).toBeCloseTo(0.125, 12);
    expect(relativeLift(1, 0)).toBeNull();
    expect(formatLift(0.125)).toBe("+12.50%");
    expect(formatLift(-0.05)).toBe("−5.00%");
  });

  it("two-proportion z-test matches a known value", () => {
    // T001 US: 736/18400 vs 817/18150 → z ≈ 2.37, p ≈ 0.018
    const r = twoProportionZTest(736, 18400, 817, 18150)!;
    expect(r.z).toBeCloseTo(2.37, 1);
    expect(r.pValue).toBeGreaterThan(0.015);
    expect(r.pValue).toBeLessThan(0.021);
    expect(r.significant).toBe(true);
  });

  it("sample-ratio-mismatch check", () => {
    // 2 groups: χ² = 2·(250²/33450) ≈ 3.737, df 1 → p ≈ 0.0532
    const r = sampleRatioMismatch([33700, 33200])!;
    expect(r.chiSquare).toBeCloseTo(3.7369, 3);
    expect(r.pValue).toBeCloseTo(0.0532, 3);
    expect(r.mismatch).toBe(false);
    expect(sampleRatioMismatch([10000, 8000])!.mismatch).toBe(true);
  });
});

describe("formatting", () => {
  it("formats by value_format", () => {
    expect(formatValue(33700, "integer")).toBe("33,700");
    expect(formatValue(49.318, "currency_usd")).toBe("$49.32");
    expect(formatValue(0.038635, "rate")).toBe("3.86%");
    expect(formatValue(null, "rate")).toBe("—");
  });
});

describe("scalability: new metrics via CSV rows only", () => {
  const extra = `${csv.trimEnd()}
X,T001-EXAMPLE,T,Control,US,2026-10-01,2026-10-21,bounce_rate,0.55,rate,new
X,T001-EXAMPLE,T,V2-FAQ,US,2026-10-01,2026-10-21,bounce_rate,0.50,rate,new
`;

  it("shows a brand-new metric without code changes", () => {
    const p = parseAbCsv(extra);
    const d = buildMetricDefinitions(p.rows);
    const bounce = d.find((x) => x.key === "bounce_rate")!;
    expect(bounce).toBeDefined();
    expect(bounce.label).toBe("Bounce rate");
    expect(bounce.higherIsBetter).toBe(false);
  });

  it("honours optional metric_label / aggregation / higher_is_better columns", () => {
    const text = [
      "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format,metric_label,aggregation,higher_is_better",
      "T9,Test,Control,US,2026-01-01,2026-01-07,orders,10,integer,,,",
      "T9,Test,Control,US,2026-01-01,2026-01-07,returns,2,integer,,,",
      "T9,Test,Control,US,2026-01-01,2026-01-07,return_rate,0.2,rate,Return rate (orders),ratio:returns/orders,false",
      "T9,Test,Control,GB,2026-01-01,2026-01-07,orders,30,integer,,,",
      "T9,Test,Control,GB,2026-01-01,2026-01-07,returns,3,integer,,,",
      "T9,Test,Control,GB,2026-01-01,2026-01-07,return_rate,0.1,rate,Return rate (orders),ratio:returns/orders,false",
    ].join("\n");
    const p = parseAbCsv(text);
    expect(p.errors).toEqual([]);
    const d = buildMetricDefinitions(p.rows);
    const def = d.find((x) => x.key === "return_rate")!;
    expect(def.label).toBe("Return rate (orders)");
    expect(def.higherIsBetter).toBe(false);
    const t9 = listTests(p.rows)[0];
    const v = computeMetric(buildIndex(p.rows), "T9", "Control", segmentsFor(t9, ["US", "GB"]), def, humanize).value;
    expect(v).toBeCloseTo(5 / 40, 12);
  });
});

describe("validation and security limits", () => {
  const header = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";

  it("rejects missing columns", () => {
    expect(parseAbCsv("a,b,c\n1,2,3").errors[0].message).toMatch(/Missing required column/);
  });

  it("rejects non-numeric values, bad dates, bad metric keys and duplicates", () => {
    const p = parseAbCsv(
      [
        header,
        "T,T,Control,US,2026-01-01,2026-01-02,sessions,1000,integer",
        "T,T,Control,US,2026-01-01,2026-01-02,sessions,1000,integer",
        "T,T,Control,US,2026-01-01,2026-01-02,revenue,$1,000,currency_usd",
        "T,T,Control,US,2026-02-30,2026-01-02,aov,1,currency_usd",
        "T,T,Control,US,2026-01-01,2026-01-02,<script>,1,integer",
        "T,T,Control,US,2026-01-01,2026-01-02,cr,=1+1,rate",
      ].join("\n"),
    );
    expect(p.rows).toHaveLength(1);
    expect(p.errors).toHaveLength(5);
  });

  it("warns about out-of-range rates and unknown formats", () => {
    const p = parseAbCsv([header, "T,T,Control,US,2026-01-01,2026-01-02,cr,4.5,rate", "T,T,Control,US,2026-01-01,2026-01-02,x,1,weird"].join("\n"));
    expect(p.rows).toHaveLength(2);
    expect(p.warnings.map((w) => w.message).join(" ")).toMatch(/outside 0–1/);
    expect(p.warnings.map((w) => w.message).join(" ")).toMatch(/Unknown value_format/);
  });
});

describe("view model (what the table shows)", () => {
  it("T001 all markets: lifts, best variant, significance", async () => {
    const { buildComparison } = await import("../view-model");
    const c = buildComparison(index, "T001-EXAMPLE", segs("T001-EXAMPLE", ["US", "GB", "CA"]), ["Control", "V2-FAQ"], "Control", defs, labelOf);
    const cr = c.rows.find((r) => r.def.key === "conversion_rate")!;
    const v2 = cr.cells[1];
    const expected = 1440 / 33200 / (1302 / 33700) - 1;
    expect(v2.lift).toBeCloseTo(expected, 12);
    expect(v2.isBest).toBe(true);
    expect(v2.significance?.significant).toBe(true);
    const refund = c.rows.find((r) => r.def.key === "first_rebill_refund_rate")!;
    expect(refund.cells[1].isBest).toBe(true); // lower refund rate wins
    expect(c.sessionsByVariant).toEqual({ Control: 33700, "V2-FAQ": 33200 });
    expect(c.srm?.mismatch).toBe(false);
  });
});

describe("conversion lift confidence interval", () => {
  it("matches a hand calculation and agrees with the z-test", async () => {
    const { liftConfidenceInterval } = await import("../analysis");
    // T001 all markets: Control 1302/33700, V2-FAQ 1440/33200
    const p1 = 1302 / 33700, p2 = 1440 / 33200;
    const se = Math.sqrt((p1 * (1 - p1)) / 33700 + (p2 * (1 - p2)) / 33200);
    const ci = liftConfidenceInterval(1302, 33700, 1440, 33200)!;
    expect(ci.lift).toBeCloseTo(p2 / p1 - 1, 12);
    expect(ci.low).toBeCloseTo((p2 - p1 - 1.959964 * se) / p1, 12);
    expect(ci.high).toBeCloseTo((p2 - p1 + 1.959964 * se) / p1, 12);
    expect(ci.low).toBeGreaterThan(0); // significant → interval excludes zero

    // T002 all markets: V2-Headline is significantly worse → interval entirely below zero
    const v2 = liftConfidenceInterval(441 + 144, 12600 + 4800, 389 + 119, 12540 + 4760)!;
    expect(v2.high).toBeLessThan(0);
    // T001 GB only: not significant → interval crosses zero
    const gb = liftConfidenceInterval(322, 9200, 353, 9050)!;
    expect(gb.low).toBeLessThan(0);
    expect(gb.high).toBeGreaterThan(0);
  });

  it("interval and z-test verdicts agree for every test, market and variant", async () => {
    const { buildComparison } = await import("../view-model");
    for (const t of listTests(parsed.rows)) {
      for (const ms of [t.markets, ...t.markets.map((m) => [m])]) {
        const c = buildComparison(index, t.id, segs(t.id, ms), t.variants, t.variants[0], defs, labelOf);
        for (const cell of c.rows.find((r) => r.def.key === "conversion_rate")!.cells.slice(1)) {
          const excludesZero = cell.interval!.low > 0 || cell.interval!.high < 0;
          expect(excludesZero).toBe(cell.significance!.significant);
        }
      }
    }
  });
});

describe("multi-period data (several periods in one file are combined)", () => {
  const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
  const row = (v: string, m: string, s: string, e: string, metric: string, value: number, f = "integer") =>
    `W1,Weekly test,${v},${m},${s},${e},${metric},${value},${f}`;
  // Two weekly periods; week 2 has much better conversion for B.
  const weekly = [
    H,
    row("Control", "US", "2026-11-01", "2026-11-07", "sessions", 1000),
    row("Control", "US", "2026-11-01", "2026-11-07", "purchases", 40),
    row("Control", "US", "2026-11-01", "2026-11-07", "revenue", 2000, "currency_usd"),
    row("Control", "US", "2026-11-01", "2026-11-07", "upsell_take_rate", 0.2, "rate"),
    row("Control", "US", "2026-11-08", "2026-11-14", "sessions", 3000),
    row("Control", "US", "2026-11-08", "2026-11-14", "purchases", 90),
    row("Control", "US", "2026-11-08", "2026-11-14", "revenue", 4500, "currency_usd"),
    row("Control", "US", "2026-11-08", "2026-11-14", "upsell_take_rate", 0.3, "rate"),
    row("B", "US", "2026-11-01", "2026-11-07", "sessions", 1000),
    row("B", "US", "2026-11-01", "2026-11-07", "purchases", 50),
    row("B", "US", "2026-11-08", "2026-11-14", "sessions", 3000),
    row("B", "US", "2026-11-08", "2026-11-14", "purchases", 150),
  ].join("\n");

  it("accepts the same metric once per period and lists both periods", () => {
    const p = parseAbCsv(weekly);
    expect(p.errors).toEqual([]);
    expect(p.warnings).toEqual([]);
    const t = listTests(p.rows)[0];
    expect(t.periodStart).toBe("2026-11-01");
    expect(t.periodEnd).toBe("2026-11-14");
    expect(t.segments.map((s) => s.start)).toEqual(["2026-11-01", "2026-11-08"]);
  });

  it("combines periods with the same rules as markets", () => {
    const p = parseAbCsv(weekly);
    const idx = buildIndex(p.rows);
    const t = listTests(p.rows)[0];
    const def = defOf; // registry definitions (conversion rate, AOV) apply even when only the inputs are in the file
    const all = segmentsFor(t, ["US"]);
    expect(all).toHaveLength(2);
    const val = (v: string, k: string, s: string[]) => computeMetric(idx, "W1", v, s, def(k), humanize).value;
    expect(val("Control", "sessions", all)).toBe(4000);
    expect(val("Control", "conversion_rate", all)).toBeCloseTo(130 / 4000, 12); // not the mean of 4% and 3%
    expect(val("Control", "aov", all)).toBeCloseTo(6500 / 130, 12);
    expect(val("Control", "upsell_take_rate", all)).toBeCloseTo((0.2 * 40 + 0.3 * 90) / 130, 12);
    expect(val("B", "conversion_rate", all)).toBeCloseTo(200 / 4000, 12);
  });

  it("still rejects a true duplicate (same period) and reversed dates", () => {
    const p = parseAbCsv([weekly, row("Control", "US", "2026-11-01", "2026-11-07", "sessions", 999), row("B", "GB", "2026-11-09", "2026-11-02", "sessions", 1)].join("\n"));
    expect(p.errors).toHaveLength(2);
    expect(p.errors[0].message).toMatch(/Duplicate/);
    expect(p.errors[1].message).toMatch(/after period_end/);
  });

  it("warns when periods overlap, because totals would double-count", () => {
    const p = parseAbCsv([weekly, row("B", "US", "2026-11-05", "2026-11-09", "revenue", 10, "currency_usd"), row("B", "US", "2026-11-09", "2026-11-12", "revenue", 10, "currency_usd")].join("\n"));
    expect(p.warnings.some((w) => /overlaps/.test(w.message))).toBe(true);
  });
});

describe("chart data", () => {
  /** Independent total straight from the CSV text, not through the app's aggregation. */
  const rawSum = (test: string, variant: string, metric: string) =>
    csv
      .split("\n")
      .slice(1)
      .map((l) => l.split(","))
      .filter((c) => c[1] === test && c[3] === variant && c[7] === metric)
      .reduce((s, c) => s + Number(c[8]), 0);

  it("funnel shares match counts summed from the CSV", async () => {
    const { buildComparison, funnelSteps } = await import("../view-model");
    const c = buildComparison(index, "T001-EXAMPLE", segs("T001-EXAMPLE", ["US", "GB", "CA"]), ["Control", "V2-FAQ"], "Control", defs, labelOf);
    const steps = funnelSteps(c);
    expect(steps.map((s) => s.key)).toEqual(["add_to_cart", "checkout_started", "purchases"]);
    for (const v of ["Control", "V2-FAQ"]) {
      const sessions = rawSum("T001-EXAMPLE", v, "sessions");
      const cart = rawSum("T001-EXAMPLE", v, "add_to_cart");
      const checkout = rawSum("T001-EXAMPLE", v, "checkout_started");
      const purchases = rawSum("T001-EXAMPLE", v, "purchases");
      const val = (k: string) => steps.find((s) => s.key === k)!.values.find((x) => x.variant === v)!;
      expect(val("add_to_cart").count).toBe(cart);
      expect(val("add_to_cart").shareOfSessions).toBeCloseTo(cart / sessions, 12);
      expect(val("add_to_cart").fromPrevious).toBeCloseTo(cart / sessions, 12);
      expect(val("checkout_started").fromPrevious).toBeCloseTo(checkout / cart, 12);
      expect(val("purchases").shareOfSessions).toBeCloseTo(purchases / sessions, 12); // = conversion rate
      expect(val("purchases").fromPrevious).toBeCloseTo(purchases / checkout, 12);
    }
    expect(rawSum("T001-EXAMPLE", "Control", "purchases") / rawSum("T001-EXAMPLE", "Control", "sessions")).toBeCloseTo(1302 / 33700, 12);
  });

  it("funnel is empty without sessions or with fewer than two steps", async () => {
    const { buildComparison, funnelSteps } = await import("../view-model");
    const p = parseAbCsv(["test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format", "T,T,A,US,2026-01-01,2026-01-02,sessions,100,integer", "T,T,A,US,2026-01-01,2026-01-02,purchases,5,integer"].join("\n"));
    const d = buildMetricDefinitions(p.rows);
    const t = listTests(p.rows)[0];
    const c = buildComparison(buildIndex(p.rows), "T", segmentsFor(t, ["US"]), ["A"], "A", d, humanize);
    expect(funnelSteps(c)).toEqual([]);
  });

  it("lift chart leaves out totals and keeps rates and averages", async () => {
    const { buildComparison, liftRows } = await import("../view-model");
    const c = buildComparison(index, "T001-EXAMPLE", segs("T001-EXAMPLE", ["US", "GB", "CA"]), ["Control", "V2-FAQ"], "Control", defs, labelOf);
    const keys = liftRows(c).map((r) => r.def.key);
    expect(keys).toContain("conversion_rate");
    expect(keys).toContain("aov");
    expect(keys).toContain("revenue_per_visitor");
    expect(keys).not.toContain("sessions");
    expect(keys).not.toContain("revenue");
  });
});

describe("built-in ratios from their inputs only", () => {
  it("adds conversion rate, AOV and revenue per visitor when the file has only counts", () => {
    const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
    const r = (v: string, m: string, val: number, f = "integer") => `T,T,${v},US,2026-01-01,2026-01-07,${m},${val},${f}`;
    const p = parseAbCsv([H, r("A", "sessions", 1000), r("A", "purchases", 40), r("A", "revenue", 2000, "currency_usd")].join("\n"));
    const d = buildMetricDefinitions(p.rows);
    const t = listTests(p.rows)[0];
    const val = (k: string) => computeMetric(buildIndex(p.rows), "T", "A", segmentsFor(t, ["US"]), d.find((x) => x.key === k)!, humanize).value;
    expect(d.find((x) => x.key === "conversion_rate")?.format).toBe("rate");
    expect(d.find((x) => x.key === "aov")?.format).toBe("currency_usd");
    expect(d.find((x) => x.key === "revenue_per_visitor")?.format).toBe("currency_usd");
    expect(val("conversion_rate")).toBeCloseTo(0.04, 12);
    expect(val("aov")).toBeCloseTo(50, 12);
    expect(val("revenue_per_visitor")).toBeCloseTo(2, 12);
    expect(qualityChecks(buildIndex(p.rows), d).filter((q) => q.severity === "warning")).toEqual([]);
  });
});
