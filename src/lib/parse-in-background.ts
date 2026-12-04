import { parseAbCsv } from "./csv";
import { unpackRows, type PackedRows } from "./row-transfer";
import type { ParseIssue, ParseResult } from "./types";

/** 0 to 1, for a progress bar. */
export type OnProgress = (fraction: number) => void;

/**
 * Parses a CSV in a Web Worker so the page stays responsive, reporting progress.
 * Falls back to parsing on the page if the browser can't start a worker.
 */
export function parseInBackground(text: string, onProgress?: OnProgress): Promise<ParseResult> {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./csv.worker.ts", import.meta.url));
  } catch {
    return Promise.resolve(parseAbCsv(text, (done, total) => onProgress?.(total ? done / total : 1)));
  }
  return new Promise<ParseResult>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<{ progress?: number; result?: { packed: PackedRows; errors: ParseIssue[]; warnings: ParseIssue[] }; error?: string }>) => {
      if (e.data.progress !== undefined) return onProgress?.(e.data.progress);
      worker.terminate();
      const r = e.data.result;
      if (r) resolve({ rows: unpackRows(r.packed), errors: r.errors, warnings: r.warnings });
      else reject(new Error(e.data.error ?? "The file couldn't be read."));
    };
    worker.onerror = (e) => {
      // A worker that fails to load (e.g. blocked by the browser): parse on the page instead.
      e.preventDefault();
      worker.terminate();
      try {
        resolve(parseAbCsv(text, (done, total) => onProgress?.(total ? done / total : 1)));
      } catch (err) {
        reject(err);
      }
    };
    worker.postMessage({ text });
  });
}
