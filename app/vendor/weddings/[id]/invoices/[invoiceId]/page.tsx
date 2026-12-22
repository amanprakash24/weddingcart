import VenueClientInvoice from '@/components/vendor/weddings/VenueClientInvoice';

// The venue's invoice to its customer for one of its events (22 Dec 2026): open, print / PDF, WhatsApp. Loaded venue-scoped.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Invoice | Shaadi Shopping', robots: { index: false, follow: false } };

export default async function VenueClientInvoicePage({ params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const { id, invoiceId } = await params;
  return (
    <div className="px-3 py-6 sm:px-6 print:p-0">
      <VenueClientInvoice weddingId={id} invoiceId={invoiceId} />
    </div>
  );
}
