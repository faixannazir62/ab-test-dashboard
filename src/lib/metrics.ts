import type { Aggregation, DataRow, MetricDefinition, MetricGroup, ValueFormat } from "./types";

/**
 * Built-in metric registry.
 *
 * This only ENRICHES known metrics (nice labels, grouping, and the correct
 * cross-market aggregation). It is NOT a whitelist: any metric that appears in
 * the data is shown automatically, using its value_format and sensible
 * defaults, so adding a metric never requires a code change or rebuild.
 */
type RegistryEntry = Omit<MetricDefinition, "key" | "format" | "discovered"> & { format?: ValueFormat };

export const METRIC_REGISTRY: Record<string, RegistryEntry> = {
  sessions: {
    label: "Sessions",
    group: "Funnel",
    aggregation: { kind: "sum" },
    higherIsBetter: true,
    required: true,
    description: "Visits exposed to the variant.",
  },
  add_to_cart: {
    label: "Add to cart",
    group: "Funnel",
    aggregation: { kind: "sum" },
    higherIsBetter: true,
    required: true,
    description: "Sessions with an add-to-cart event.",
  },
  checkout_started: {
    label: "Checkout started",
    group: "Funnel",
    aggregation: { kind: "sum" },
    higherIsBetter: true,
    required: true,
    description: "Sessions that started checkout.",
  },
  conversion_rate: {
    label: "Conversion rate",
    group: "Funnel",
    aggregation: { kind: "ratio", numerator: "purchases", denominator: "sessions" },
    higherIsBetter: true,
    required: true,
    description: "Purchases ÷ sessions.",
  },
  aov: {
    label: "Average order value (AOV)",
    group: "Revenue",
    aggregation: { kind: "ratio", numerator: "revenue", denominator: "purchases" },
    higherIsBetter: true,
    required: true,
    description: "Revenue ÷ purchases.",
  },
  revenue_per_visitor: {
    label: "Revenue per visitor",
    group: "Revenue",
    aggregation: { kind: "ratio", numerator: "revenue", denominator: "sessions" },
    higherIsBetter: true,
    required: true,
    description: "Revenue ÷ sessions.",
  },
  upsell_take_rate: {
    label: "Upsell take rate",
    group: "Retention & upsell",
    // Upsell is offered per order, so markets are blended by their purchases.
    aggregation: { kind: "weighted_mean", weight: "purchases" },
    higherIsBetter: true,
    required: true,
    description: "Share of orders that accepted an upsell.",
  },
  subscription_rate: {
    label: "Subscription rate",
    group: "Retention & upsell",
    // Subscription is chosen per order, so markets are blended by their purchases.
    aggregation: { kind: "weighted_mean", weight: "purchases" },
    higherIsBetter: true,
    required: true,
    description: "Share of orders placed as a subscription.",
  },
  purchases: {
    label: "Purchases",
    group: "Supporting",
    aggregation: { kind: "sum" },
    higherIsBetter: true,
    required: false,
    description: "Helper metric — used for conversion rate and AOV.",
  },
  revenue: {
    label: "Revenue",
    group: "Supporting",
    aggregation: { kind: "sum" },
    higherIsBetter: true,
    required: false,
    description: "Helper metric — used for AOV and revenue per visitor.",
  },
};

/** Display order of groups; discovered metrics land in "Additional". */
export const GROUP_ORDER: MetricGroup[] = ["Funnel", "Revenue", "Retention & upsell", "Additional", "Supporting"];

/** What each group is called on screen. */
export const GROUP_LABELS: Record<MetricGroup, string> = {
  Funnel: "Funnel",
  Revenue: "Revenue",
  "Retention & upsell": "Retention and upsell",
  Additional: "Other metrics in the data",
  Supporting: "Inputs to calculated metrics",
};

const LOWER_IS_BETTER_HINT = /(refund|churn|bounce|cancel|chargeback|cost|cpa|cac|return|abandon|unsubscribe|complaint|error|latency)/;

