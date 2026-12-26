import ContentDeskClient from '@/components/admin/ContentDeskClient';

// The content desk (26 Dec 2026): Instagram, Facebook and the blog in one queue, founder only. Loads and saves through
// /api/admin/content (founder only, server-enforced); this page reads no data itself.
export const metadata = { title: 'Content | Admin', robots: { index: false, follow: false } };

export default async function AdminContentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v.slice(0, 200) : undefined);
  return <ContentDeskClient notice={{ connected: one(p.connected), error: one(p.error) }} />;
}
