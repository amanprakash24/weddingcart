import VendorResumeClient from '@/components/VendorResumeClient';

// The vendor's own link after "Request info" (vendor registration plan, PR 7). Never indexed; the page holds no data itself —
// the signed link is checked by /api/vendor-applications/resume/[token].
export const metadata = {
  title: 'Add your details — Shaadi Shopping',
  robots: { index: false, follow: false },
};

export default async function VendorResumePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <VendorResumeClient token={token} />;
}
