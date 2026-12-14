import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site/siteUrl';

const BASE_URL = SITE_URL;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/admin/*',
        '/api',
        '/api/*',
        '/cart',
        '/proposal',
        '/proposal/*',
        '/quotation',
        '/quotation/*',
        '/customer$',
        '/customer/*',
        '/vendor$',
        '/vendor/*',
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
