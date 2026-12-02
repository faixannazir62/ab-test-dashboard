import { formatDate, formatLift, formatPValue, formatValue } from "@/lib/format";
import type { TestSummary } from "@/lib/analysis";
import { periodDays } from "@/lib/analysis";
import type { Comparison } from "@/lib/view-model";
import { Badge, Card, cx, LiftBadge } from "./ui";

interface Props {
  test: TestSummary;
  variants: string[];
  baseline: string;
  comparison: Comparison;
  marketLabel: string;
}

/** Headline KPIs per variant, plus test health (traffic split) and the conversion verdict. */
export function TestOverview({ test, variants, baseline, comparison, marketLabel }: Props) {
  const row = (key: string) => comparison.rows.find((r) => r.def.key === key);
  const cr = row("conversion_rate");
  const rpv = row("revenue_per_visitor");
  const { srm } = comparison;

  const significantWinners = (cr?.cells ?? []).filter((c) => c.significance?.significant && (c.lift ?? 0) > 0);
  const significantLosers = (cr?.cells ?? []).filter((c) => c.significance?.significant && (c.lift ?? 0) < 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
        <span>
          <span className="font-medium text-ink">{formatDate(test.periodStart)} – {formatDate(test.periodEnd)}</span> ({periodDays(test.periodStart, test.periodEnd)} days)
        </span>
        <span>Markets: <span className="font-medium text-ink">{marketLabel}</span></span>
        <span>{variants.length} variants shown</span>
        {srm && (
          <Badge
            tone={srm.mismatch ? "warn" : "good"}
            title={`Chi-square test of the session split against an equal split: χ² = ${srm.chiSquare.toFixed(2)}, p = ${formatPValue(srm.pValue)}`}
          >
            {srm.mismatch ? "⚠ Traffic split looks uneven (SRM)" : "Traffic split OK"}
          </Badge>
        )}
      </div>

      <div className={cx("grid gap-3", variants.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2")}>
        {variants.map((v) => {
          const crCell = cr?.cells.find((c) => c.variant === v);
          const rpvCell = rpv?.cells.find((c) => c.variant === v);
          const isBase = v === baseline;
          return (
            <Card key={v} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-semibold text-ink">{v}</h3>
                {isBase ? <Badge tone="info">Baseline</Badge> : crCell?.significance?.significant ? <Badge tone={(crCell.lift ?? 0) > 0 ? "good" : "bad"}>CR significant</Badge> : null}
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-3">
                <Kpi label="Sessions" value={formatValue(comparison.sessionsByVariant[v] ?? null, "integer")} />
                <Kpi label="Conv. rate" value={formatValue(crCell?.value ?? null, "rate")} lift={isBase ? undefined : crCell?.lift ?? null} />
                <Kpi label="Rev / visitor" value={formatValue(rpvCell?.value ?? null, "currency_usd")} lift={isBase ? undefined : rpvCell?.lift ?? null} />
              </dl>
            </Card>
          );
        })}
      </div>

      {cr && variants.length > 1 && (
        <p className="rounded-lg border border-line bg-surface px-4 py-3 text-xs text-muted">
          <span className="font-semibold text-ink">Conversion verdict ({marketLabel}): </span>
          {significantWinners.length > 0
            ? `${significantWinners.map((c) => `${c.variant} (${formatLift(c.lift)})`).join(", ")} converts significantly better than ${baseline} at 95% confidence.`
            : significantLosers.length > 0
              ? `No variant beats ${baseline}; ${significantLosers.map((c) => `${c.variant} (${formatLift(c.lift)})`).join(", ")} converts significantly worse.`
              : `No variant differs significantly from ${baseline} at 95% confidence yet.`}
          {significantWinners.length > 0 && significantLosers.length > 0 &&
            ` ${significantLosers.map((c) => c.variant).join(", ")} converts significantly worse.`}
          <span className="ml-1">(Two-sided two-proportion z-test on purchases ÷ sessions.)</span>
        </p>
      )}
    </div>
  );
}

function Kpi({ label, value, lift }: { label: string; value: string; lift?: number | null }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-[11px] text-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-semibold tabular-nums text-ink">{value}</dd>
      {lift !== undefined && <dd className="mt-1"><LiftBadge lift={lift} higherIsBetter /></dd>}
    </div>
  );
}
