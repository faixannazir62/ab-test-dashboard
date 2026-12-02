import { DataProvider } from "@/components/DataProvider";
import { Dashboard, type InitialFilters } from "@/components/Dashboard";
import { loadDataset } from "@/lib/load-data";

// The sample data is read per request (cheap: a small file), never baked in at
// build time, so the file or DATA_CSV_URL can change with no rebuild. Visitors
// start empty and choose the sample data or upload their own CSV.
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
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2.5 px-4 sm:px-6">
          <Logo />
          <h1 className="text-base font-semibold text-ink">A/B test results</h1>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <DataProvider sample={{ rows: data.rows, errors: data.errors, warnings: data.warnings, sourceLabel: "the sample data" }}>
          <Dashboard initialFilters={initialFilters} />
        </DataProvider>
      </main>
    </div>
  );
}

/** Two bars side by side: a control and a variant being compared. */
function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8 shrink-0">
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <rect x="9" y="13" width="5.5" height="11" rx="1.5" fill="#ffffff" fillOpacity="0.55" />
      <rect x="17.5" y="8" width="5.5" height="16" rx="1.5" fill="#ffffff" />
    </svg>
  );
}
