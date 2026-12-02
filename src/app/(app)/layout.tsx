import { AppShell } from "@/components/AppShell";
import { DataProvider } from "@/components/DataProvider";
import { loadDataset } from "@/lib/load-data";

// Data is read per request (cheap: a small file), never baked in at build time,
// so new metrics/rows appear without rebuilding or redeploying the app code.
// It is loaded once here and shared by every page, so a CSV uploaded on the
// Upload CSV page also shows on the dashboard.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const data = await loadDataset();
  return (
    <DataProvider initial={{ rows: data.rows, errors: data.errors, warnings: data.warnings, sourceLabel: data.sourceLabel }}>
      <AppShell>{children}</AppShell>
    </DataProvider>
  );
}
