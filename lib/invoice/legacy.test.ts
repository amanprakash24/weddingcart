/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { legacyInvoiceSource } from './legacy';

describe('legacyInvoiceSource — every row of the read-only Invoices list says where it came from', () => {
  test('a hand-typed invoice from the old screen', () => {
    expect(legacyInvoiceSource({ kind: 'OTHER' })).toMatchObject({ kind: 'LEGACY', label: 'Legacy invoice' });
    expect(legacyInvoiceSource({ kind: 'OTHER' }).detail).toContain('Typed by hand');
  });
  test("a booking's advance before its wedding exists", () => {
    expect(legacyInvoiceSource({ kind: 'ADVANCE', quotationNumber: 'QTN-1' })).toMatchObject({ kind: 'AGREEMENT', label: 'Booking advance from quotation QTN-1' });
    expect(legacyInvoiceSource({ kind: 'BALANCE', quotationNumber: 'QTN-1', confirmationNumber: 'CNF-1' }).label).toBe('Balance from quotation QTN-1 · CNF-1');
  });
  test('an additional invoice', () => {
    expect(legacyInvoiceSource({ kind: 'ADDITIONAL', changeRequestNumber: 'CHG-1' })).toMatchObject({ kind: 'CHANGE', label: 'Additional invoice for CHG-1' });
  });
});
