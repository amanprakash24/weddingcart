import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui/PageSkeleton';
import CrmDashboardClient from '@/components/crm/CrmDashboardClient';

export const metadata = {
  title: 'CRM | ShaadiShopping Admin',
  robots: { index: false, follow: false },
};

export default function CrmPage() {
  return (
    <Suspense fallback={<PageSkeleton wide />}>
      <CrmDashboardClient />
    </Suspense>
  );
}
