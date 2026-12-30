import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Plus, ArrowUpRight } from 'lucide-react';
import type { Props } from '@/lib/admin/context';
import { translate } from '@/lib/content';
import { blogPath, pageNumber, pageSize, slugSchema } from '@/lib/blog/model';
import { storage } from '@/lib/blog/storage';
import { Editor } from './blog-editor';
import '@/app/blog.css';
import '@/app/admin/blog.css';

export async function BlogAdmin({ ctx, lang, query }: Props) {
  const t = translate(lang),
    publisher = ctx.can('blog:publish');
  const store = storage();
  if (query.edit || query.new === '1') {
    const post =
      query.edit && slugSchema.safeParse(query.edit).success
        ? await store.get(query.edit, false)
        : null;
    if (query.edit && !post) notFound();
    return (
      <Editor
        lang={lang}
        post={post}
        formKey={ctx.formKey}
        publisher={publisher}
      />
    );
  }
  const page = pageNumber(query.page);
  if (!page) notFound();
  const posts = await store.list(null, page);
  if (page > 1 && !posts.length) notFound();
  return (
    <section className="desk">
      <div className="desk-line">
        <h2>{t('Articles', 'المقالات')}</h2>
        <Link className="desk-btn primary" href="/admin/blog?new=1">
          <Plus size={18} />
          {t('New article', 'مقال جديد')}
        </Link>
      </div>
      {query.done === 'saved' && (
        <p role="status">{t('Article saved.', 'تم حفظ المقال.')}</p>
      )}
      {query.done === 'deleted' && (
        <p role="status">{t('Article deleted.', 'تم حذف المقال.')}</p>
      )}
      {!publisher && (
        <p>
          {t(
            'You can create and edit drafts. A system administrator can publish or delete them.',
            'يمكنك إنشاء المسودات وتعديلها. يتولى مسؤول النظام النشر والحذف.',
          )}
        </p>
      )}
      {!posts.length && (
        <p>
          {t(
            'Create your first draft in English, Arabic or both.',
            'أنشئ أول مسودة بالعربية أو الإنجليزية أو باللغتين.',
          )}
        </p>
      )}
      {posts.slice(0, pageSize).map((post) => {
        const locale = post[lang] ? lang : post.en ? 'en' : 'ar';
        const title = post[locale]!.title;
        return (
          <article className="desk-entry" key={post.id}>
            <div>
              <p className="desk-meta">
                {post.published ? t('Published', 'منشور') : t('Draft', 'مسودة')}{' '}
                ·{' '}
                {[post.en ? 'EN' : '', post.ar ? 'AR' : '']
                  .filter(Boolean)
                  .join(' / ')}{' '}
                · {t('Updated', 'آخر تعديل')}{' '}
                {new Date(post.updatedAt).toLocaleDateString(
                  lang === 'ar' ? 'ar-EG' : 'en-GB',
                  { timeZone: 'UTC' },
                )}
              </p>
              <h3 dir="auto">{title}</h3>
            </div>
            <div className="desk-actions">
              {post.published && (
                <a className="desk-btn" href={blogPath(locale, post.slug)}>
                  {t('View', 'عرض')}
                  <ArrowUpRight size={15} />
                </a>
              )}
              {(!post.published || publisher) && (
                <Link
                  className="desk-btn"
                  href={'/admin/blog?edit=' + post.slug}
                >
                  {t('Edit', 'تعديل')}
                </Link>
              )}
            </div>
          </article>
        );
      })}
      <div className="desk-line">
        {page > 1 && (
          <Link className="desk-btn" href={'/admin/blog?page=' + (page - 1)}>
            {t('Previous', 'السابق')}
          </Link>
        )}
        {posts.length > pageSize && (
          <Link className="desk-btn" href={'/admin/blog?page=' + (page + 1)}>
            {t('Next', 'التالي')}
          </Link>
        )}
      </div>
    </section>
  );
}
