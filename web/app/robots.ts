import type { MetadataRoute } from 'next';
import { origin } from '@/lib/blog/seo';
export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots {
  if (process.env.PUBLIC_CATALOG_PREVIEW === 'true')
    return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/auth/' },
    sitemap: origin + '/sitemap.xml',
  };
}
