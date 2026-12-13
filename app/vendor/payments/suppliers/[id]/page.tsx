import SupplierDetail from '@/components/vendor/payments/SupplierDetail';

// One of the business's own suppliers (Money → Suppliers). Loaded through the venue-scoped API — another business's supplier is
// simply not found, and a member who may not see money is refused there.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Supplier | Shaadi Shopping', robots: { index: false, follow: false } };

export default async function VendorSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-5xl px-3 py-6 sm:px-6">
      <SupplierDetail id={id} />
    </div>
  );
}
