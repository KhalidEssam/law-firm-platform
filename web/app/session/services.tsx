import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  ChartColumn,
  Files,
  Phone,
  Scale,
  WalletCards,
} from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { serviceView } from '@/lib/auth/web-session';
import { areas, type Section } from '@/lib/auth/customer-services';
import { language } from '@/lib/locale';
import { translate, type Language } from '@/lib/content';
import { Notice } from './notice';
import styles from './customer.module.css';

const icons = {
  membership: WalletCards,
  quotas: ChartColumn,
  consultations: CalendarDays,
  opinions: Files,
  cases: Scale,
  calls: Phone,
};
function labels(lang: Language) {
  const tr = translate(lang);
  const titles = {
    membership: tr('My membership', 'عضويتي'),
    quotas: tr('Service allowances', 'حصص الخدمات'),
    consultations: tr('Consultations', 'الاستشارات'),
    opinions: tr('Legal opinions', 'الآراء القانونية'),
    cases: tr('Litigation cases', 'قضايا التقاضي'),
    calls: tr('Call requests', 'طلبات الاتصال'),
  };
  const words: Record<string, string> = {
    CONSULTATION: titles.consultations,
    LEGAL_OPINION: titles.opinions,
    LITIGATION: titles.cases,
    CALL_REQUEST: tr('Call minutes', 'دقائق المكالمات'),
    SERVICE_REQUEST: tr('General services', 'الخدمات العامة'),
    none: tr('No membership', 'لا توجد عضوية'),
    unavailable: tr('Unable to verify', 'تعذر التحقق'),
    legacy: tr('Historical plan under review', 'خطة سابقة قيد المراجعة'),
    active: tr('Active', 'نشطة'),
    paused: tr('Paused', 'متوقفة مؤقتًا'),
    expired: tr('Expired', 'منتهية'),
    pending_payment: tr('Awaiting payment', 'بانتظار السداد'),
    cancelled: tr('Cancelled', 'ملغاة'),
    revoked: tr('Revoked', 'مسحوبة'),
    draft: tr('Draft', 'مسودة'),
    pending: tr('Pending', 'قيد الانتظار'),
    confirmed: tr('Awaiting activation', 'بانتظار التفعيل'),
    applied: tr('Applied', 'تم التفعيل'),
    review: tr('Under review', 'قيد المراجعة'),
    monthly: tr('Monthly', 'شهري'),
    quarterly: tr('Quarterly', 'ربع سنوي'),
    yearly: tr('Yearly', 'سنوي'),
    excluded: tr('Not included', 'غير مشمولة'),
    unlimited: tr('Unlimited', 'غير محدودة'),
    exhausted: tr('No units left', 'نفدت الحصة'),
    finite: tr('Remaining', 'المتبقي'),
    assigned: tr('Assigned', 'تم الإسناد'),
    scheduled: tr('Scheduled', 'تمت الجدولة'),
    in_progress: tr('In progress', 'قيد التنفيذ'),
    quote_sent: tr('Quote sent', 'تم إرسال العرض'),
    quote_accepted: tr('Quote accepted', 'تم قبول العرض'),
    completed: tr('Completed', 'مكتمل'),
    disputed: tr('Disputed', 'محل نزاع'),
    closed: tr('Closed', 'مغلق'),
    no_show: tr('Missed', 'لم يتم الحضور'),
    rescheduled: tr('Rescheduled', 'أعيدت الجدولة'),
  };
  const date = (v: string) =>
    new Intl.DateTimeFormat(lang, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(v)) + ' UTC';
  return { tr, titles, words, date };
}
export async function WorkspaceLinks({
  access,
  lang,
}: {
  access: Partial<Record<Section, boolean>>;
  lang: Language;
}) {
  const { tr, titles, words } = labels(lang);
  const sections: Section[] = ['membership', 'quotas', ...areas];
  const links = await Promise.all(
    sections
      .filter((k) => access[k])
      .map(async (k) => {
        const Icon = icons[k];
        const view = k === 'quotas' ? null : await serviceView(k);
        const data = view?.ok ? view.data : null;
        const hint =
          data && 'tier' in data
            ? [data.tier, words[data.status]].filter(Boolean).join(' · ')
            : data && 'items' in data && 'page' in data
              ? data.items.length
                ? tr('Latest', 'الأحدث') + ' · ' + words[data.items[0].status]
                : tr('No requests', 'لا توجد طلبات')
              : null;
        return (
          <Link key={k} prefetch={false} href={'/session/' + k}>
            <Icon />
            <span>
              {titles[k]}
              {hint && <small className={styles.hint}>{hint}</small>}
            </span>
            <ArrowUpRight />
          </Link>
        );
      }),
  );
  return (
    <section className={styles.summary}>
      <h2>{tr('Plan and legal activity', 'الخطة والنشاط القانوني')}</h2>
      <nav className={styles.links}>{links}</nav>
    </section>
  );
}
export type ListProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export type DetailProps = { params: Promise<{ id: string }> };
export async function ServicePage({
  section,
  id,
  page = '1',
}: {
  section: Section;
  id?: string;
  page?: string | string[];
}) {
  if (typeof page !== 'string' || !/^[1-9]\d{0,3}$/.test(page)) notFound();
  const view = await serviceView(section, Number(page), id);
  const lang = await language();
  const { tr, titles, words, date } = labels(lang);
  const num = (v: number) => new Intl.NumberFormat(lang).format(v);
  const base = '/session/' + section;
  const row = (label: string, value: string) => (
    <div>
      <dt>{label}</dt>
      <dd>
        <bdi>{value}</bdi>
      </dd>
    </div>
  );
  const data = view.ok ? view.data : null;
  return (
    <>
      <Intro
        title={titles[section]}
        icon={icons[section]}
        text={
          section === 'quotas'
            ? tr(
                'Recorded usage for the current period. Monthly and annual caps both apply.',
                'الاستخدام المسجل للفترة الحالية. تسري الحدود الشهرية والسنوية معًا.',
              )
            : tr(
                'Read-only account records. Contact the firm if you need help.',
                'سجلات حسابك للعرض فقط. تواصل مع المكتب للمساعدة.',
              )
        }
      />
      <Reading>
        {!view.ok && <Notice lang={lang} error={view.error} />}
        {data && 'tier' in data && (
          <section className={styles.summary}>
            <h2>{words[data.status]}</h2>
            {data.status !== 'none' && (
              <dl className={styles.details}>
                {data.tier && row(tr('Plan', 'الخطة'), data.tier)}
                {data.cycle &&
                  row(tr('Billing cycle', 'دورة الفوترة'), words[data.cycle])}
                {data.startDate &&
                  row(tr('Start', 'البداية'), date(data.startDate))}
                {data.endDate && row(tr('End', 'النهاية'), date(data.endDate))}
                {row(
                  tr('Renewal preference', 'تفضيل التجديد'),
                  data.autoRenew ? tr('On', 'مفعّل') : tr('Off', 'متوقف'),
                )}
                {data.purchase &&
                  data.purchase !== 'applied' &&
                  row(
                    tr('Latest purchase', 'آخر عملية شراء'),
                    words[data.purchase],
                  )}
                {data.included.length > 0 &&
                  row(
                    tr('Included services', 'الخدمات المشمولة'),
                    data.included.map((c) => words[c]).join(' · '),
                  )}
              </dl>
            )}
            <Link className="text-link" prefetch={false} href="/session/quotas">
              {titles.quotas}
            </Link>
          </section>
        )}
        {data && 'items' in data && !('page' in data) && (
          <section className={styles.summary}>
            <h2>{words[data.status]}</h2>
            {data.status === 'active' &&
              data.items.map((q) => (
                <article className={styles.allowance} key={q.code}>
                  <h3>{words[q.code]}</h3>
                  <strong>
                    {words[q.state]}
                    {'remaining' in q && q.remaining !== null
                      ? ' · ' + num(q.remaining)
                      : ''}
                  </strong>
                  {'used' in q && (
                    <>
                      {q.limit !== null && q.limit > 0 && (
                        <progress
                          aria-label={words[q.code]}
                          value={Math.min(q.used + (q.reserved ?? 0), q.limit)}
                          max={q.limit}
                        />
                      )}
                      <p>
                        {!!q.reserved && (
                          <>
                            {tr('Reserved', 'المحجوز')} {num(q.reserved)} ·{' '}
                          </>
                        )}
                        {tr('Used', 'المستخدم')} {num(q.used)}
                        {q.limit !== null ? ' / ' + num(q.limit) : ''}{' '}
                        {q.unit === 'minutes'
                          ? tr('minutes', 'دقائق')
                          : tr('requests', 'طلبات')}
                      </p>
                      <small>
                        {date(q.startsAt)} – {date(q.endsAt)}
                      </small>
                    </>
                  )}
                </article>
              ))}
          </section>
        )}
        {data && 'page' in data && (
          <nav className={styles.links}>
            {!data.items.length && (
              <p>
                {tr('No records on this page.', 'لا توجد سجلات في هذه الصفحة.')}
              </p>
            )}
            {data.items.map((item) => (
              <Link key={item.id} href={base + '/' + item.id} prefetch={false}>
                <BriefcaseBusiness />
                <span>
                  <bdi>{item.reference}</bdi> · {words[item.status]}
                  <small className={styles.hint}>
                    {date(item.submittedAt)}
                  </small>
                </span>
                <ArrowUpRight />
              </Link>
            ))}
            {data.page > 1 && (
              <Link prefetch={false} href={base + '?page=' + (data.page - 1)}>
                {tr('Previous', 'السابق')}
              </Link>
            )}
            {data.hasMore && (
              <Link prefetch={false} href={base + '?page=' + (data.page + 1)}>
                {tr('Next', 'التالي')}
              </Link>
            )}
          </nav>
        )}
        {data && 'reference' in data && (
          <section className={styles.summary}>
            <h2>
              <bdi>{data.reference}</bdi>
            </h2>
            <dl className={styles.details}>
              {row(
                tr('Status', 'الحالة'),
                data.draft ? tr('Draft', 'مسودة') : words[data.status],
              )}
              {data.draft && (
                <>{row(tr('Subject', 'الموضوع'), data.draft.subject)}</>
              )}
              {row(
                data.draft
                  ? tr('Created', 'تاريخ الإنشاء')
                  : tr('Submitted', 'تاريخ التقديم'),
                date(data.submittedAt),
              )}
              {data.scheduledAt &&
                row(tr('Scheduled', 'الموعد'), date(data.scheduledAt))}
              {data.finishedAt &&
                row(
                  section === 'opinions'
                    ? tr('Delivered', 'تاريخ التسليم')
                    : section === 'cases'
                      ? tr('Closed', 'تاريخ الإغلاق')
                      : tr('Completed', 'تاريخ الإنجاز'),
                  date(data.finishedAt),
                )}
            </dl>
          </section>
        )}
        <nav className={styles.links}>
          {data && 'draft' in data && data.draft && (
            <>
              <Link prefetch={false} href={base + '/' + id + '/edit'}>
                {tr('Edit draft', 'تعديل المسودة')}
              </Link>
              <Link prefetch={false} href={base + '/' + id + '/submit'}>
                {tr('Review and submit', 'مراجعة وتقديم')}
              </Link>
            </>
          )}
          {id && (
            <Link prefetch={false} href={base}>
              {titles[section]}
            </Link>
          )}
          <Link prefetch={false} href="/session/dashboard">
            {tr('My dashboard', 'لوحة حسابي')}
          </Link>
        </nav>
      </Reading>
    </>
  );
}
