import BookerVendorInvoice from '@/components/vendorInvoice/BookerVendorInvoice';

// A vendor's invoice to the venue for a job of one of its events (22 Dec 2026). Loaded through the venue-scoped API.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Vendor invoice | Shaadi Shopping', robots: { index: false, follow: false } };

export default async function VenueVendorInvoicePage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  return (
    <div className="px-3 py-6 sm:px-6 print:p-0">
      <BookerVendorInvoice weddingId={id} invoiceId={invoiceId} />
    </div>
  );
}
