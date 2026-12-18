/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { billToFor, checkBillTo, currentBillTo, gstSplit, isIssuedTaxInvoice, type BillToInvoice, type BillToRecord } from './billTo';
import { documentForWorkspaceInvoice, invoiceDocument } from './document';
import { gstinCheckCharacter } from '@/lib/venue/profile';

const at = (iso: string) => new Date(iso);
const inv = (over: Partial<BillToInvoice> = {}): BillToInvoice => ({
  id: 'i1', createdAt: at('2026-12-01T10:00:00Z'), clientName: 'Test Customer', clientPhone: '9000000001', clientEmail: null,
  gstEnabled: false, gstAmount: 0, sellerGstin: null, status: 'SENT', issuedAt: at('2026-12-01T10:00:00Z'), ...over,
});
const rec = (over: Partial<BillToRecord>): BillToRecord => ({
  id: 'r', invoiceId: null, name: 'Test Company Pvt Ltd', phone: null, email: null, address: null, gstin: null, reason: null, createdAt: at('2026-12-05T10:00:00Z'), ...over,
});

describe('checkBillTo', () => {
  test('a name is needed', () => {
    expect(checkBillTo({ name: ' ' })).toEqual({ ok: false, error: 'Type the name the invoice is billed to' });
  });
  test('tidies the fields; phone, GST number and email are optional', () => {
    const r = checkBillTo({ name: '  Test   Company ', phone: '+91 90000 00002', email: ' A@B.IN ', address: ' Line 1 \n\n  Patna  800001 ', gstin: '' });
    expect(r).toEqual({ ok: true, value: { name: 'Test Company', phone: '9000000002', email: 'a@b.in', address: 'Line 1\nPatna 800001', gstin: null, reason: null } });
  });
  test('takes a valid GST number, tidied', () => {
    const first14 = '10AAACT1234A1Z';
    const r = checkBillTo({ name: 'Ab', gstin: ` ${(first14 + gstinCheckCharacter(first14)).toLowerCase()} ` });
    expect(r.ok && r.value.gstin).toBe(first14 + gstinCheckCharacter(first14));
  });
  test('refuses a wrong phone, email or GST number', () => {
    expect(checkBillTo({ name: 'Ab', phone: '12345' }).ok).toBe(false);
    expect(checkBillTo({ name: 'Ab', email: 'nope' }).ok).toBe(false);
    expect(checkBillTo({ name: 'Ab', gstin: '10ABCDE1234F1Z0' }).ok).toBe(false); // wrong check character
  });
});

describe('isIssuedTaxInvoice', () => {
  test('only an issued invoice charging GST under a GST number', () => {
    expect(isIssuedTaxInvoice(inv())).toBe(false);
    expect(isIssuedTaxInvoice(inv({ gstEnabled: true, gstAmount: 900, sellerGstin: '10AAAAA0000A1Z5' }))).toBe(true);
    expect(isIssuedTaxInvoice(inv({ gstEnabled: true, gstAmount: 900, sellerGstin: '10AAAAA0000A1Z5', status: 'DRAFT', issuedAt: null }))).toBe(false);
    expect(isIssuedTaxInvoice(inv({ gstEnabled: true, gstAmount: 0, sellerGstin: '10AAAAA0000A1Z5' }))).toBe(false);
  });
});

describe('billToFor', () => {
  test('no record: the name the invoice was made with', () => {
    expect(billToFor(inv(), [])).toMatchObject({ name: 'Test Customer', phone: '9000000001', source: 'ORIGINAL' });
  });
  test('a wedding record reaches only invoices made after it', () => {
    const r = rec({ createdAt: at('2026-12-05T10:00:00Z') });
    expect(billToFor(inv(), [r]).source).toBe('ORIGINAL'); // made 1 Dec, before the record
    expect(billToFor(inv({ createdAt: at('2026-12-06T10:00:00Z') }), [r])).toMatchObject({ name: 'Test Company Pvt Ltd', source: 'WEDDING' });
  });
  test('an invoice record corrects that invoice; the newest wins', () => {
    const older = rec({ id: 'a', invoiceId: 'i1', name: 'First Name', createdAt: at('2026-12-05T10:00:00Z') });
    const newer = rec({ id: 'b', invoiceId: 'i1', name: 'Second Name', createdAt: at('2026-12-06T10:00:00Z') });
    const other = rec({ id: 'c', invoiceId: 'i2', name: 'Other', createdAt: at('2026-12-07T10:00:00Z') });
    expect(billToFor(inv(), [older, newer, other])).toMatchObject({ name: 'Second Name', source: 'INVOICE', recordId: 'b' });
  });
  test('currentBillTo: the newest wedding record, else the fallback', () => {
    expect(currentBillTo([rec({ invoiceId: 'i1' })], null)).toBeNull();
    expect(currentBillTo([rec({ id: 'x', name: 'Old', createdAt: at('2026-12-01T00:00:00Z') }), rec({ id: 'y', name: 'New' })], null)?.name).toBe('New');
  });
});

