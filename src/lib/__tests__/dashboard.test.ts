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
import { conversionByMarket, conversionOverTime } from "../chart-data";
import { variantStyle, variantStyles } from "../variant-colors";
import { packRows, unpackRows } from "../row-transfer";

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
  it("writes p-values as readable text", async () => {
    const { formatP } = await import("../format");
    expect(formatP(0.0129)).toBe("p = 0.013");
    expect(formatP(0.0004)).toBe("p < 0.001");
  });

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

describe("decision summary", () => {
  /** Independent total straight from the CSV text, not through the app's aggregation. */
  const rawSum = (test: string, variant: string, metric: string, market?: string) =>
    csv
      .split("\n")
      .slice(1)
      .map((l) => l.split(","))
      .filter((c) => c[1] === test && c[3] === variant && c[7] === metric && (!market || c[4] === market))
      .reduce((s, c) => s + Number(c[8]), 0);

  const decide = async (test: string, markets: string[], baseline: string) => {
    const { buildComparison } = await import("../view-model");
    const { buildDecision } = await import("../decision");
    const t = testOf(test);
    const sg = segs(test, markets);
    const c = buildComparison(index, test, sg, t.variants, baseline, defs, labelOf);
    return buildDecision(index, test, t.variants, sg, c, baseline, defs, labelOf)!;
  };

  it("T001: ship V2-FAQ, with revenue impact recounted from the raw CSV", async () => {
    const d = await decide("T001-EXAMPLE", ["US", "GB", "CA"], "Control");
    expect(d.status).toBe("ship");
    expect(d.challenger).toBe("V2-FAQ");
    const rpv = (v: string) => rawSum("T001-EXAMPLE", v, "revenue") / rawSum("T001-EXAMPLE", v, "sessions");
    const visitors = rawSum("T001-EXAMPLE", "Control", "sessions") + rawSum("T001-EXAMPLE", "V2-FAQ", "sessions");
    expect(d.revenue!.sessions).toBe(visitors);
    expect(d.revenue!.days).toBe(21);
    expect(d.revenue!.duringTest).toBeCloseTo((rpv("V2-FAQ") - rpv("Control")) * visitors, 6); // ≈ $14,000
    expect(d.revenue!.per30Days).toBeCloseTo(((rpv("V2-FAQ") - rpv("Control")) * visitors * 30) / 21, 6); // ≈ $20,000
    expect(d.interval!.low).toBeCloseTo(0.044848, 5);
    expect(d.interval!.high).toBeCloseTo(0.200447, 5);
  });

  it("T001: each market gets its own conversion test", async () => {
    const d = await decide("T001-EXAMPLE", ["US", "GB", "CA"], "Control");
    const m = (k: string) => d.markets.find((x) => x.market === k)!;
    const cr = (v: string, mk: string) => rawSum("T001-EXAMPLE", v, "purchases", mk) / rawSum("T001-EXAMPLE", v, "sessions", mk);
    expect(d.markets).toHaveLength(3);
    for (const mk of ["US", "GB", "CA"]) expect(m(mk).lift).toBeCloseTo(cr("V2-FAQ", mk) / cr("Control", mk) - 1, 12);
    expect(m("US").outcome).toBe("better");
    expect(m("US").pValue).toBeCloseTo(0.0175, 3);
    expect(m("GB").outcome).toBe("unclear");
    expect(m("CA").outcome).toBe("unclear");
  });

  it("side effects list every other rate or average, never totals or the headline metrics", async () => {
    const d = await decide("T001-EXAMPLE", ["US", "GB", "CA"], "Control");
    const keys = d.sideEffects.map((s) => s.def.key);
    const expected = defs.filter((x) => x.aggregation.kind !== "sum" && !["conversion_rate", "revenue_per_visitor"].includes(x.key)).map((x) => x.key);
    expect(keys).toEqual(expected);
    expect(keys).toContain("aov");
    expect(keys).not.toContain("sessions");
    const aov = (v: string) => rawSum("T001-EXAMPLE", v, "revenue") / rawSum("T001-EXAMPLE", v, "purchases");
    const s = d.sideEffects.find((x) => x.def.key === "aov")!;
    expect(s.lift).toBeCloseTo(aov("V2-FAQ") / aov("Control") - 1, 12);
    expect(s.direction).toBe("worse"); // AOV dipped 1.14%
  });

  it("T002 against V1-Headline: keep the baseline when every challenger is significantly worse", async () => {
    const d = await decide("T002-EXAMPLE", ["US", "AU"], "V1-Headline");
    expect(d.status).toBe("keep");
    expect(d.challenger).toBe("Control"); // the closest challenger
    expect(d.revenue!.days).toBe(14);
    expect(d.revenue!.per30Days).toBeCloseTo(-30679.58, 1);
  });

  it("T002 against Control: ship the significant winner", async () => {
    const d = await decide("T002-EXAMPLE", ["US", "AU"], "Control");
    expect(d.status).toBe("ship");
    expect(d.challenger).toBe("V1-Headline");
  });

  it("keep testing when the lead could be chance (GB only)", async () => {
    const d = await decide("T001-EXAMPLE", ["GB"], "Control");
    expect(d.status).toBe("unclear");
    expect(d.challenger).toBe("V2-FAQ");
    expect(d.interval!.low).toBeLessThan(0);
  });
});

