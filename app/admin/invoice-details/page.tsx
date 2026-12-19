import InvoiceDetailsClient from '@/components/admin/InvoiceDetailsClient';

export const metadata = { title: 'Invoice details | Admin', robots: { index: false, follow: false } };

// Shaadi Shopping's own GST number, address and email on its invoices (19 Dec 2026). The API refuses everyone but the founder.
export default function AdminInvoiceDetailsPage() {
  return <InvoiceDetailsClient />;
}
