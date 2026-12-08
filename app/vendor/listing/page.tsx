import ListingScreen from '@/components/vendor/listing/ListingScreen';

// "Your public listing" in Vendor OS (vendor registration plan, PR 8). The page reads no data itself: the screen loads and sends
// through the venue-scoped /api/vendor-os/listing.
export const metadata = { title: 'Your public listing | Shaadi Shopping', robots: { index: false, follow: false } };

export default function VendorListingPage() {
  return <ListingScreen />;
}
