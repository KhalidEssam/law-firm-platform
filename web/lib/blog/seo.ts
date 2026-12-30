import type { Metadata } from 'next';
import { firm, translate, type Language } from '../content';
import { blogPath, languages, pagePath, searchCopy, type Post } from './model';

export const origin = 'https://target-firm.rwaq.app';
export const blogTitle = (lang: Language) =>
  translate(lang)('Legal insights', 'رؤى قانونية');
export const blogIntro = (lang: Language) =>
  translate(lang)(
    'Practical guides and updates from the team at Target firm LLC.',
    'أدلة عملية ومستجدات قانونية من فريق Target firm LLC.',
  );
export function alternateUrls(locales: Language[], slug?: string) {
  return Object.fromEntries(
    locales.map((l) => [l, origin + blogPath(l, slug)]),
  );
}
export function metadata(
  lang: Language,
  page: number,
  post: Post | null,
  available: Language[],
): Metadata {
  const copy = post?.[lang];
  const label =
    blogTitle(lang) +
    (page > 1 ? translate(lang)(' · Page ', ' · صفحة ') + page : '');
  const { title, description } = copy
    ? searchCopy(copy)
    : { title: label, description: blogIntro(lang) };
  const canonical =
    origin + (post ? blogPath(lang, post.slug) : pagePath(lang, page));
  const alternates =
    page === 1 ? alternateUrls(available, post?.slug) : undefined;
  const images = [
    {
      url: origin + '/cairo-at-dusk.webp',
      width: 1900,
      height: 828,
      alt: translate(lang)('Cairo at dusk', 'القاهرة عند الغروب'),
    },
  ];
  const social = title + ' | ' + firm;
  return {
    title,
    description,
    alternates: { canonical, languages: alternates },
    robots: {
      index:
        available.includes(lang) &&
        process.env.PUBLIC_CATALOG_PREVIEW !== 'true',
      follow: true,
    },
    authors: [{ name: firm, url: origin + '/about' }],
    openGraph: {
      title: social,
      description,
      url: canonical,
      siteName: firm,
      locale: lang === 'en' ? 'en_US' : 'ar_EG',
      images,
      ...(post
        ? {
            type: 'article',
            publishedTime: post.publishedAt!,
            modifiedTime: post.updatedAt,
            authors: [origin + '/about'],
          }
        : { type: 'website' }),
    },
    twitter: {
      card: 'summary_large_image',
      title: social,
      description,
      images,
    },
  };
}
export function articleData(lang: Language, post: Post) {
  const copy = post[lang]!;
  const url = origin + blogPath(lang, post.slug);
  const organization = {
    '@type': 'Organization',
    name: firm,
    url: origin + '/about',
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        '@id': url + '#article',
        url,
        mainEntityOfPage: url,
        headline: copy.title,
        description: copy.summary,
        author: organization,
        publisher: organization,
        image: origin + '/cairo-at-dusk.webp',
        inLanguage: lang,
        datePublished: post.publishedAt,
        dateModified: post.updatedAt,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: translate(lang)('Home', 'الرئيسية'),
            item: origin + '/',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: blogTitle(lang),
            item: origin + blogPath(lang),
          },
          { '@type': 'ListItem', position: 3, name: copy.title, item: url },
        ],
      },
    ],
  };
}
export function variants(post: Post) {
  return languages.filter((l) => post[l]);
}
