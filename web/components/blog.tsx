import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Newspaper, ArrowRight } from 'lucide-react';
import { firm, translate, type Language } from '@/lib/content';
import {
  blogPath,
  languages,
  pageNumber,
  pagePath,
  pageSize,
  structuredJson,
  type Post,
} from '@/lib/blog/model';
import {
  articleData,
  blogIntro,
  blogTitle,
  metadata,
  variants,
} from '@/lib/blog/seo';
import { storage, publicPost } from '@/lib/blog/storage';
import { Intro, TextLink } from './public';
import { Chapter } from './public-motion';
import { BlogBody } from './blog-body';
import '@/app/blog.css';

type Args = {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<{ page?: string | string[] }>;
};
const listing = cache(async (lang: Language, page: number) =>
  storage().list(lang, page),
);
const load = async (lang: Language, args: Args) => {
  const path = (await args.params).path ?? [];
  if (path.length > 1) notFound();
  if (path[0]) {
    const post = await publicPost(path[0]);
    if (!post?.[lang]) notFound();
    return { post, page: 1, items: [], available: variants(post) };
  }
  const page = pageNumber((await args.searchParams).page);
  if (!page) notFound();
  const items = await listing(lang, page);
  if (page > 1 && !items.length) notFound();
  const other = lang === 'en' ? 'ar' : 'en';
  const available = items.length
    ? page === 1 && (await listing(other, 1)).length
      ? [...languages]
      : [lang]
    : [];
  return { post: null, page, items, available };
};
export async function blogMetadata(lang: Language, args: Args) {
  const { page, post, available } = await load(lang, args);
  return metadata(lang, page, post, available);
}
function DateLabel({ date, lang }: { date: string; lang: Language }) {
  return (
    <time dateTime={date}>
      {new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
        dateStyle: 'long',
        timeZone: 'UTC',
      }).format(new Date(date))}
    </time>
  );
}
function Article({ post, lang }: { post: Post; lang: Language }) {
  const copy = post[lang]!,
    t = translate(lang);
  return (
    <article className="journal">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: structuredJson(articleData(lang, post)),
        }}
      />
      <Intro title={copy.title} icon={Newspaper}>
        <div className="byline">
          <Link href="/about">
            <bdi>{firm}</bdi>
          </Link>{' '}
          · <DateLabel date={post.publishedAt!} lang={lang} />
        </div>
      </Intro>
      <div className="journal-page">
        <Chapter>
          <Link className="journal-back" href={blogPath(lang)}>
            {blogTitle(lang)}
          </Link>
          <p className="story-deck">{copy.summary}</p>
          <BlogBody text={copy.body} />
          {post.updatedAt.slice(0, 10) !== post.publishedAt!.slice(0, 10) && (
            <p className="revised">
              {t('Updated', 'آخر تحديث')}{' '}
              <DateLabel date={post.updatedAt} lang={lang} />
            </p>
          )}
          <aside>
            <p>
              {t(
                'This article offers general information. For advice about your circumstances, speak with a lawyer.',
                'هذا المقال للمعلومات العامة. للحصول على مشورة تناسب ظروفك، تحدّث إلى محامٍ.',
              )}
            </p>
            <TextLink href="/consultations">
              {t('Legal consultations', 'الاستشارات القانونية')}
            </TextLink>
          </aside>
        </Chapter>
      </div>
    </article>
  );
}
export async function Blog({ lang, args }: { lang: Language; args: Args }) {
  const { page, post, items } = await load(lang, args);
  if (post) return <Article post={post} lang={lang} />;
  const t = translate(lang);
  return (
    <div className="journal">
      <Intro title={blogTitle(lang)} icon={Newspaper} text={blogIntro(lang)} />
      <div className="journal-list">
        {!items.length && (
          <div className="journal-empty">
            <p>
              {t(
                'There are no published articles in English yet.',
                'لا توجد مقالات منشورة بالعربية حتى الآن.',
              )}
            </p>
            <TextLink href="/services">
              {t('Explore legal services', 'تعرّف على الخدمات القانونية')}
            </TextLink>
          </div>
        )}
        {items.slice(0, pageSize).map((entry) => {
          const copy = entry[lang]!;
          return (
            <article key={entry.slug}>
              <Chapter>
                <Link className="journal-row" href={blogPath(lang, entry.slug)}>
                  <DateLabel date={entry.publishedAt!} lang={lang} />
                  <div>
                    <h2>{copy.title}</h2>
                    <p>{copy.summary}</p>
                  </div>
                  <ArrowRight size={25} aria-hidden="true" />
                </Link>
              </Chapter>
            </article>
          );
        })}
        <div className="journal-pager">
          {page > 1 && (
            <TextLink href={pagePath(lang, page - 1)}>
              {t('Newer articles', 'المقالات الأحدث')}
            </TextLink>
          )}
          {items.length > pageSize && (
            <TextLink href={pagePath(lang, page + 1)}>
              {t('Older articles', 'المقالات الأقدم')}
            </TextLink>
          )}
        </div>
      </div>
    </div>
  );
}
