import AreasAdminClient from '@/components/admin/AreasAdminClient';

export const metadata = {
  title: 'Areas — Admin',
  robots: { index: false, follow: false },
};

// The team's Areas list (10 Dec 2026): one list of localities per city. The API refuses anyone who cannot edit listings.
export default function AdminAreasPage() {
  return <AreasAdminClient />;
}
