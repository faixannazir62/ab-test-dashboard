import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { MAX_FILE_BYTES, parseAbCsv } from "./csv";
import type { ParseResult } from "./types";

export interface LoadedDataset extends ParseResult {
  sourceLabel: string;
  loadedAt: string;
}

const LOCAL_FILE = path.join(process.cwd(), "data", "ab-test-data.csv");
const FETCH_TIMEOUT_MS = 8000;

/**
 * Load the dataset at request time (not build time), so editing the CSV —
 * or the remote sheet it points at — updates the dashboard with no rebuild.
 *
 * Source order:
 *  1. DATA_CSV_URL env var (e.g. a published Google Sheet CSV). Set only by
 *     the operator, never by the visitor, so it cannot be abused for SSRF.
 *  2. data/ab-test-data.csv shipped with the app.
 */
export async function loadDataset(): Promise<LoadedDataset> {
  const remote = process.env.DATA_CSV_URL?.trim();
  if (remote) {
    try {
      const text = await fetchRemoteCsv(remote);
      return { ...parseAbCsv(text), sourceLabel: `Remote CSV (${new URL(remote).host})`, loadedAt: new Date().toISOString() };
    } catch (err) {
      console.error("[data] remote CSV failed, falling back to local file:", err instanceof Error ? err.message : err);
    }
  }

  try {
    const text = await readFile(LOCAL_FILE, "utf8");
    return { ...parseAbCsv(text), sourceLabel: "data/ab-test-data.csv", loadedAt: new Date().toISOString() };
  } catch {
    return {
      rows: [],
      errors: [{ line: 0, message: "Could not read the data file on the server." }],
      warnings: [],
      sourceLabel: "Unavailable",
      loadedAt: new Date().toISOString(),
    };
  }
}

async function fetchRemoteCsv(url: string): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("DATA_CSV_URL must use https");

  const res = await fetch(parsed, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow",
    next: { revalidate: 60 },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_FILE_BYTES) throw new Error("Remote CSV too large");
  const text = await res.text();
  if (text.length > MAX_FILE_BYTES) throw new Error("Remote CSV too large");
  return text;
}
