import { DataProvider } from "@/components/DataProvider";
import { Dashboard, type InitialFilters } from "@/components/Dashboard";
import { loadDataset } from "@/lib/load-data";

// The sample data is read per request (cheap: a small file), never baked in at
// build time, so the file or DATA_CSV_URL can change with no rebuild. A first
// visit shows the sample data; visitors can upload their own CSV.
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
    range: firstString(params.range),
    from: firstString(params.from),
    to: firstString(params.to),
  };

  return (
    <div className="min-h-screen">
      {/* The header (with Upload CSV) and the page body come from the dashboard, which owns the data popup. */}
      <DataProvider sample={{ rows: data.rows, errors: data.errors, warnings: data.warnings, sourceLabel: "the sample data" }}>
        <Dashboard initialFilters={initialFilters} />
      </DataProvider>
    </div>
  );
}
