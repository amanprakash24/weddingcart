/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { documentForWorkspaceInvoice, paymentMethodWords } from './document';

const inv = {
  invoiceNumber: 'INV-1',
  kind: 'ADVANCE' as const,
  issuedAt: '2026-12-01T05:00:00.000Z',
  createdAt: '2026-12-01T05:00:00.000Z',
  subtotal: 30000,
  discount: 0,
  gstEnabled: false,
  gstAmount: 0,
  sellerGstin: null,
  total: 30000,
  amountPaid: 25000,
  creditedAmount: 0,
  quotationId: null,
  items: [{ description: 'Advance', amount: 30000, quantity: 1 }],
  billTo: { name: 'Demo Traders', phone: null, email: null, address: null, gstin: null },
  confirmationLines: null,
  confirmationTotals: null,
  payments: [
    { amount: 5000, method: 'CASH', status: 'SUCCESS', paidAt: new Date('2026-12-05T05:00:00Z'), reference: null },
    { amount: 20000, method: 'UPI', status: 'SUCCESS', paidAt: '2026-12-02T05:00:00.000Z', reference: 'UTR123' },
    { amount: 9000, method: 'UPI', status: 'REVERSED', paidAt: '2026-12-03T05:00:00.000Z', reference: 'WRONG', reversedAt: '2026-12-03T06:00:00.000Z' },
    { amount: 700, method: 'UPI', status: 'FAILED', paidAt: '2026-12-04T05:00:00.000Z' },
  ],
};

test('the invoice lists each payment that really arrived, oldest first — never a reversed or failed one', () => {
  const doc = documentForWorkspaceInvoice(inv, null, null);
  expect(doc.payments).toEqual([
    { paidAt: '2026-12-02T05:00:00.000Z', method: 'UPI', reference: 'UTR123', amount: 20000 },
    { paidAt: '2026-12-05T05:00:00.000Z', method: 'CASH', reference: null, amount: 5000 },
  ]);
});

test('payment methods read as words', () => {
  expect(paymentMethodWords('BANK_TRANSFER')).toBe('Bank transfer');
  expect(paymentMethodWords('cash')).toBe('Cash');
  expect(paymentMethodWords('NEFT_IMPS')).toBe('Neft imps');
});