export function humanize(key: string): string {
  const s = key.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Parse an aggregation override from the optional `aggregation` CSV column:
 *   sum | ratio:<numerator>/<denominator> | weighted_mean:<weight_metric>
 */
export function parseAggregation(spec: string | undefined): Aggregation | null {
  if (!spec) return null;
  const s = spec.trim().toLowerCase();
  if (s === "sum") return { kind: "sum" };
  const ratio = /^ratio:([a-z][a-z0-9_]*)\/([a-z][a-z0-9_]*)$/.exec(s);
  if (ratio) return { kind: "ratio", numerator: ratio[1], denominator: ratio[2] };
  const wm = /^weighted_mean:([a-z][a-z0-9_]*)$/.exec(s);
  if (wm) return { kind: "weighted_mean", weight: wm[1] };
  return null;
}

/** Default rule for a metric we have never seen before. */
function defaultAggregation(format: ValueFormat): Aggregation {
  // Rates/averages cannot be summed — blend by traffic (sessions).
  if (format === "rate" || format === "number") return { kind: "weighted_mean", weight: "sessions" };
  return { kind: "sum" };
}

/**
 * Build the metric definitions for whatever metrics are present in the data.
 * Order: registry order for known metrics, then discovered metrics in the
 * order they first appear in the file.
 */
export function buildMetricDefinitions(rows: DataRow[]): MetricDefinition[] {
  const firstRow = new Map<string, DataRow>();
  for (const r of rows) if (!firstRow.has(r.metric)) firstRow.set(r.metric, r);

  const defs: MetricDefinition[] = [];
  const registryKeys = Object.keys(METRIC_REGISTRY);
  // A built-in ratio (conversion rate, AOV, revenue per visitor) is shown even
  // when the file only has its inputs: it is always recalculated from them anyway.
  const derivable = (k: string) => {
    const agg = METRIC_REGISTRY[k].aggregation;
    return agg.kind === "ratio" && firstRow.has(agg.numerator) && firstRow.has(agg.denominator);
  };
  const ordered = [
    ...registryKeys.filter((k) => firstRow.has(k) || derivable(k)),
    ...[...firstRow.keys()].filter((k) => !(k in METRIC_REGISTRY)),
  ];

  for (const key of ordered) {
    const known = METRIC_REGISTRY[key];
    const row = firstRow.get(key);
    if (!row) {
      // Derived from its inputs (see `derivable`); the format follows from the ratio.
      const num = known.aggregation.kind === "ratio" ? firstRow.get(known.aggregation.numerator)! : undefined;
      defs.push({ key, ...known, format: known.format ?? (num?.valueFormat === "currency_usd" ? "currency_usd" : "rate"), discovered: false });
      continue;
    }
    const override = parseAggregation(row.aggregation);
    if (known) {
      defs.push({
        key,
        ...known,
        format: known.format ?? row.valueFormat,
        label: row.metricLabel ?? known.label,
        aggregation: override ?? known.aggregation,
        higherIsBetter: row.higherIsBetter ?? known.higherIsBetter,
        discovered: false,
      });
    } else {
      defs.push({
        key,
        label: row.metricLabel ?? humanize(key),
        format: row.valueFormat,
        group: "Additional",
        aggregation: override ?? defaultAggregation(row.valueFormat),
        higherIsBetter: row.higherIsBetter ?? !LOWER_IS_BETTER_HINT.test(key),
        description: row.notes || undefined,
        required: false,
        discovered: true,
      });
    }
  }
  return defs;
}

/** Plain-English description of the aggregation rule, shown in tooltips. */
export function describeAggregation(agg: Aggregation, labelOf: (k: string) => string): string {
  switch (agg.kind) {
    case "sum":
      return "Summed across selected markets";
    case "ratio":
      return `Recalculated as ${labelOf(agg.numerator)} ÷ ${labelOf(agg.denominator)} across selected markets`;
    case "weighted_mean":
      return `Markets blended, weighted by ${labelOf(agg.weight).toLowerCase()}`;
  }
}
