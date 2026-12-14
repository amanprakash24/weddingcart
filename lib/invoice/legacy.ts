// The old global Admin → Invoices screen is a read-only list since PR #288 (6 Dec 2026). It shows the invoices that are not on a
// wedding: invoices typed by hand on that screen long ago, and a booking's advance / balance before its wedding exists. Each row says
// where it came from and where it is managed. Pure.

export interface LegacySourceInput {
  kind: string;
  quotationNumber?: string | null;
  confirmationNumber?: string | null;
  changeRequestNumber?: string | null;
}

export interface LegacySource {
  kind: 'LEGACY' | 'AGREEMENT' | 'CHANGE';
  label: string;
  detail: string;
}

export function legacyInvoiceSource(i: LegacySourceInput): LegacySource {
  if (i.changeRequestNumber) {
    return { kind: 'CHANGE', label: `Additional invoice for ${i.changeRequestNumber}`, detail: 'An approved extra or change — managed in its wedding, under Money' };
  }
  if (i.quotationNumber) {
    const what = i.kind === 'BALANCE' ? 'Balance' : i.kind === 'ADVANCE' ? 'Booking advance' : 'Invoice';
    const from = i.confirmationNumber ? `${i.quotationNumber} · ${i.confirmationNumber}` : i.quotationNumber;
    return { kind: 'AGREEMENT', label: `${what} from quotation ${from}`, detail: 'Made from the accepted agreement — payments are recorded on the lead page, then in the wedding under Money' };
  }
  return { kind: 'LEGACY', label: 'Legacy invoice', detail: 'Typed by hand on the old Invoices screen — amounts and "paid" were entered by hand, not from payment records' };
}
