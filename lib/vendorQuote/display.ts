// What the vendor's quotation page shows — no server imports, so the page itself can use it.
import type { LineStatus } from './rules';

// The "Our rate" row on a line not yet agreed: shown when we gave a rate. Without one it only asks "Please give your rate" — so it
// is left out once the vendor gave theirs, and on a line they declined (nothing left to ask for).
export function showsOurRate(l: { status: LineStatus; ourRate: number | null; yourRate: number | null }): boolean {
  return l.ourRate != null || (l.yourRate == null && l.status === 'WAITING');
}
