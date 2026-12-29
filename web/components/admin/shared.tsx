import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { translate, type Language } from '@/lib/content';
import type { Props } from '@/lib/admin/context';
import { term } from '../records/shared';
import { Message } from './form';
import { adminLabel } from '@/lib/admin/labels';
export const label = (lang: Language, key: string) =>
  adminLabel(lang, key) ?? term(lang, key);
export function Field({
  name,
  title,
  value,
  optional = false,
  options,
  optionLabels,
  lang = 'en',
  format,
  root = false,
  dir,
  wide,
  max = 100,
  min = 0,
  type = 'text',
  hint,
  rows = 0,
}: {
  name: string;
  title: string;
  value?: string | number | null;
  optional?: boolean;
  options?: readonly string[];
  optionLabels?: Record<string, string>;
  lang?: Language;
  format?: string;
  root?: boolean;
  dir?: 'rtl' | 'ltr' | 'auto';
  wide?: boolean;
  max?: number;
  min?: number;
  type?: string;
  hint?: string;
  rows?: number;
}) {
  const props = {
    name,
    defaultValue: value ?? '',
    required: !optional,
    dir,
    'data-format': format,
    'data-scope': root ? 'root' : undefined,
  };
  return (
    <label className={'request-field' + (wide || rows ? ' span' : '')}>
      <span>
        {title}
        {!optional && <span aria-hidden="true"> *</span>}
      </span>
      {options ? (
        <select {...props}>
          {optional && <option value="">—</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {optionLabels?.[o] ?? label(lang, o)}
            </option>
          ))}
        </select>
      ) : rows ? (
        <textarea {...props} rows={rows} maxLength={max} />
      ) : type === 'number' ? (
        <input
          {...props}
          type={type}
          min={min}
          max={max}
          step={format === 'decimal' ? 'any' : 1}
        />
      ) : (
        <input {...props} type={type} maxLength={max} />
      )}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Panel({
  title,
  children,
  open = false,
}: {
  title: ReactNode;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="admin-panel" open={open}>
      <summary>
        {title}
        <ChevronDown size={18} />
      </summary>
      {children}
    </details>
  );
}
export function Filter({
  lang,
  fields,
  reset,
}: {
  lang: Language;
  fields: ReactNode;
  reset: string;
}) {
  const t = translate(lang);
  return (
    <form className="filters admin-filter">
      {fields}
      <button className="action">{t('Apply', 'تطبيق')}</button>
      <Link prefetch={false} href={'/admin/' + reset} className="text-link">
        {t('Clear', 'مسح')}
      </Link>
    </form>
  );
}
export function pageOf(query: Props['query']) {
  return /^[1-9]\d{0,3}$/.test(query.page || '') ? Number(query.page) : 1;
}
export function paramsOf(query: Props['query'], filters: Props['query'] = {}) {
  const p = new URLSearchParams({
    limit: '10',
    offset: String((pageOf(query) - 1) * 10),
  });
  for (const [key, value] of Object.entries(filters))
    if (value) p.set(key, value);
  return '?' + p.toString();
}
export function Data<T>({
  result,
  lang,
  query,
  children,
}: {
  result:
    | { ok: false; status: number }
    | { ok: true; data: { items: T[]; total?: number } };
  lang: Language;
  query?: Props['query'];
  children: (r: T, i: number) => ReactNode;
}) {
  if (!result.ok) return <Message lang={lang} status={result.status} />;
  const t = translate(lang),
    page = pageOf(query || {}),
    { items, total } = result.data;
  function href(n: number) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query || {})) if (v) p.set(k, v);
    p.set('page', String(n));
    return '?' + p;
  }
  return (
    <>
      <div className="portal-line admin-count">
        <small>
          {total !== undefined
            ? t('Total', 'الإجمالي') + ' · ' + total
            : t('Results', 'النتائج')}
        </small>
        {query && (
          <div className="pager">
            {page > 1 && (
              <Link prefetch={false} href={href(page - 1)}>
                {t('Previous', 'السابق')}
              </Link>
            )}
            <span>
              {t('Page', 'صفحة')} {page}
            </span>
            {(total === undefined
              ? items.length === 10
              : total > page * 10) && (
              <Link prefetch={false} href={href(page + 1)}>
                {t('Next', 'التالي')}
              </Link>
            )}
          </div>
        )}
      </div>
      {items.length ? (
        items.map(children)
      ) : (
        <div className="portal-box">
          {t('No matching records.', 'لا توجد سجلات مطابقة.')}
        </div>
      )}
    </>
  );
}
export function Row({
  title,
  detail,
  tag,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  tag?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article className="portal-box admin-row">
      <div className="portal-line">
        <h3>{title}</h3>
        {tag && <span className="state-tag">{tag}</span>}
      </div>
      {detail && <p>{detail}</p>}
      {children}
    </article>
  );
}
export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="admin-stats">
      {items.map(([key, v]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
