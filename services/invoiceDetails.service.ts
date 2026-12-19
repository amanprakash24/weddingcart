import { prisma } from '@/lib/prisma';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
import { checkSellerDetails, type SellerDetails, type SellerDetailsErrors } from '@/lib/invoice/sellerDetails';

// Shaadi Shopping's own invoice details (19 Dec 2026): the GST number, address and email printed under its logo on every invoice,
// receipt and quotation it sends. Founder only (the route checks). Before this its GST number could only be set in the database,
// and its invoices carried no address or email at all.
export const invoiceDetailsService = {
  async get(): Promise<SellerDetails> {
    const b = await prisma.business.findUnique({ where: { id: PLATFORM_BUSINESS_ID }, select: { gstin: true, invoiceAddress: true, invoiceEmail: true } });
    return { gstin: b?.gstin ?? null, address: b?.invoiceAddress ?? null, email: b?.invoiceEmail ?? null };
  },

  async save(raw: Record<string, unknown>): Promise<{ ok: true; value: SellerDetails } | { ok: false; errors: SellerDetailsErrors }> {
    const c = checkSellerDetails(raw);
    if (!c.ok) return c;
    await prisma.business.update({ where: { id: PLATFORM_BUSINESS_ID }, data: { gstin: c.value.gstin, invoiceAddress: c.value.address, invoiceEmail: c.value.email } });
    return c;
  },
};
