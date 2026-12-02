import { Dashboard, type InitialFilters } from "@/components/Dashboard";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstString(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s ? s.slice(0, 100) : undefined;
}

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const initialFilters: InitialFilters = {
    test: firstString(params.test),
    market: firstString(params.market),
    baseline: firstString(params.baseline),
    metrics: firstString(params.metrics),
    range: firstString(params.range),
    from: firstString(params.from),
    to: firstString(params.to),
  };
  return <Dashboard initialFilters={initialFilters} />;
}
