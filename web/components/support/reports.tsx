import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  ChartNoAxesColumn,
  Clock,
  Inbox,
  ListChecks,
  AlertCircle,
  UserRound,
} from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { term } from '@/components/records/shared';
import { uuid } from '@/lib/records/contracts';
import { read, type Staff } from '@/lib/support/context';
import { clean, period, type Query } from '@/lib/support/contracts';
import { AgentField, Dates, Failure } from './shared';

type Props = { lang: Language; ctx: Staff; query: Query };
function Metrics({
  lang,
  entries,
}: {
  lang: Language;
  entries: [typeof Inbox, string, number][];
}) {
  return (
    <div className="desk-metrics">
      {entries.map(([Icon, title, value]) => (
        <div key={title}>
          <Icon size={22} />
          <span>{title}</span>
          <strong>{value.toLocaleString(lang)}</strong>
        </div>
      ))}
    </div>
  );
}
export async function Workload({ lang, ctx, query }: Props) {
  const t = translate(lang),
    { rights, api } = ctx;
  const agent = query.agent;
  if (agent !== undefined && !rights.supervisor) redirect('/access-denied');
  const invalid = agent !== undefined && !uuid.safeParse(agent).success;
  const result =
    !invalid && (typeof agent === 'string' || rights.agent)
      ? await read(
          api.workload(
            typeof agent === 'string' ? agent.toLowerCase() : undefined,
          ),
        )
      : null;
  const selected = result?.ok && agent ? result.data.assignedTo : undefined;
  return (
    <>
      {rights.supervisor && (
        <form className="desk-agent" action="/support/workload">
          <AgentField lang={lang} value={selected} />
          <button className="action">
            {t('View workload', 'عرض عبء العمل')}
          </button>
          {rights.agent && agent && (
            <Link
              className="text-link"
              href="/support/workload"
              prefetch={false}
            >
              {t('My workload', 'عبء عملي')}
            </Link>
          )}
        </form>
      )}
      {invalid && (
        <p role="alert">
          {t('Enter a valid agent ID.', 'أدخل معرّف موظف صحيحًا.')}
        </p>
      )}
      {result &&
        (!result.ok ? (
          <Failure
            lang={lang}
            status={result.status}
            path="/support/workload"
          />
        ) : (
          <>
            <div className="portal-line">
              <h2>
                {selected
                  ? t('Agent workload', 'عبء عمل الموظف')
                  : t('My workload', 'عبء عملي')}
              </h2>
              <Link
                prefetch={false}
                className="text-link"
                href={
                  '/support/queue?view=' +
                  (selected ? 'agent&agent=' + selected : 'mine')
                }
              >
                {t('View assigned tickets', 'عرض التذاكر المسندة')}
                <ArrowRight size={17} />
              </Link>
            </div>
            <Metrics
              lang={lang}
              entries={[
                [Inbox, t('Open', 'مفتوحة'), result.data.open],
                [
                  Clock,
                  t('In progress', 'قيد التنفيذ'),
                  result.data.inProgress,
                ],
                [
                  ListChecks,
                  t('Active tickets', 'التذاكر النشطة'),
                  result.data.total,
                ],
              ]}
            />
            {!result.data.total && (
              <p className="desk-note">
                {t(
                  'No active tickets in this workload.',
                  'لا توجد تذاكر نشطة ضمن عبء العمل هذا.',
                )}
              </p>
            )}
          </>
        ))}
    </>
  );
}
export async function Statistics({ lang, ctx, query }: Props) {
  if (!ctx.rights.report) redirect('/access-denied');
  const t = translate(lang);
  const dates = period.safeParse(clean(query));
  const result = await read(ctx.api.statistics(clean(query)));
  const path = '/support/statistics';
  const form = (
    <form className="desk-period" action={path}>
      <Dates lang={lang} q={dates.data ?? {}} />
      <button className="action">{t('Apply period', 'تطبيق الفترة')}</button>
      <Link prefetch={false} className="text-link" href={path}>
        {t('All time', 'كل الفترات')}
      </Link>
      <small>
        {t(
          'Filter by creation date in UTC. Select up to 366 days.',
          'التصفية حسب تاريخ الإنشاء بالتوقيت العالمي. اختر فترة لا تتجاوز ٣٦٦ يومًا.',
        )}
      </small>
    </form>
  );
  if (!result.ok)
    return (
      <>
        {form}
        <Failure
          lang={lang}
          status={result.status}
          path={
            result.status === 400
              ? path
              : path + '?' + new URLSearchParams(dates.data)
          }
        />
      </>
    );
  const s = result.data,
    total = s.totalOpen + s.totalInProgress + s.totalResolved + s.totalClosed;
  const groups: [string, Record<string, number>][] = [
    [
      t('By status', 'حسب الحالة'),
      {
        open: s.totalOpen,
        in_progress: s.totalInProgress,
        resolved: s.totalResolved,
        closed: s.totalClosed,
      },
    ],
    [t('By priority', 'حسب الأولوية'), s.byPriority],
    [t('By category', 'حسب الفئة'), s.byCategory],
  ];
  return (
    <>
      {form}
      <Metrics
        lang={lang}
        entries={[
          [ChartNoAxesColumn, t('Total tickets', 'إجمالي التذاكر'), total],
          [
            UserRound,
            t('Unassigned active tickets', 'تذاكر نشطة غير مسندة'),
            s.unassignedCount,
          ],
          [AlertCircle, t('Overdue', 'متأخرة'), s.overdueCount],
        ]}
      />
      <div className="desk-note desk-average">
        <Clock size={19} />
        {t('Average resolution time', 'متوسط وقت الحل')}{' '}
        <strong>
          {s.averageResolutionTimeHours === null
            ? t('Unavailable', 'غير متاح')
            : s.averageResolutionTimeHours.toLocaleString(lang, {
                maximumFractionDigits: 2,
              }) +
              ' ' +
              t('hours', 'ساعة')}
        </strong>
      </div>
      {!total ? (
        <div className="portal-box">
          {t(
            'No tickets created during this period.',
            'لم تُنشأ تذاكر خلال هذه الفترة.',
          )}
        </div>
      ) : (
        <div className="desk-charts">
          {groups.map(([name, counts]) => (
            <section key={name}>
              <h2>{name}</h2>
              {Object.entries(counts).map(([key, count]) => (
                <div className="desk-bar" key={key}>
                  <span>{term(lang, key)}</span>
                  <strong>{count.toLocaleString(lang)}</strong>
                  <progress
                    aria-label={term(lang, key)}
                    value={count}
                    max={total}
                  />
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