describe('gstSplit', () => {
  test('within one state: CGST + SGST, the odd rupee on SGST', () => {
    expect(gstSplit(901, '10AAAAA0000A1Z5', null)).toEqual({ kind: 'CGST_SGST', cgst: 450, sgst: 451 });
    expect(gstSplit(900, '10AAAAA0000A1Z5', '10BBBBB0000B1Z5')).toEqual({ kind: 'CGST_SGST', cgst: 450, sgst: 450 });
  });
  test('between states: IGST', () => {
    expect(gstSplit(900, '10AAAAA0000A1Z5', '09BBBBB0000B1Z5')).toEqual({ kind: 'IGST', igst: 900 });
  });
  test('no GST: nothing', () => {
    expect(gstSplit(0, '10AAAAA0000A1Z5', null)).toEqual({ kind: 'NONE' });
  });
});

describe('the printed invoice', () => {
  const agreement = {
    quotationId: 'q1', quotationNumber: 'QTN-202612-0001', revision: 2, subtotal: 100000, discount: 5000, gstEnabled: false, gstAmount: 0, total: 95000, terms: 'Test terms',
    lines: [{ description: 'Hall', quantity: 1, unitPrice: 60000, functionLabel: 'Wedding' }, { description: 'Plates', quantity: 100, unitPrice: 400, functionLabel: null }],
  };
  const wsInv = {
    invoiceNumber: 'INV-202612-0001', kind: 'ADVANCE' as const, issuedAt: '2026-12-02T00:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z',
    subtotal: 23750, discount: 0, gstEnabled: false, gstAmount: 0, sellerGstin: null, total: 23750, amountPaid: 10000, creditedAmount: 0, quotationId: 'q1',
    items: [{ description: 'Advance — QTN-202612-0001', amount: 23750, quantity: 1 }],
    billTo: { name: 'Test Company Pvt Ltd', phone: null, email: null, address: 'Patna', gstin: null },
    confirmationLines: null, confirmationTotals: null,
  };
  const payTo = { upiId: 'test@upi', payee: 'Test' };

  test('an advance invoice lists the booked services, the agreed total, terms, bill-to and how to pay', () => {
    const doc = documentForWorkspaceInvoice(wsInv, agreement, payTo);
    expect(doc.title).toBe('INVOICE');
    expect(doc.billTo?.name).toBe('Test Company Pvt Ltd');
    expect(doc.booked?.lines).toEqual([
      { description: 'Hall', quantity: 1, unitPrice: 60000, amount: 60000, functionLabel: 'Wedding' },
      { description: 'Plates', quantity: 100, unitPrice: 400, amount: 40000, functionLabel: null },
    ]);
    expect(doc.booked?.total).toBe(95000);
    expect(doc.lines[0].description).toBe('Booking amount of the booked services above (quotation QTN-202612-0001)');
    expect(doc.terms).toBe('Test terms');
    expect(doc.payTo).toEqual(payTo);
    expect(doc.subject).toBe('Booking amount · quotation QTN-202612-0001 (version 2)');
  });
  test('paid in full: no "how to pay"', () => {
    expect(documentForWorkspaceInvoice({ ...wsInv, amountPaid: 23750 }, agreement, payTo).payTo).toBeNull();
  });
  test('an invoice of another quotation, or an extra, prints its own lines only', () => {
    expect(documentForWorkspaceInvoice({ ...wsInv, quotationId: 'other' }, agreement, payTo).booked).toBeNull();
    expect(documentForWorkspaceInvoice({ ...wsInv, kind: 'ADDITIONAL' }, agreement, payTo).booked).toBeNull();
  });
  test('an invoice of one confirmation lists the confirmed services', () => {
    const doc = documentForWorkspaceInvoice(
      { ...wsInv, confirmationLines: [{ description: 'Decor', functionLabel: 'Haldi', quantity: 1, unitPrice: 20000 }], confirmationTotals: { number: 'CNF-1', subtotal: 20000, discount: 0, gst: 0, total: 20000 } },
      agreement,
      payTo
    );
    expect(doc.booked?.lines.map((l) => l.description)).toEqual(['Decor']);
    expect(doc.booked?.total).toBe(20000);
  });
  test('a tax invoice says so and splits the GST', () => {
    const doc = invoiceDocument({
      invoice: { number: 'INV-1', kind: 'OTHER', issuedAt: null, subtotal: 10000, discount: 0, gstAmount: 1800, sellerGstin: '10AAAAA0000A1Z5', total: 11800, paid: 0, credited: 0, lines: [] },
      agreement: null,
      billTo: { name: 'X Y', phone: null, email: null, address: null, gstin: null },
      payTo: null,
    });
    expect(doc.title).toBe('TAX INVOICE');
    expect(doc.gstSplit).toEqual({ kind: 'CGST_SGST', cgst: 900, sgst: 900 });
  });
});
