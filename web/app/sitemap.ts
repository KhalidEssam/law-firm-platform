import type { MetadataRoute } from 'next';
import { services } from '@/lib/content';
import { storage } from '@/lib/blog/storage';
import { languages, blogPath } from '@/lib/blog/model';
import { alternateUrls, origin } from '@/lib/blog/seo';

export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.PUBLIC_CATALOG_PREVIEW === 'true') return [];
  const urls: MetadataRoute.Sitemap = [
    '/',
    '/about',
    '/services',
    '/contact',
    '/help',
    ...services.map((s) => '/' + s.slug),
  ].map((path) => ({ url: origin + path }));
  const entries = await storage().entries();
  const indexes = languages.filter((l) => entries.some((entry) => entry[l]));
  for (const lang of indexes)
    urls.push({
      url: origin + blogPath(lang),
      alternates: { languages: alternateUrls(indexes) },
    });
  for (const post of entries) {
    const locales = languages.filter((l) => post[l]);
    for (const lang of locales)
      urls.push({
        url: origin + blogPath(lang, post.slug),
        lastModified: post.updatedAt,
        alternates: { languages: alternateUrls(locales, post.slug) },
      });
  }
  return urls;
}
