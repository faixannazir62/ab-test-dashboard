/// <reference lib="webworker" />
import { parseAbCsv } from "./csv";

/**
 * Parses and checks a CSV off the main thread, so a 25 MB file never freezes
 * the page. Posts { progress } while working and { result } at the end.
 */
self.onmessage = (e: MessageEvent<{ text: string }>) => {
  try {
    let last = 0;
    const result = parseAbCsv(e.data.text, (done, total) => {
      const now = Date.now();
      if (now - last > 50 || done === total) {
        last = now;
        self.postMessage({ progress: total ? done / total : 1 });
      }
    });
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : "The file couldn't be read." });
  }
};
