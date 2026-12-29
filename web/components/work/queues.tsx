import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import {
  CalendarClock,
  CalendarCheck,
  CalendarX,
  ChevronRight,
  FolderOpen,
  ArrowRight,
} from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import {
  Status,
  Unavailable,
  service,
  when,
  word,
} from '@/components/portal/queues';
import { load, type Professional } from '@/lib/work/context';
import { routes } from '@/lib/work/access';
import { reference, type Matter } from '@/lib/portal/records';
import { statuses, type Kind } from '@/lib/portal/access';
import { TimeFields } from './forms';

export type Query = Record<string, string | string[] | undefined>;
type Props = { ctx: Professional; lang: Language; query: Query };
const base = '/work/assignments';
const path = (kind: Kind) => base + '?service=' + routes[kind];
function pageNumber(query: Query) {
  const page = query.page ?? '1';
  if (typeof page !== 'string' || !/^([1-9]\d{0,3}|10000)$/.test(page))
    notFound();
  return Number(page);
}
function Pager({
  lang,
  page,
  more,
  href,
}: {
  lang: Language;
  page: number;
  more: boolean;
  href: string;
}) {
  const t = translate(lang),
    url = href + (href.includes('?') ? '&' : '?') + 'page=';
  if (!more && page === 1) return null;
  return (
    <div className="pager">
      {page > 1 && <a href={url + (page - 1)}>{t('Previous', 'السابق')}</a>}
      {t('Page', 'الصفحة')} {page}
      {more && page < 10000 && (
        <a href={url + (page + 1)}>{t('Next', 'التالي')}</a>
      )}
    </div>
  );
}
function Rows({
  lang,
  items,
  agenda = false,
}: {
  lang: Language;
  items: { kind: Kind; r: Matter }[];
  agenda?: boolean;
}) {
  const t = translate(lang);
  return (
    <div className="portal-box queue">
      {items.length === 0 && (
        <div className="queue-empty">
          <FolderOpen size={22} />
          {agenda
            ? t('No upcoming calls.', 'لا توجد مكالمات قادمة.')
            : t('No assignments to show.', 'لا توجد مهام لعرضها.')}
        </div>
      )}
      {items.map(({ kind, r }) => {
        const s = service(kind),
          Icon = agenda ? CalendarClock : s.icon;
        const deadline =
          r.scheduledAt || r.slaDeadline || r.requestedDeliveryDate;
        const date = deadline || r.assignedAt || r.createdAt;
        const label = r.scheduledAt
          ? t('Scheduled', 'الموعد')
          : deadline
            ? t('Due', 'الاستحقاق')
            : r.assignedAt
              ? t('Assigned', 'تاريخ الإسناد')
              : t('Created', 'تاريخ الإنشاء');
        return (
          <a
            className="matter-row"
            key={kind + r.id}
            href={'/work/' + routes[kind] + '/' + r.id}
          >
            <Icon size={23} />
            <div>
              <small>
                {s[lang].title} · <bdi>{reference(r)}</bdi>
              </small>
              <strong>
                <bdi>
                  {r.subject ||
                    r.title ||
                    (r.scheduledAt
                      ? when(lang, r.scheduledAt)
                      : t('Call request', 'طلب مكالمة'))}
                </bdi>
              </strong>
            </div>
            <small>
              {r.scheduledAt ? (
                r.scheduledDuration + ' ' + t('minutes', 'دقيقة')
              ) : (
                <>
                  {label} <bdi>{when(lang, date)}</bdi>
                </>
              )}
            </small>
            <Status lang={lang} r={r} professional />
            <ChevronRight size={18} />
          </a>
        );
      })}
    </div>
  );
}
async function queues(ctx: Professional) {
  const groups = (
    await Promise.all(
      ctx.visible.map(async (kind) => ({
        kind,
        q: await load(ctx.api.list(kind), true),
      })),
    )
  ).filter(({ q }) => q.ok || q.status !== 403);
  if (!groups.length) redirect('/access-denied');
  return groups;
}
function Services({
  groups,
  lang,
  selected,
}: {
  groups: Awaited<ReturnType<typeof queues>>;
  lang: Language;
  selected?: Kind;
}) {
  const t = translate(lang);
  return (
    <div
      role="navigation"
      aria-label={t('Assignments by service', 'المهام حسب الخدمة')}
      className={
        selected ? 'work-services work-tabs' : 'work-services work-tiles'
      }
    >
      {groups.map(({ kind, q }) => {
        const s = service(kind),
          Icon = s.icon;
        if (!q.ok && !selected)
          return (
            <div className="work-error" key={kind}>
              <strong>{s[lang].title}</strong>
              <Unavailable lang={lang} status={q.status} path={path(kind)} />
            </div>
          );
        return (
          <a
            key={kind}
            href={path(kind)}
            aria-current={selected === kind ? 'page' : undefined}
          >
            <Icon size={21} />
            <span>{s[lang].title}</span>
            {q.ok && (
              <bdi dir="ltr">
                {q.data.total ?? q.data.items.length + (q.data.more ? '+' : '')}
              </bdi>
            )}
          </a>
        );
      })}
    </div>
  );
}
export async function Overview({ lang, ctx }: Omit<Props, 'query'>) {
  const t = translate(lang);
  const groups = await queues(ctx);
  const rows = groups
    .flatMap(({ kind, q }) =>
      q.ok ? q.data.items.map((r) => ({ kind, r })) : [],
    )
    .sort(
      (a, b) =>
        Date.parse(b.r.assignedAt || b.r.createdAt) -
        Date.parse(a.r.assignedAt || a.r.createdAt),
    );
  return (
    <>
      <Services groups={groups} lang={lang} />
      <div className="portal-line">
        <h2>{t('Recent assignments', 'أحدث المهام')}</h2>
        <Link
          prefetch={false}
          className="text-link"
          href={base}
          aria-label={t('View all assignments', 'عرض الكل في المهام')}
        >
          {t('View all', 'عرض الكل')}
          <ArrowRight size={17} />
        </Link>
      </div>
      <Rows lang={lang} items={rows.slice(0, 6)} />
    </>
  );
}
export async function Assignments({ lang, query, ctx }: Props) {
  const t = translate(lang),
    page = pageNumber(query);
  const groups = await queues(ctx);
  const selected =
    query.service === undefined
      ? (groups.find((g) => g.q.ok) ?? groups[0])
      : groups.find(({ kind }) => routes[kind] === query.service);
  if (!selected) redirect('/access-denied');
  const { kind } = selected;
  const status = query.status ?? '';
  if (
    typeof status !== 'string' ||
    (status && (kind === 'calls' || !statuses[kind].includes(status)))
  )
    notFound();
  const q =
    page === 1 && !status
      ? selected.q
      : await load(ctx.api.list(kind, page, status));
  const href = path(kind) + (status ? '&status=' + status : '');
  return (
    <>
      {query.lost === '1' && (
        <p role="alert">
          {t(
            'This assignment is no longer available.',
            'لم تعد هذه المهمة متاحة.',
          )}
        </p>
      )}
      <Services groups={groups} lang={lang} selected={kind} />
      <div className="portal-line">
        <h2>{service(kind)[lang].title}</h2>
        {kind !== 'calls' && (
          <form className="filters" action={base}>
            <input type="hidden" name="service" value={routes[kind]} />
            <label htmlFor="status">{t('Status', 'الحالة')}</label>
            <select id="status" name="status" defaultValue={status}>
              <option value="">{t('All statuses', 'كل الحالات')}</option>
              {statuses[kind].map((s) => (
                <option key={s} value={s}>
                  {word(lang, s, true)}
                </option>
              ))}
            </select>
            <button className="action">{t('Apply', 'تطبيق')}</button>
          </form>
        )}
      </div>
      {q.ok ? (
        <>
          <Rows lang={lang} items={q.data.items.map((r) => ({ kind, r }))} />
          <Pager {...{ lang, page, href, more: q.data.more }} />
        </>
      ) : (
        <Unavailable lang={lang} status={q.status} path={href} />
      )}
    </>
  );
}
export async function Calendar({ lang, ctx, query }: Props) {
  const t = translate(lang),
    page = pageNumber(query);
  const result = await load(ctx.api.list('calls', page, '', true));
  if (!result.ok)
    return (
      <Unavailable lang={lang} status={result.status} path="/work/calendar" />
    );
  const slot =
    query.scheduledAt !== undefined
      ? await load(
          ctx.api.availability({
            scheduledAt: query.scheduledAt,
            durationMinutes: query.durationMinutes,
          }),
        )
      : null;
  return (
    <div className="matter-grid work-agenda">
      <div>
        <div className="work-agenda-heading">
          <h2>{t('Upcoming calls', 'المكالمات القادمة')}</h2>
          <a className="text-link" href="#availability">
            {t('My availability', 'أوقات تفرّغي')}
            <CalendarClock size={17} />
          </a>
        </div>
        <Rows
          lang={lang}
          items={result.data.items.map((r) => ({ kind: 'calls', r }))}
          agenda
        />
        <Pager
          lang={lang}
          page={page}
          more={result.data.more}
          href="/work/calendar"
        />
      </div>
      <aside id="availability" tabIndex={-1} className="portal-box next-steps">
        <h2>{t('My availability', 'أوقات تفرّغي')}</h2>
        <p>
          {t(
            'Check your calendar for conflicts. This does not reserve a time.',
            'تحقق من تعارض المواعيد في تقويمك. لا يؤدي التحقق إلى حجز موعد.',
          )}
        </p>
        <form className="request-form" action="/work/availability#availability">
          <TimeFields lang={lang} initial={slot?.ok ? slot.data : undefined} />
          <button className="action">
            {t('Check availability', 'التحقق من التفرّغ')}
          </button>
        </form>
        {slot &&
          (slot.ok ? (
            <div
              className={slot.data.isAvailable ? 'work-slot' : 'work-slot busy'}
              role="status"
            >
              <strong>
                {slot.data.isAvailable ? (
                  <>
                    <CalendarCheck size={19} />
                    {t('Available', 'متاح')}
                  </>
                ) : (
                  <>
                    <CalendarX size={19} />
                    {t('Time unavailable', 'الموعد غير متاح')}
                  </>
                )}
              </strong>
              <bdi>{when(lang, slot.data.scheduledAt)}</bdi> ·{' '}
              {slot.data.durationMinutes} {t('min', 'دقيقة')}
            </div>
          ) : slot.status === 400 ? (
            <p role="alert">
              {t(
                'Choose a future time and 15 to 120 minutes.',
                'اختر موعدًا مستقبليًا ومدة بين ١٥ و١٢٠ دقيقة.',
              )}
            </p>
          ) : (
            <Unavailable
              lang={lang}
              status={slot.status}
              path="/work/calendar"
            />
          ))}
      </aside>
    </div>
  );
}
