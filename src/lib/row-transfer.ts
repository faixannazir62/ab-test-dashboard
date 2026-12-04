import type { DataRow } from "./types";

/**
 * A compact form of parsed rows for sending from the background worker to the
 * page. Copying 129,600 row objects between threads blocks the page for about
 * 120 ms; this form keeps each distinct piece of text once (a big file has only
 * ~150) and the rest in typed arrays, which move between threads at no cost.
 * Rebuilding the rows on the page takes about 15 ms.
 */

const TEXT_FIELDS = [
  "datasetLabel",
  "testId",
  "testName",
  "variant",
  "market",
  "periodStart",
  "periodEnd",
  "metric",
  "valueFormat",
  "notes",
  "metricLabel",
  "aggregation",
] as const;

export interface PackedRows {
  count: number;
  /** Every distinct text value, once. */
  texts: string[];
  /** One column per TEXT_FIELDS entry: an index into texts, or -1 for "not set". */
  columns: Int32Array[];
  values: Float64Array;
  /** -1 not set, 0 false, 1 true. */
  higherIsBetter: Int8Array;
}

export function packRows(rows: DataRow[]): { packed: PackedRows; transfer: ArrayBuffer[] } {
  const n = rows.length;
  const texts: string[] = [];
  const seen = new Map<string, number>();
  const columns = TEXT_FIELDS.map(() => new Int32Array(n));
  const values = new Float64Array(n);
  const higherIsBetter = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    for (let c = 0; c < TEXT_FIELDS.length; c++) {
      const v = r[TEXT_FIELDS[c]];
      if (v === undefined) {
        columns[c][i] = -1;
        continue;
      }
      let j = seen.get(v);
      if (j === undefined) {
        j = texts.length;
        texts.push(v);
        seen.set(v, j);
      }
      columns[c][i] = j;
    }
    values[i] = r.value;
    higherIsBetter[i] = r.higherIsBetter === undefined ? -1 : r.higherIsBetter ? 1 : 0;
  }
  return {
    packed: { count: n, texts, columns, values, higherIsBetter },
    transfer: [...columns.map((c) => c.buffer as ArrayBuffer), values.buffer as ArrayBuffer, higherIsBetter.buffer as ArrayBuffer],
  };
}

export function unpackRows({ count, texts, columns, values, higherIsBetter }: PackedRows): DataRow[] {
  const text = (c: number, i: number) => {
    const j = columns[c][i];
    return j === -1 ? undefined : texts[j];
  };
  const rows = new Array<DataRow>(count);
  for (let i = 0; i < count; i++) {
    const h = higherIsBetter[i];
    // Same keys, in the same order, as parseAbCsv builds them.
    rows[i] = {
      datasetLabel: text(0, i)!,
      testId: text(1, i)!,
      testName: text(2, i)!,
      variant: text(3, i)!,
      market: text(4, i)!,
      periodStart: text(5, i)!,
      periodEnd: text(6, i)!,
      metric: text(7, i)!,
      value: values[i],
      valueFormat: text(8, i) as DataRow["valueFormat"],
      notes: text(9, i)!,
      metricLabel: text(10, i),
      aggregation: text(11, i),
      higherIsBetter: h === -1 ? undefined : h === 1,
    };
  }
  return rows;
}
