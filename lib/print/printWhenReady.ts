// Print only once every picture on the page has loaded (19 Dec 2026). Invoices, receipts and quotations were printing a blank space
// where the logo goes: the print dialog opened 50–80 ms after the click, before the logo had arrived on a slow connection.
// Waits at most `maxWaitMs` (a broken picture must never stop the print), then prints.

type Img = { complete: boolean; naturalWidth: number; addEventListener: (t: string, f: () => void, o?: { once: boolean }) => void };

/** Resolves once every picture has finished loading (or failed), or after maxWaitMs. Pure enough to test with fake pictures. */
export function picturesReady(images: Iterable<Img>, maxWaitMs = 5000, setTimer: (f: () => void, ms: number) => unknown = setTimeout): Promise<void> {
  const waiting = [...images].filter((i) => !i.complete);
  if (waiting.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let left = waiting.length;
    const one = () => {
      left -= 1;
      if (left === 0) resolve();
    };
    for (const i of waiting) {
      i.addEventListener('load', one, { once: true });
      i.addEventListener('error', one, { once: true });
    }
    setTimer(resolve, maxWaitMs);
  });
}

/** Wait a moment for the printable page to be drawn, then for its pictures, then open the print dialog. Returns a cancel function. */
export function printWhenReady(maxWaitMs = 5000): () => void {
  let cancelled = false;
  const t = setTimeout(async () => {
    await picturesReady(Array.from(document.images), maxWaitMs);
    if (!cancelled) window.print();
  }, 50);
  return () => {
    cancelled = true;
    clearTimeout(t);
  };
}
