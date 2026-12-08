import ApplicationReviewClient from '@/components/admin/ApplicationReviewClient';

export const metadata = {
  title: 'Review application — Admin',
  robots: { index: false, follow: false },
};

// One vendor registration's review page (vendor registration plan, PR 7). The page holds no data itself: everything comes from
// /api/vendor-applications/[id]/review, which lets only the team in.
export default async function ApplicationReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ApplicationReviewClient id={id} />;
}
