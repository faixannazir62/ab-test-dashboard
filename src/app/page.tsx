import { Dashboard, type InitialFilters } from "@/components/Dashboard";
import { loadDataset } from "@/lib/load-data";

// Data is read per request (cheap: a small file), never baked in at build time,
// so new metrics/rows appear without rebuilding or redeploying the app code.
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstString(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s ? s.slice(0, 100) : undefined;
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const [data, params] = await Promise.all([loadDataset(), searchParams]);
  const initialFilters: InitialFilters = {
    test: firstString(params.test),
    market: firstString(params.market),
    baseline: firstString(params.baseline),
    metrics: firstString(params.metrics),
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-accent text-sm font-bold text-white" aria-hidden="true">A/B</div>
            <div>
              <h1 className="text-base font-semibold text-ink">A/B Test Dashboard</h1>
              <p className="text-xs text-muted">Compare variants side by side across funnel, revenue and retention metrics.</p>
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Dashboard
          initial={{ rows: data.rows, errors: data.errors, warnings: data.warnings, sourceLabel: data.sourceLabel }}
          initialFilters={initialFilters}
        />
      </main>
    </div>
  );
}
