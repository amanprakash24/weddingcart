// A call to another company's server (WhatsApp, Razorpay). Without a limit, their bad day leaves our person looking at a spinner:
// after `ms` the call is given up and the caller says so plainly. Never throws: null = no answer (too slow, or not reachable).
export const OUTSIDE_TIMEOUT_MS = 10_000;

export async function outsideFetch(url: string, init: RequestInit, ms: number = OUTSIDE_TIMEOUT_MS): Promise<Response | null> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    console.error(`[outside call] no answer from ${new URL(url).host}:`, err instanceof Error ? err.name : 'error');
    return null;
  }
}
