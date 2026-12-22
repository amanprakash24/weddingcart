import { notFound } from 'next/navigation';
import { sharedPage } from '@/lib/auth/workingVendor';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorInvoiceService } from '@/services/vendorInvoice.service';
import VendorInvoiceDocument from '@/components/vendorInvoice/VendorInvoiceDocument';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Invoice | Shaadi Shopping', robots: { index: false, follow: false } };

// The vendor's OWN invoice (22 Dec 2026), made when they accepted the booking: for those who may see the business's money. Read in
// the business that booked them (lib/vendor/vendorWorkEntry.ts) — another vendor's invoice is simply not found.
async function VendorOwnInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const who = await sharedPage('weddings');
  if (!who.can('view_financials')) notFound();
  const { id } = await params;
  const inv = await vendorInvoiceService.forVendor(who.vendorId, id).catch(() => null);
  if (!inv) notFound();
  return (
    <div className="px-3 py-6 sm:px-6 print:p-0">
      <VendorInvoiceDocument invoice={inv} backHref="/vendor/payments" />
    </div>
  );
}

export default platformScoped(VendorOwnInvoicePage);
