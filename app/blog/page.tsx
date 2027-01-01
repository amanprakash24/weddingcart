import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import BlogListClient, { BlogListView, type BlogListItem } from '@/components/BlogListClient';
import { blogService } from '@/services/blog.service';
import { blogCoverImage } from '@/lib/images/workingImage';
import { repairBlog } from '@/lib/blog/repairText';
import { withoutPastYear } from '@/lib/site/title';
import { JsonLd } from '@/components/JsonLd';
import { SITE_URL } from '@/lib/site/siteUrl';

const BASE_URL = SITE_URL;

export const metadata: Metadata = {
  title: 'Wedding Blog — Tips, Trends & Real Weddings',
  description:
    'Explore wedding tips, venue guides, bridal fashion trends, real wedding stories, and budget planning advice from India\'s top wedding planning experts.',
  keywords: [
    'wedding tips India', 'wedding planning advice', 'bridal fashion trends',
    'real wedding stories', 'wedding budget planning', 'venue guides India',
    'wedding traditions India', 'wedding photography tips',
  ],
  alternates: { canonical: `${BASE_URL}/blog` },
  openGraph: {
    title: 'Wedding Blog — Tips, Trends & Real Weddings',
    description:
      'Expert wedding advice, trends, and inspiration for couples planning their dream wedding in India.',
    url: `${BASE_URL}/blog`,
    type: 'website',
    locale: 'en_IN',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'ShaadiShopping Wedding Blog' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Wedding Blog — Tips, Trends & Real Weddings',
    description: 'Expert wedding advice, trends, and inspiration for couples planning their dream wedding in India.',
    images: ['/opengraph-image'],
  },
};

const blogCollectionJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'Wedding Blog — ShaadiShopping',
  description:
    'Expert wedding advice, trends, and inspiration for couples planning their dream wedding in India.',
  url: `${BASE_URL}/blog`,
  publisher: {
    '@type': 'Organization',
    name: 'ShaadiShopping',
    url: BASE_URL,
  },
};

export const revalidate = 3600; // a new post shows here within the hour; the list itself refreshes in the browser

const PER_PAGE = 9; // the same as the browser asks GET /api/blogs for

async function getPosts() {
  try {
    const { data } = await blogService.list({});
    return data.map(repairBlog);
  } catch {
    return [];
  }
}

export default async function BlogPage() {
  const posts = await getPosts();
  const first = posts.length > 0
    ? {
        blogs: posts.slice(0, PER_PAGE).map((b): BlogListItem => ({
          _id: b.id, title: b.title, slug: b.slug, excerpt: b.excerpt, coverImage: blogCoverImage(b.coverImage), author: b.author,
          category: b.category, publishedAt: b.publishedAt?.toISOString() ?? null, readTime: b.readTime,
        })),
        pages: Math.ceil(posts.length / PER_PAGE),
      }
    : null;

  return (
    <>
      <JsonLd data={blogCollectionJsonLd} />
      <Suspense fallback={<BlogListView initial={first} />}>
        <BlogListClient first={first} />
      </Suspense>
      {/* Every post, linked: the pages after the first are reached by a button, which search engines do not press. */}
      {posts.length > PER_PAGE && (
        <nav aria-labelledby="all-guides" className="bg-[#FFFCF7] pb-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <h2 id="all-guides" className="mb-4 font-playfair text-2xl font-bold text-[#1C0A12]">All our guides</h2>
            <ul className="grid gap-x-8 sm:grid-cols-2">
              {posts.map((p) => (
                <li key={p.id} className="border-b border-[#E8D4A0]/50">
                  <Link href={`/blog/${p.slug}`} className="block py-3 text-sm text-[#4A3B30] hover:text-[#8B1A4A]">{withoutPastYear(p.title)}</Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      )}
    </>
  );
}
