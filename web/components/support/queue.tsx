import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ChevronDown,
  ChevronRight,
  Filter,
  Inbox,
  ListFilter,
  Search,
} from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { term } from '@/components/records/shared';
import { when } from '@/components/portal/queues';
import { category } from '@/lib/records/contracts';
import { read, type Staff } from '@/lib/support/context';
import {
  quick,
  states,
  priorities,
  clean,
  filters,
  type View,
  type Query,
  type Filters,
} from '@/lib/support/contracts';
import { Dates, Failure, Flags } from './shared';

const base = '/support/queue';
function FilterForm({ lang, q }: { lang: Language; q: Filters }) {
  const t = translate(lang);
  const options = [
    ['status', t('Status', 'الحالة'), states.options],
    ['category', t('Category', 'الفئة'), category.options],
    ['priority', t('Priority', 'الأولوية'), priorities.options],
  ] as const;
  return (
    <form className="desk-filter" action={base}>
      <input type="hidden" name="view" value={q.view} />
      {q.view === 'all' ? (
        <>
          {options.map(([key, label, values]) => (
            <label className="request-field" key={key}>
              {label}
              <select name={key} defaultValue={q[key] ?? ''}>
                <option value="">{t('All', 'الكل')}</option>
                {values.map((v) => (
                  <option key={v} value={v}>
                    {term(lang, v)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="request-field">
            {t('Assignment', 'الإسناد')}
            <select name="isUnassigned" defaultValue={q.isUnassigned ?? ''}>
              <option value="">{t('All', 'الكل')}</option>
              <option value="true">{t('Unassigned', 'غير مسندة')}</option>
              <option value="false">{t('Assigned', 'مسندة')}</option>
            </select>
          </label>
          <Dates lang={lang} q={q} />
          <label className="request-field">
            {t('Sort by', 'ترتيب حسب')}
            <select name="orderBy" defaultValue={q.orderBy ?? 'createdAt'}>
              <option value="createdAt">{t('Created', 'تاريخ الإنشاء')}</option>
              <option value="updatedAt">{t('Updated', 'آخر تحديث')}</option>
              <option value="priority">{t('Priority', 'الأولوية')}</option>
              <option value="resolvedAt">{t('Resolved', 'تاريخ الحل')}</option>
            </select>
          </label>
          <label className="request-field">
            {t('Order', 'الترتيب')}
            <select name="orderDir" defaultValue={q.orderDir ?? 'desc'}>
              <option value="desc">{t('Descending', 'تنازلي')}</option>
              <option value="asc">{t('Ascending', 'تصاعدي')}</option>
            </select>
          </label>
        </>
      ) : (
        <label className="request-field">
          {t('Older than (days)', 'أقدم من (أيام)')}
          <input
            type="number"
            required
            name="maxAgeDays"
            min={1}
            max={3650}
            defaultValue={q.maxAgeDays ?? 3}
          />
        </label>
      )}
      <button className="action">
        <Filter size={17} />
        {t('Apply filters', 'تطبيق التصفية')}
      </button>
      <Link
        prefetch={false}
        className="text-link"
        href={base + '?view=' + q.view}
      >
        {t('Reset', 'إعادة ضبط')}
      </Link>
    </form>
  );
}

export async function Queue({
  lang,
  ctx,
  query,
}: {
  lang: Language;
  ctx: Staff;
  query: Query;
}) {
  const t = translate(lang),
    { api, rights } = ctx;
  const { notice, number, ...raw } = query;
  const names: Record<View, string> = {
    all: t('All tickets', 'كل التذاكر'),
    mine: t('Assigned to me', 'مسندة إليّ'),
    agent: t('Agent tickets', 'تذاكر الموظف'),
    active: t('Active', 'النشطة'),
    open: t('Open', 'المفتوحة'),
    unassigned: t('Unassigned', 'غير المسندة'),
    'high-priority': t('High priority', 'أولوية عالية'),
    overdue: t('Overdue', 'المتأخرة'),
    'requiring-attention': t('Needs attention', 'تحتاج إلى متابعة'),
  };
  const views: View[] = [];
  if (rights.agent) views.push('mine');
  if (rights.report) views.push('all', ...quick);
  const filter = filters.safeParse({ view: views[0], ...clean(raw) });
  const search = (
    <form role="search" className="desk-search" action={base}>
      <label htmlFor="ticket-number">{t('Ticket number', 'رقم التذكرة')}</label>
      <input
        id="ticket-number"
        name="number"
        required
        dir="ltr"
        maxLength={22}
        autoComplete="off"
        placeholder="TKT-ABC1-1234"
      />
      <button className="action">
        <Search size={18} />
        {t('Find ticket', 'بحث عن تذكرة')}
      </button>
    </form>
  );
  let heading;
  let content;
  if (number !== undefined) {
    if (typeof number !== 'string')
      return <Failure lang={lang} status={400} path={base} />;
    const result = await read(api.lookup(number));
    if (result.ok) redirect('/support/tickets/' + result.data);
    content =
      result.status === 400 ? (
        <p role="alert">
          {t(
            'Enter a valid ticket number, for example TKT-ABC1-1234.',
            'أدخل رقم تذكرة صحيحًا مثل TKT-ABC1-1234.',
          )}
        </p>
      ) : (
        <Failure lang={lang} status={result.status} path={base} />
      );
  } else if (!views.length && raw.view === undefined) {
    content = (
      <div className="portal-box">
        <p>
          {t(
            'Look up a ticket by its number or view an agent’s workload.',
            'ابحث برقم التذكرة أو راجع عبء عمل أحد موظفي الدعم.',
          )}
        </p>
      </div>
    );
  } else if (!filter.success)
    content = <Failure lang={lang} status={400} path={base} />;
  else {
    const q = filter.data;
    const shortcuts = (
      <div
        className="desk-tabs"
        role="navigation"
        aria-label={t('Queue views', 'قوائم التذاكر')}
      >
        {views.map((key) => (
          <Link
            prefetch={false}
            key={key}
            aria-current={q.view === key ? 'page' : undefined}
            href={base + '?view=' + key}
          >
            {names[key]}
          </Link>
        ))}
      </div>
    );
    const result = await read(api.list(q));
    heading = (
      <div className="portal-line">
        <h2>{names[q.view]}</h2>
        {result.ok && result.data.total !== undefined && (
          <small>
            {t('Matching tickets', 'التذاكر المطابقة')} ·{' '}
            {result.data.total.toLocaleString(lang)}
          </small>
        )}
        {result.ok && q.agent && (
          <Link
            className="text-link"
            prefetch={false}
            href={'/support/workload?agent=' + q.agent}
          >
            {t('Agent workload', 'عبء عمل الموظف')}
          </Link>
        )}
      </div>
    );
    const page = Number(q.page ?? 1);
    const href = (n: number) =>
      base + '?' + new URLSearchParams({ ...q, page: String(n) });
    content = (
      <>
        {views.length > 1 && (
          <>
            {shortcuts}
            <details className="desk-views" key={q.view}>
              <summary>
                <ListFilter size={18} />
                {t('Switch queue', 'تغيير قائمة التذاكر')}
                <ChevronDown size={17} />
              </summary>
              {shortcuts}
            </details>
          </>
        )}
        {(q.view === 'all' || q.view === 'overdue') && (
          <details
            className="desk-options"
            key={JSON.stringify(q)}
            open={
              q.view === 'overdue' ||
              Object.keys(q).some((k) => !['view', 'page'].includes(k))
            }
          >
            <summary>
              <Filter size={17} />
              {q.view === 'overdue'
                ? t('Ticket age', 'عمر التذكرة')
                : t('Filter and sort', 'التصفية والترتيب')}
              <ChevronDown size={17} />
            </summary>
            <FilterForm lang={lang} q={q} />
          </details>
        )}
        {!result.ok ? (
          <Failure
            lang={lang}
            status={result.status}
            path={result.status === 404 ? base : href(page)}
          />
        ) : (
          <>
            {result.data.hidden && (
              <p className="desk-personal">
                {result.data.total === undefined
                  ? t(
                      'Your personal tickets are hidden here.',
                      'تذاكرك الشخصية مخفية هنا.',
                    )
                  : t(
                      'The total includes your personal tickets, which are hidden here.',
                      'يشمل الإجمالي تذاكرك الشخصية المخفية هنا.',
                    )}
                {ctx.personal && (
                  <>
                    {' '}
                    <Link href="/portal/support" prefetch={false}>
                      {t('View my requests', 'عرض طلباتي')}
                    </Link>
                  </>
                )}
              </p>
            )}
            <div className="portal-box queue">
              {result.data.items.length ? (
                result.data.items.map((row) => (
                  <a
                    key={row.id}
                    className="desk-row"
                    href={'/support/tickets/' + row.id}
                  >
                    <div>
                      <small>
                        <bdi>{row.ticketNumber}</bdi> ·{' '}
                        {term(lang, row.category)}
                      </small>
                      <strong className="desk-subject">
                        <bdi>{row.subject}</bdi>
                      </strong>
                    </div>
                    <div>
                      <span className={'desk-priority ' + row.priority}>
                        {term(lang, row.priority)}
                      </span>
                      <small>
                        {row.assignedTo === ctx.self
                          ? names.mine
                          : row.isAssigned
                            ? t('Assigned', 'مسندة')
                            : names.unassigned}
                      </small>
                    </div>
                    <div>
                      <small>{t('Updated', 'آخر تحديث')}</small>
                      <small>
                        <bdi>{when(lang, row.updatedAt)}</bdi>
                      </small>
                    </div>
                    <Flags row={row} lang={lang} />
                    <ChevronRight size={18} />
                  </a>
                ))
              ) : (
                <div className="queue-empty">
                  <Inbox />
                  {t('No staff tickets to show.', 'لا توجد تذاكر دعم لعرضها.')}
                </div>
              )}
            </div>
            {(page > 1 || result.data.more) && (
              <div className="pager">
                {page > 1 && (
                  <Link prefetch={false} href={href(page - 1)}>
                    {t('Previous', 'السابق')}
                  </Link>
                )}
                {t('Page', 'الصفحة')} {page}
                {result.data.more && page < 10001 && (
                  <Link prefetch={false} href={href(page + 1)}>
                    {t('Next', 'التالي')}
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </>
    );
  }
  return (
    <>
      {notice === 'lost' && (
        <p role="alert">
          {t(
            'This ticket is no longer available.',
            'لم تعد هذه التذكرة متاحة.',
          )}
        </p>
      )}
      <div className="desk-heading">
        {heading}
        {search}
      </div>
      {content}
    </>
  );
}
