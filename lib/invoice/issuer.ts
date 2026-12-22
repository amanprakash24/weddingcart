import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import { PLATFORM_BUSINESS_ID } from '@/lib/ownership/owned';
import { upiPayeeFrom, upiPayeeOf } from '@/lib/payments/upi';
import { SHAADI_PHONE_DISPLAY } from '@/lib/shaadiContact';
import type { PayTo } from '@/lib/invoice/document';

// Whose letterhead a wedding's documents carry, and where its customers pay (moved out of clientPortal.service.ts on 16 Dec 2026 so
// the staff money screen prints the very same invoice). Shaadi Shopping on its own weddings; the business itself on its own — never
// Shaadi Shopping's branding on a venue's document. Server only (reads the platform's UPI from the environment).

export type IssuerBusiness = { name: string; contactPhone: string | null; upiId: string | null; upiName: string | null; logoUrl: string | null; gstin: string | null; invoiceAddress?: string | null; invoiceEmail?: string | null } | null;

export function documentIssuer(businessId: string, biz: IssuerBusiness): { issuer: ReceiptIssuer; payTo: PayTo | null } {
  const isPlatform = businessId === PLATFORM_BUSINESS_ID;
  const ownPhone = biz?.contactPhone && /^[6-9]\d{9}$/.test(biz.contactPhone) ? `+91 ${biz.contactPhone.slice(0, 5)} ${biz.contactPhone.slice(5)}` : biz?.contactPhone ?? null;
  // address and email: what the business typed for its invoices (19 Dec 2026), printed under its logo
  const own = { address: biz?.invoiceAddress ?? null, email: biz?.invoiceEmail ?? null };
  const issuer: ReceiptIssuer = isPlatform
    ? { name: 'Shaadi Shopping', phone: SHAADI_PHONE_DISPLAY, isPlatform: true, logoUrl: null, gstin: biz?.gstin ?? null, ...own }
    : { name: biz?.name ?? 'Your venue', phone: ownPhone, isPlatform: false, logoUrl: biz?.logoUrl ?? null, gstin: biz?.gstin ?? null, ...own };
  const payee = isPlatform ? upiPayeeFrom({ SHAADI_UPI_ID: process.env.SHAADI_UPI_ID, SHAADI_UPI_NAME: process.env.SHAADI_UPI_NAME }) : biz ? upiPayeeOf(biz) : null;
  return { issuer, payTo: payee ? { upiId: payee.vpa, payee: payee.payee } : null };
}

export const ISSUER_BUSINESS_SELECT = { name: true, contactPhone: true, upiId: true, upiName: true, logoUrl: true, gstin: true, invoiceAddress: true, invoiceEmail: true } as const;
