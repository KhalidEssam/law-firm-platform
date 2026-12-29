import Link from 'next/link';
import { ArrowRight, Plus, ChevronRight, FolderOpen } from 'lucide-react';
import { services, translate, type Language } from '@/lib/content';
import { allowed, statuses, type Kind } from '@/lib/portal/access';
import { reference, type Matter } from '@/lib/portal/records';
import { words } from '@/lib/portal/fields';
import type { Queue } from '@/lib/portal/api';
import type { Outcome } from '@/lib/auth/account';

export function service(kind: Kind) {
  return services.find(
    (s) => s.slug === (kind === 'opinions' ? 'legal-opinions' : kind),
  )!;
}
export function word(lang: Language, value: string, professional = false) {
  if (professional && value === 'quote_sent')
    return translate(lang)('Quote sent', 'تم إرسال عرض السعر');
  return Object.hasOwn(words, value)
    ? translate(lang)(...words[value])
    : value.replaceAll('_', ' ');
}
export function when(lang: Language, value: string) {
  return (
    new Intl.DateTimeFormat(lang, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(value)) + ' UTC'
  );
}
export function Status({
  lang,
  r,
  professional = false,
}: {
  lang: Language;
  r: Matter;
  professional?: boolean;
}) {
  return (
    <span
      className={
        'state-tag ' +
        (['completed', 'active', 'closed', 'paid'].includes(r.status)
          ? 'done'
          : '')
      }
    >
      {word(lang, r.status, professional)}
    </span>
  );
}
export function Unavailable({
  lang,
  status,
  path,
}: {
  lang: Language;
  status: number;
  path: string;
}) {
  const tr = translate(lang);
  return (
    <div className="portal-box" role="alert">
      <p>
        {status === 404
          ? tr('Request unavailable.', 'الطلب غير متاح.')
          : status === 429
            ? tr(
                'Please wait a few minutes before retrying.',
                'يرجى الانتظار بضع دقائق قبل إعادة المحاولة.',
              )
            : tr(
                'We could not load this information.',
                'تعذر تحميل هذه المعلومات.',
              )}
      </p>
      <a href={path} className="text-link">
        {status === 404
          ? tr('Back to requests', 'العودة إلى الطلبات')
          : tr('Try again', 'حاول مرة أخرى')}
      </a>
    </div>
  );
}
type Item = { kind: Kind; r: Matter };
function Rows({ lang, items }: { lang: Language; items: Item[] }) {
  const tr = translate(lang);
  return (
    <div className="portal-box queue">
      {items.length ? (
        items.map(({ kind, r }) => {
          const s = service(kind),
            Icon = s.icon;
          return (
            <Link
              prefetch={false}
              key={kind + r.id}
              className="matter-row"
              href={'/portal/' + kind + '/' + r.id}
            >
              <Icon size={24} />
              <div>
                <small>
                  {s[lang].title} · <bdi dir="ltr">{reference(r)}</bdi>
                </small>
                <strong>
                  <bdi>
                    {r.subject ||
                      r.title ||
                      (r.scheduledAt
                        ? tr('Scheduled for ', 'موعد المكالمة ') +
                          when(lang, r.scheduledAt)
                        : s[lang].title)}
                  </bdi>
                </strong>
              </div>
              <small>{when(lang, r.createdAt)}</small>
              <Status lang={lang} r={r} />
              <ChevronRight size={19} />
            </Link>
          );
        })
      ) : (
        <div className="queue-empty">
          <FolderOpen />
          <p>{tr('No requests to show.', 'لا توجد طلبات لعرضها.')}</p>
        </div>
      )}
    </div>
  );
}
type Group = { kind: Kind; queue: Outcome<Queue> };
export function Dashboard({
  lang,
  groups,
  all,
  grants,
}: {
  lang: Language;
  groups: Group[];
  all: boolean;
  grants: string[];
}) {
  const tr = translate(lang);
  const items = groups
    .flatMap(({ kind, queue }) =>
      queue.ok ? queue.data.items.map((r) => ({ kind, r })) : [],
    )
    .sort((a, b) => Date.parse(b.r.createdAt) - Date.parse(a.r.createdAt));
  return (
    <>
      {!all && (
        <section className="service-tiles">
          <h2>{tr('Legal services', 'الخدمات القانونية')}</h2>
          {groups.map(({ kind, queue }) => {
            const s = service(kind),
              Icon = s.icon,
              path = '/portal/' + kind;
            return (
              <div key={kind} className="service-tile">
                <Link className="service-link" prefetch={false} href={path}>
                  <Icon size={25} />
                  <div>
                    <h3>{s[lang].title}</h3>
                    {queue.ok && (
                      <small>
                        {typeof queue.data.total === 'number'
                          ? tr('Total requests', 'إجمالي الطلبات') +
                            ' · ' +
                            queue.data.total.toLocaleString(lang)
                          : tr(
                              'Call history and minutes',
                              'سجل المكالمات والدقائق',
                            )}
                      </small>
                    )}
                  </div>
                  <ChevronRight size={18} />
                </Link>
                {queue.ok ? (
                  allowed(grants, kind, 'create') && (
                    <Link
                      prefetch={false}
                      className="text-link"
                      aria-label={
                        tr('New request', 'طلب جديد') + ' · ' + s[lang].title
                      }
                      href={path + '/new'}
                    >
                      <Plus size={17} />
                      {tr('New request', 'طلب جديد')}
                    </Link>
                  )
                ) : (
                  <Unavailable lang={lang} path={path} status={queue.status} />
                )}
              </div>
            );
          })}
        </section>
      )}
      {all
        ? groups.map(({ kind, queue }) => (
            <section key={kind}>
              <div className="portal-line">
                <h2>{service(kind)[lang].title}</h2>
                <Link
                  prefetch={false}
                  className="text-link"
                  href={'/portal/' + kind}
                >
                  {tr('View list', 'عرض القائمة')} <ArrowRight size={18} />
                </Link>
              </div>
              {queue.ok ? (
                <Rows
                  lang={lang}
                  items={queue.data.items.map((r) => ({ kind, r }))}
                />
              ) : (
                <Unavailable
                  lang={lang}
                  status={queue.status}
                  path="/portal/requests"
                />
              )}
            </section>
          ))
        : groups.some((g) => g.queue.ok) && (
            <>
              <div className="portal-line">
                <h2>{tr('Recent requests', 'أحدث الطلبات')}</h2>
                <Link
                  prefetch={false}
                  className="text-link"
                  href="/portal/requests"
                >
                  {tr('All requests', 'كل الطلبات')} <ArrowRight size={18} />
                </Link>
              </div>
              <Rows lang={lang} items={items.slice(0, 5)} />
            </>
          )}
    </>
  );
}
export function PersonalList({
  lang,
  kind,
  queue,
  page,
  status,
  canCreate,
}: {
  lang: Language;
  kind: Kind;
  queue: Queue;
  page: number;
  status: string;
  canCreate: boolean;
}) {
  const tr = translate(lang),
    path = '/portal/' + kind;
  const href = (p: number) =>
    path + '?page=' + p + (status ? '&status=' + status : '');
  return (
    <>
      <div className="portal-line">
        {kind !== 'calls' ? (
          <form className="filters" action={path}>
            <label htmlFor="status">{tr('Status', 'الحالة')}</label>
            <select
              name="status"
              id="status"
              defaultValue={status}
              key={status}
            >
              <option value="">{tr('All statuses', 'كل الحالات')}</option>
              {statuses[kind].map((v) => (
                <option key={v} value={v}>
                  {word(lang, v)}
                </option>
              ))}
            </select>
            <button className="text-link">{tr('Filter', 'تصفية')}</button>
          </form>
        ) : (
          <h2>{tr('Call history', 'سجل المكالمات')}</h2>
        )}
        {canCreate && (
          <Link prefetch={false} className="action" href={path + '/new'}>
            <Plus size={19} />
            {tr('New request', 'طلب جديد')}
          </Link>
        )}
      </div>
      <Rows lang={lang} items={queue.items.map((r) => ({ kind, r }))} />
      <div className="pager">
        {page > 1 && (
          <Link prefetch={false} href={href(page - 1)}>
            {tr('Previous', 'السابق')}
          </Link>
        )}
        <small>
          {tr('Page', 'صفحة')} {page}
          {queue.total !== undefined &&
            ' · ' + tr('Total', 'الإجمالي') + ' ' + queue.total}
        </small>
        {queue.more && page < 100000 && (
          <Link prefetch={false} href={href(page + 1)}>
            {tr('Next', 'التالي')}
          </Link>
        )}
      </div>
    </>
  );
}