describe("metrics only some tests report", () => {
  it("are offered only for the tests that have values for them", async () => {
    const { metricsWithData } = await import("../view-model");
    const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
    const r = (t: string, v: string, m: string, val: number, f = "integer") => `${t},${t},${v},US,2026-01-01,2026-01-07,${m},${val},${f}`;
    const p = parseAbCsv(
      [H, r("A", "C", "sessions", 1000), r("A", "V", "sessions", 990), r("A", "C", "chargeback_rate", 0.006, "rate"), r("A", "V", "chargeback_rate", 0.005, "rate"),
        r("B", "C", "sessions", 800), r("B", "V", "sessions", 810)].join("\n"),
    );
    const d = buildMetricDefinitions(p.rows);
    const idx = buildIndex(p.rows);
    const keysFor = (id: string) => {
      const t = listTests(p.rows).find((x) => x.id === id)!;
      return metricsWithData(idx, id, t.variants, t.segments.map((s) => s.id), d, humanize).map((x) => x.key);
    };
    expect(d.map((x) => x.key)).toContain("chargeback_rate"); // the file has it…
    expect(keysFor("A")).toContain("chargeback_rate"); // …test A reports it…
    expect(keysFor("B")).not.toContain("chargeback_rate"); // …test B doesn't, so no row of dashes
    expect(keysFor("B")).toContain("sessions");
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

describe("verdict (judged on conversion rate)", () => {
  it("the verdict's rates and significance match the table's conversion rate row", async () => {
    const { goalCells, CONVERSION } = await import("../goals");
    const { buildComparison } = await import("../view-model");
    const t = testOf("T002-EXAMPLE");
    const sg = segs(t.id, t.markets);
    const cells = goalCells(index, t.id, t.variants, sg, "Control", CONVERSION, defs, labelOf);
    const row = buildComparison(index, t.id, sg, t.variants, "Control", defs, labelOf).rows.find((r) => r.def.key === "conversion_rate")!;
    for (const c of row.cells) {
      const g = cells.find((x) => x.variant === c.variant)!;
      expect(g.value).toBeCloseTo(c.value!, 12);
      if (!c.isBaseline) expect(g.significance!.pValue).toBeCloseTo(c.significance!.pValue, 12);
    }
  });

  it("the headline names the metric and the rates line shows the real numbers", async () => {
    const { buildVerdict, goalCells, CONVERSION } = await import("../goals");
    const t = testOf("T001-EXAMPLE");
    const v = buildVerdict(goalCells(index, t.id, t.variants, segs(t.id, t.markets), "Control", CONVERSION, defs, labelOf), "Control", CONVERSION);
    expect(v.headline).toBe("V2-FAQ has a 12.26% higher conversion rate than Control.");
    expect(v.rates).toBe("Conversion rate: Control 3.86%, V2-FAQ 4.34% (+0.47 pp).");
    expect(v.detail).toBe("The difference is statistically significant at 95% confidence.");
  });

  it("names winners and losers together when a test has several variants", async () => {
    const { buildVerdict, goalCells, CONVERSION } = await import("../goals");
    const t = testOf("T002-EXAMPLE");
    const v = buildVerdict(goalCells(index, t.id, t.variants, segs(t.id, t.markets), "Control", CONVERSION, defs, labelOf), "Control", CONVERSION);
    expect(v.headline).toBe("V1-Headline has a 14.82% higher conversion rate than Control, while V2-Headline has a 12.66% lower conversion rate than Control.");
    expect(v.detail).toBe("Each difference is statistically significant at 95% confidence.");
  });
});

describe("date filter (whole reporting periods only)", () => {
  const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
  /** One row per variant per period: sessions and purchases. */
  const build = (periods: Array<[string, string]>) => {
    const lines = [H];
    periods.forEach(([a, b], i) => {
      for (const v of ["Control", "B"]) {
        lines.push(`T,T,${v},US,${a},${b},sessions,${1000 + i},integer`, `T,T,${v},US,${a},${b},purchases,${40 + i + (v === "B" ? 5 : 0)},integer`);
      }
    });
    const p = parseAbCsv(lines.join("\n"));
    return { rows: p.rows, test: listTests(p.rows)[0] };
  };
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const days = (start: string, n: number, len: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = new Date(`${start}T00:00:00Z`);
      a.setUTCDate(a.getUTCDate() + i * len);
      const b = new Date(a);
      b.setUTCDate(b.getUTCDate() + len - 1);
      return [iso(a), iso(b)] as [string, string];
    });

  it("is hidden for the sample data, which has one period per test", async () => {
    const { hasSeveralPeriods } = await import("../date-range");
    for (const t of tests) expect(hasSeveralPeriods(t)).toBe(false);
  });

  it("daily data for 90 days offers every preset, ending on the last date", async () => {
    const { availablePresets, coveredRange, presetRange, rangeDays } = await import("../date-range");
    const { test } = build(days("2026-01-01", 90, 1));
    expect(availablePresets(test)).toEqual(["7d", "14d", "21d", "30d"]);
    const c = coveredRange(test, presetRange("7d", { from: test.periodStart, to: test.periodEnd }))!;
    expect(c).toEqual({ from: "2026-03-25", to: "2026-03-31" });
    expect(rangeDays(c)).toBe(7);
  });

  it("weekly data snaps to whole weeks: 30 days covers the last 4 weeks", async () => {
    const { availablePresets, coveredRange, presetRange, rangeDays } = await import("../date-range");
    const { test } = build(days("2026-01-05", 12, 7)); // 12 weeks
    expect(availablePresets(test)).toEqual(["7d", "14d", "21d", "30d"]);
    const c = coveredRange(test, presetRange("30d", { from: test.periodStart, to: test.periodEnd }))!;
    expect(rangeDays(c)).toBe(28);
    expect(c.to).toBe(test.periodEnd);
  });

  it("presets as long as the data are not offered (a 21-day file shows 7 and 14 only)", async () => {
    const { availablePresets } = await import("../date-range");
    const { test } = build(days("2026-01-01", 3, 7));
    expect(availablePresets(test)).toEqual(["7d", "14d"]);
  });

  it("monthly data offers no day presets (no whole month fits), only All dates and a custom range of whole months", async () => {
    const { availablePresets, coveredRange } = await import("../date-range");
    const { test } = build([["2026-01-01", "2026-01-31"], ["2026-02-01", "2026-02-28"], ["2026-03-01", "2026-03-31"]]);
    expect(availablePresets(test)).toEqual([]);
    expect(coveredRange(test, { from: "2026-02-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-03-31" });
  });

  it("a range only combines the periods inside it, and the numbers follow", async () => {
    const { coveredRange, segmentsInRange } = await import("../date-range");
    const { rows, test } = build(days("2026-01-05", 4, 7));
    const idx = buildIndex(rows);
    const d = buildMetricDefinitions(rows);
    const r = { from: "2026-01-12", to: "2026-01-25" }; // weeks 2 and 3
    expect(coveredRange(test, r)).toEqual(r);
    const ids = segmentsInRange(test, r).map((s) => s.id);
    expect(ids).toHaveLength(2);
    const sessions = computeMetric(idx, "T", "Control", ids, d.find((x) => x.key === "sessions")!, humanize).value;
    expect(sessions).toBe(1001 + 1002);
    const cr = computeMetric(idx, "T", "B", ids, d.find((x) => x.key === "conversion_rate")!, humanize).value;
    expect(cr).toBeCloseTo((46 + 47) / (1001 + 1002), 12);
    // Dates that split a week leave that week out.
    expect(coveredRange(test, { from: "2026-01-14", to: "2026-01-25" })).toEqual({ from: "2026-01-19", to: "2026-01-25" });
  });
});

describe("big uploads", () => {
  it("rows sent from the background worker in compact form come back identical", () => {
    const extra = parseAbCsv(
      "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format,metric_label,aggregation,higher_is_better\n" +
        "X1,X,Control,US,2026-11-01,2026-11-07,refund_rate,0.02,rate,Refund rate,weighted_mean:sessions,false\n" +
        "X1,X,B,US,2026-11-01,2026-11-07,bounce_rate,0.4,rate,,,yes",
    ).rows;
    const rows = [...parsed.rows, ...extra];
    const back = unpackRows(structuredClone(packRows(rows).packed));
    expect(back).toEqual(rows);
    expect(back.map((r) => Object.keys(r).join())).toEqual(rows.map((r) => Object.keys(r).join()));
    expect(back.at(-2)!.higherIsBetter).toBe(false);
    expect(back.at(-1)!.higherIsBetter).toBe(true);
    expect(back[0].metricLabel).toBeUndefined();
  });

  it("allows 25 MB files and reports progress while checking rows", async () => {
    const { MAX_FILE_BYTES, MAX_ROWS } = await import("../csv");
    expect(MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    expect(MAX_ROWS).toBeGreaterThanOrEqual(200_000);
    const lines = ["test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format"];
    for (let i = 0; i < 25_000; i++) lines.push(`T,T,V${i % 2},US,2026-10-01,2026-10-01,m${i},1,integer`);
    const seen: Array<[number, number]> = [];
    const p = parseAbCsv(lines.join("\n"), (done, total) => seen.push([done, total]));
    expect(p.rows.length).toBe(25_000);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.at(-1)).toEqual([25_000, 25_000]);
    expect(seen.every(([d, t], i) => d <= t && (i === 0 || d >= seen[i - 1][0]))).toBe(true);
  });

  it("data checks stay fast on a large file (built once per test, not per segment)", () => {
    const lines = ["test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format"];
    // 10 variants × 6 markets × 90 days × 4 metrics = 21,600 rows, 5,400 segments (took ~3 s before the fix).
    for (const v of ["Control", "B", "C", "D", "E", "F", "G", "H", "I", "J"]) for (const m of ["US", "GB", "CA", "AU", "DE", "FR"]) for (let d = 1; d <= 90; d++) {
      const day = `2026-${d <= 31 ? "10" : d <= 61 ? "11" : "12"}-${String(d <= 31 ? d : d <= 61 ? d - 31 : d - 61).padStart(2, "0")}`;
      lines.push(`T,T,${v},${m},${day},${day},sessions,1000,integer`, `T,T,${v},${m},${day},${day},purchases,40,integer`);
      lines.push(`T,T,${v},${m},${day},${day},add_to_cart,150,integer`, `T,T,${v},${m},${day},${day},checkout_started,90,integer`);
    }
    const p = parseAbCsv(lines.join("\n"));
    expect(p.errors).toEqual([]);
    const d = buildMetricDefinitions(p.rows);
    const start = performance.now();
    const issues = qualityChecks(buildIndex(p.rows), d);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(issues.filter((q) => q.severity === "warning")).toEqual([]);
  });
});

describe("saving data in the browser (localStorage up to 5 MB, IndexedDB above)", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  const g = globalThis as unknown as { window?: unknown };

  it("keeps a small upload in localStorage and reads it back", async () => {
    const { writeStored, readStored } = await import("../storage");
    const ls = mem();
    g.window = { localStorage: ls };
    try {
      const v = { base: "none" as const, uploads: [{ name: "a.csv", mode: "replace" as const, text: "x".repeat(1000) }] };
      expect(await writeStored(v)).toBe("localStorage");
      expect(await readStored()).toEqual(v);
    } finally {
      delete g.window;
    }
  });

  it("sends anything over 5 MB to IndexedDB, and says so when it can't be saved", async () => {
    const { writeStored, readStored, LOCAL_LIMIT_BYTES } = await import("../storage");
    const ls = mem();
    let tried = false;
    ls.setItem = (k: string, v: string) => {
      if (v.length > 1000) tried = true; // must not try localStorage for a big file
    };
    g.window = { localStorage: ls };
    try {
      // No IndexedDB in this test environment, so the save fails cleanly.
      const v = { base: "none" as const, uploads: [{ name: "big.csv", mode: "replace" as const, text: "x".repeat(LOCAL_LIMIT_BYTES + 1) }] };
      expect(await writeStored(v)).toBeNull();
      expect(tried).toBe(false);
      expect(await readStored()).toBeNull();
    } finally {
      delete g.window;
    }
  });

  it("falls back to IndexedDB when localStorage is full", async () => {
    const { writeStored } = await import("../storage");
    const ls = mem();
    const setItem = ls.setItem;
    ls.setItem = (k: string, v: string) => {
      if (v.length > 100) throw new Error("QuotaExceededError");
      setItem(k, v);
    };
    g.window = { localStorage: ls };
    try {
      const v = { base: "none" as const, uploads: [{ name: "a.csv", mode: "replace" as const, text: "x".repeat(1000) }] };
      // localStorage refuses, IndexedDB is missing here: reported as not saved, never thrown.
      expect(await writeStored(v)).toBeNull();
    } finally {
      delete g.window;
    }
  });
});

describe("Result summary chart", () => {
  it("bars match the tables: each market, then All markets", () => {
    const t = testOf("T002-EXAMPLE");
    const groups = conversionByMarket(index, t.id, t.variants, t.segments, t.markets, defs, labelOf);
    expect(groups.map((g) => g.label)).toEqual(["US", "AU", "All markets"]);
    for (const g of groups) {
      const ms = g.total ? t.markets : [g.label];
      for (const p of g.points) expect(p.rate).toBe(calc(t.id, p.variant, ms, "conversion_rate"));
    }
    // Hover numbers: purchases ÷ sessions give the bar's rate.
    const us = groups[0].points[0];
    expect(us.purchases! / us.sessions!).toBeCloseTo(us.rate!, 12);
  });

  it("one market selected: one group, no All markets", () => {
    const t = testOf("T001-EXAMPLE");
    const groups = conversionByMarket(index, t.id, t.variants, t.segments, ["GB"], defs, labelOf);
    expect(groups.map((g) => g.label)).toEqual(["GB"]);
  });

  it("no line chart when the data has only one period", () => {
    const t = testOf("T002-EXAMPLE");
    expect(conversionOverTime(index, t.id, t.variants, t.segments, t.markets, defs, labelOf)).toEqual([]);
  });

  it("line chart is a running total, so the last point equals the whole range", () => {
    const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
    const r = (v: string, m: string, d: string, k: string, n: number) => `D1,Daily,${v},${m},${d},${d},${k},${n},integer`;
    const p = parseAbCsv(
      [
        H,
        r("Control", "US", "2026-11-01", "sessions", 100), r("Control", "US", "2026-11-01", "purchases", 10),
        r("Control", "US", "2026-11-02", "sessions", 300), r("Control", "US", "2026-11-02", "purchases", 2),
        r("Control", "GB", "2026-11-02", "sessions", 100), r("Control", "GB", "2026-11-02", "purchases", 8),
        r("B", "US", "2026-11-01", "sessions", 100), r("B", "US", "2026-11-01", "purchases", 5),
        r("B", "US", "2026-11-02", "sessions", 300), r("B", "US", "2026-11-02", "purchases", 15),
        r("B", "GB", "2026-11-02", "sessions", 100), r("B", "GB", "2026-11-02", "purchases", 0),
      ].join("\n"),
    );
    expect(p.errors).toEqual([]);
    const d = buildMetricDefinitions(p.rows);
    const idx = buildIndex(p.rows);
    const t = listTests(p.rows)[0];
    const lab = (k: string) => k;
    const all = conversionOverTime(idx, t.id, t.variants, t.segments, t.markets, d, lab);
    expect(all.map((x) => x.date)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(all[0].points.map((x) => x.rate)).toEqual([10 / 100, 5 / 100]);
    expect(all[1].points.map((x) => x.rate)).toEqual([20 / 500, 20 / 500]);
    // Only US: GB's day is left out.
    const us = conversionOverTime(idx, t.id, t.variants, t.segments, ["US"], d, lab);
    expect(us[1].points.map((x) => x.rate)).toEqual([12 / 400, 20 / 400]);
  });

  it("running totals equal computeMetric at every date, also when a day is missing purchases", () => {
    const H = "test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format";
    const lines = [H];
    let n = 7;
    const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647;
    for (let day = 1; day <= 20; day++) {
      const d = `2026-11-${String(day).padStart(2, "0")}`;
      for (const v of ["Control", "B", "C"])
        for (const m of ["US", "GB"]) {
          const sessions = 200 + Math.floor(rnd() * 300);
          lines.push(`R1,Random,${v},${m},${d},${d},sessions,${sessions},integer`);
          lines.push(`R1,Random,${v},${m},${d},${d},conversion_rate,0.04,rate`);
          // C has no purchases on day 9 in GB: that point must use the fallback.
          if (!(v === "C" && m === "GB" && day === 9)) lines.push(`R1,Random,${v},${m},${d},${d},purchases,${Math.floor(sessions * rnd() * 0.08)},integer`);
        }
    }
    const p = parseAbCsv(lines.join("\n"));
    expect(p.errors).toEqual([]);
    const d = buildMetricDefinitions(p.rows);
    const idx = buildIndex(p.rows);
    const t = listTests(p.rows)[0];
    const lab = (k: string) => k;
    for (const markets of [t.markets, ["GB"]]) {
      const series = conversionOverTime(idx, t.id, t.variants, t.segments, markets, d, lab);
      expect(series).toHaveLength(20);
      for (const point of series) {
        const segs = t.segments.filter((s) => markets.includes(s.market) && s.end <= point.date).map((s) => s.id);
        for (const x of point.points) {
          const rate = d.find((m) => m.key === "conversion_rate")!;
          expect(x.rate).toBe(computeMetric(idx, t.id, x.variant, segs, rate, lab).value);
          expect(x.sessions).toBe(computeMetric(idx, t.id, x.variant, segs, d.find((m) => m.key === "sessions")!, lab).value);
          expect(x.purchases).toBe(computeMetric(idx, t.id, x.variant, segs, d.find((m) => m.key === "purchases")!, lab).value);
        }
      }
    }
  });

  it("each variant keeps its colour whatever the filters, and no two of the first 10 look the same", () => {
    const all = ["Control", ...Array.from({ length: 9 }, (_, i) => `V${i + 1}`)];
    const styles = variantStyles(all);
    expect(styles.Control.color).toBe("#14302a");
    expect(variantStyle(all, "V3")).toEqual(styles.V3);
    const keys = all.map((v) => `${styles[v].color}|${styles[v].patterned}`);
    expect(new Set(keys).size).toBe(10);
    // Green and red stay free for better / worse.
    for (const v of all) expect(["#17804a", "#b42318"]).not.toContain(styles[v].color);
  });
});
