"use client";

import { DataPanel } from "./DataPanel";
import { useData } from "./DataProvider";

/** The Upload CSV page: data source, upload and data checks. */
export function DataSection() {
  const { dataset, defs, isCustom, quality, upload, reset } = useData();
  return (
    <DataPanel
      sourceLabel={dataset.sourceLabel}
      rowCount={dataset.rows.length}
      metricCount={defs.length}
      isCustom={isCustom}
      errors={dataset.errors}
      warnings={dataset.warnings}
      quality={quality}
      onUpload={upload}
      onReset={reset}
    />
  );
}
