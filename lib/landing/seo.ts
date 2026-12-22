import type { Metadata } from 'next';
import { SITE_URL } from '@/lib/site/siteUrl';
import type { LandingPage } from './pages';

export function landingMetadata(page: LandingPage): Metadata {
  const url = `${SITE_URL}${page.path}`;
  return {
    title: { absolute: page.title },
    description: page.description,
    keywords: page.keywords,
    alternates: { canonical: url },
    openGraph: { title: page.title, description: page.description, url, type: 'website', locale: 'en_IN', siteName: 'ShaadiShopping' },
    robots: { index: true, follow: true },
  };
}

/** Breadcrumb, FAQ and Service structured data for a landing page. */
export function landingSchemas(page: LandingPage) {
  const url = `${SITE_URL}${page.path}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: page.breadcrumb, item: url },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: page.faqs.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: page.h1,
      serviceType: page.service,
      description: page.description,
      url,
      areaServed: { '@type': 'State', name: 'Bihar' },
      provider: { '@type': 'Organization', name: 'ShaadiShopping', url: SITE_URL },
    },
  ];
}
