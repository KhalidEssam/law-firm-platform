'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { firm, translate, type Language } from '@/lib/content';
import { saveArticle } from '@/lib/blog/action';
import {
  blogPath,
  copySchema,
  languages,
  searchCopy,
  slugSchema,
  type Copy,
  type Post,
} from '@/lib/blog/model';
import { BlogBody } from '../blog-body';

const empty: Copy = {
  title: '',
  summary: '',
  body: '',
  seoTitle: '',
  description: '',
};
export function Editor({
  post,
  lang,
  formKey,
  publisher,
}: {
  post: Post | null;
  lang: Language;
  formKey: string;
  publisher: boolean;
}) {
  const t = translate(lang);
  const [slug, setSlug] = useState(post?.slug ?? '');
  const [locale, setLocale] = useState<Language>(
    !post || post[lang] ? lang : post.en ? 'en' : 'ar',
  );
  const [versions, setVersions] = useState({
    en: post?.en ?? empty,
    ar: post?.ar ?? empty,
  });
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const copy = versions[locale];
  const search = searchCopy(copy);
  const messages = {
    duplicate: t(
      'That address is already in use. Choose another slug.',
      'هذا الرابط مستخدم. اختر رابطًا آخر.',
    ),
    invalid: t(
      'Enter a title, a summary and the article text for each language you use.',
      'أدخل العنوان والملخص ونص المقال لكل لغة تستخدمها.',
    ),
    conflict: t(
      'This article has changed. Copy your edits before reloading.',
      'تغيّر المقال. انسخ تعديلاتك قبل إعادة التحميل.',
    ),
    denied: t(
      'You do not have permission to publish.',
      'ليست لديك صلاحية النشر.',
    ),
    failed: t(
      'Could not save changes. Please try again.',
      'تعذّر حفظ التغييرات. حاول مرة أخرى.',
    ),
  };
  const target = post ? { id: post.id, version: post.version } : null;
  function submit(mode: 'publish' | 'draft' | 'delete') {
    setError('');
    if (mode === 'delete' && target) {
      if (
        !window.confirm(
          t(
            'Permanently delete this article in all languages?',
            'هل تريد حذف المقال نهائيًا بكل اللغات؟',
          ),
        )
      )
        return;
      start(async () => {
        setError(
          messages[await saveArticle(formKey, { action: 'delete', ...target })],
        );
      });
      return;
    }
    if (!slugSchema.safeParse(slug).success) {
      setError(
        t(
          'Use lowercase English letters, numbers and single hyphens in the slug.',
          'استخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطات مفردة في الرابط.',
        ),
      );
      return;
    }
    const content: Record<Language, Copy | null> = { en: null, ar: null };
    for (const l of languages) {
      const value = versions[l];
      if (!Object.values(value).some((x) => x.trim())) continue;
      const parsed = copySchema.safeParse(value);
      if (!parsed.success) {
        setLocale(l);
        setPreview(false);
        setError(messages.invalid);
        return;
      }
      content[l] = parsed.data;
    }
    if (!content.en && !content.ar) {
      setPreview(false);
      setError(messages.invalid);
      return;
    }
    if (
      post?.published &&
      mode === 'draft' &&
      !window.confirm(
        t(
          'Unpublish this article in every language and save as a draft?',
          'إلغاء نشر كل ترجمات المقال وحفظه كمسودة؟',
        ),
      )
    )
      return;
    if (
      mode === 'publish' &&
      post?.published &&
      languages.some((l) => post[l] && !content[l]) &&
      !window.confirm(
        t(
          'Remove the cleared translation from the public site?',
          'هل تريد إزالة الترجمة المحذوفة من الموقع؟',
        ),
      )
    )
      return;
    start(async () => {
      setError(
        messages[
          await saveArticle(formKey, {
            action: 'save',
            target,
            slug,
            published: mode === 'publish',
            ...content,
          })
        ],
      );
    });
  }
  function field(name: keyof Copy, label: string, max: number, rows = 0) {
    const props = {
      name,
      value: copy[name],
      maxLength: max,
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) =>
        setVersions({
          ...versions,
          [locale]: { ...copy, [name]: e.target.value },
        }),
      lang: locale,
      dir: locale === 'ar' ? 'rtl' : 'ltr',
    };
    return (
      <label>
        {label}
        {rows ? <textarea {...props} rows={rows} /> : <input {...props} />}
        <small>
          {copy[name].length} / {max}
        </small>
      </label>
    );
  }
  return (
    <div className="desk">
      <div className="desk-line">
        <h2>
          {post
            ? t('Edit article', 'تعديل المقال')
            : t('New article', 'مقال جديد')}
        </h2>
        <Link className="desk-btn" href="/admin/blog">
          {t('All articles', 'جميع المقالات')}
        </Link>
      </div>
      <fieldset className="desk-editor" disabled={pending}>
        <label>
          {t('URL slug', 'مسار الرابط')}
          <input
            name="slug"
            dir="ltr"
            readOnly={!!post}
            maxLength={90}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="contract-review"
          />
          <small>
            {t(
              'The address is fixed after the first save.',
              'يثبت الرابط بعد الحفظ الأول.',
            )}
          </small>
        </label>
        <div className="desk-line">
          <div className="desk-actions">
            {languages.map((l) => (
              <button
                type="button"
                lang={l}
                key={l}
                onClick={() => setLocale(l)}
                className="desk-btn"
                aria-pressed={locale === l}
              >
                {l === 'en' ? 'English' : 'العربية'}
              </button>
            ))}
          </div>
          <button
            className="desk-btn"
            type="button"
            onClick={() => setPreview(!preview)}
          >
            {preview
              ? t('Continue editing', 'متابعة التحرير')
              : t('Preview', 'معاينة')}
          </button>
        </div>
        {preview ? (
          <div
            dir={locale === 'ar' ? 'rtl' : 'ltr'}
            lang={locale}
            className="desk-preview"
          >
            <h2>{copy.title}</h2>
            <p className="story-deck">{copy.summary}</p>
            <BlogBody text={copy.body} />
          </div>
        ) : (
          <>
            <p>
              {t(
                'Use one or both languages. Leave an unused translation completely blank.',
                'اكتب بلغة واحدة أو باللغتين. اترك الترجمة غير المستخدمة فارغة بالكامل.',
              )}
            </p>
            {field('title', t('Article title', 'عنوان المقال'), 140)}
            {field('summary', t('Summary', 'الملخص'), 320, 3)}
            <p>
              {t(
                'Separate paragraphs with a blank line. Start a heading with ## and a space, or each list item with a dash and a space.',
                'افصل الفقرات بسطر فارغ. ابدأ العنوان الفرعي بعلامتي ## ومسافة، وكل عنصر قائمة بشرطة ومسافة.',
              )}
            </p>
            {field('body', t('Article text', 'نص المقال'), 24000, 13)}
            <h3>{t('Search appearance', 'الظهور في البحث')}</h3>
            <p>
              {t(
                'The article title and summary are used unless you provide alternatives.',
                'يُستخدم عنوان المقال وملخصه ما لم تكتب بدائل.',
              )}
            </p>
            {field(
              'seoTitle',
              t('SEO title (optional)', 'عنوان البحث (اختياري)'),
              75,
            )}
            {field(
              'description',
              t('Meta description (optional)', 'وصف البحث (اختياري)'),
              180,
              3,
            )}
          </>
        )}
        <div
          className="desk-snippet"
          lang={locale}
          dir={locale === 'ar' ? 'rtl' : 'ltr'}
        >
          <bdi dir="ltr">target-firm.rwaq.app{blogPath(locale, slug)}</bdi>
          <strong>
            {search.title || '…'} | <bdi>{firm}</bdi>
          </strong>
          <p>{search.description}</p>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="desk-actions">
          <button className="desk-btn" onClick={() => submit('draft')}>
            {post?.published
              ? t('Unpublish to draft', 'إلغاء النشر وحفظ كمسودة')
              : t('Save draft', 'حفظ المسودة')}
          </button>
          {publisher && (
            <button
              className="desk-btn primary"
              onClick={() => submit('publish')}
            >
              {post?.published
                ? t('Update article', 'تحديث المقال')
                : t('Publish', 'نشر')}
            </button>
          )}
          {post && publisher && (
            <button
              className="desk-btn danger"
              onClick={() => submit('delete')}
            >
              {t('Delete article', 'حذف المقال')}
            </button>
          )}
        </div>
        {pending && <p role="status">{t('Saving…', 'جارٍ الحفظ…')}</p>}
      </fieldset>
    </div>
  );
}
