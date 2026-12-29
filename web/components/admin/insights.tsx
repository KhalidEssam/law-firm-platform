import { z } from 'zod';
import { translate } from '@/lib/content';
import { reports } from '@/lib/admin/access';
import type { Props } from '@/lib/admin/context';
import { report, count, id } from '@/lib/admin/contracts';
import { read } from '@/lib/support/context';
import { when } from '../portal/queues';
import { Form, Message } from './form';
import {
  Row,
  Stats,
  Field,
  Panel,
  Filter,
  Data,
  label,
  paramsOf,
} from './shared';

export async function Dashboard({ lang, ctx }: Props) {
  if (!ctx.can('dashboard')) return null;
  const t = translate(lang),
    metric = z.object({ count, sum: z.number().nullable() });
  const res = await read(
    ctx.send(
      '/dashboard/admin/summary',
      z.object({
        generatedAt: z.string(),
        last30Days: z.object({
          requestsCreated: metric,
          requestsCompleted: metric,
        }),
      }),
    ),
  );
  if (!res.ok) return <Message lang={lang} status={res.status} />;
  const value = (m: z.infer<typeof metric>) =>
    m.count && m.sum !== null ? m.sum : t('No data', 'لا توجد بيانات');
  return (
    <section className="admin-summary">
      <div className="portal-line">
        <h2>{t('Last 30 days', 'آخر ٣٠ يومًا')}</h2>
        <small>
          {t('Updated', 'آخر تحديث')} ·{' '}
          <bdi>{when(lang, res.data.generatedAt)}</bdi>
        </small>
      </div>
      <Stats
        items={[
          [
            t('Requests created', 'طلبات جديدة'),
            value(res.data.last30Days.requestsCreated),
          ],
          [
            t('Requests completed', 'طلبات مكتملة'),
            value(res.data.last30Days.requestsCompleted),
          ],
        ]}
      />
    </section>
  );
}
async function Trend({
  ctx,
  lang,
  metricName,
  startDate,
  endDate,
}: Pick<Props, 'ctx' | 'lang'> & {
  metricName: string;
  startDate: string;
  endDate: string;
}) {
  const t = translate(lang);
  const range = { metricName, startDate, endDate };
  const interval =
    Date.parse(endDate) - Date.parse(startDate) > 90 * 86400000
      ? 'month'
      : 'day';
  const [summary, series] = await Promise.all([
    read(
      ctx.send(
        '/analytics/metrics/aggregate',
        z.object({
          metricName: z.literal(metricName),
          count,
          sum: z.number().nullable(),
          avg: z.number().nullable(),
        }),
        'POST',
        range,
      ),
    ),
    read(
      ctx.send(
        '/analytics/metrics/timeseries',
        z.object({
          metricName: z.literal(metricName),
          dataPoints: z.array(
            z.object({
              timestamp: z.iso.datetime({ offset: true }),
              value: z.number(),
            }),
          ),
        }),
        'POST',
        { ...range, interval },
      ),
    ),
  ]);
  const missing = t('No data', 'لا توجد بيانات');
  const number = (n: number | null) =>
    n === null ? missing : n.toLocaleString(lang);
  const points = series.ok ? series.data.dataPoints : [];
  const scale = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  return (
    <>
      {summary.ok ? (
        <Stats
          items={[
            [t('Samples', 'العينات'), summary.data.count],
            [
              t('Sum', 'المجموع'),
              summary.data.count ? number(summary.data.sum) : missing,
            ],
            [
              t('Mean', 'المتوسط'),
              summary.data.count ? number(summary.data.avg) : missing,
            ],
          ]}
        />
      ) : (
        <Message lang={lang} status={summary.status} />
      )}
      {series.ok ? (
        <Panel
          title={
            interval === 'day'
              ? t('Daily trend', 'الاتجاه اليومي')
              : t('Monthly trend', 'الاتجاه الشهري')
          }
          open
        >
          {points.length
            ? points.map((p, i) => (
                <div className="admin-point" key={i}>
                  <time dateTime={p.timestamp}>
                    {new Date(p.timestamp).toLocaleDateString(lang, {
                      timeZone: 'UTC',
                    })}
                  </time>
                  <span aria-hidden="true">
                    <i
                      style={{
                        width: (Math.abs(p.value) / scale) * 100 + '%',
                        background: p.value < 0 ? '#903523' : 'var(--bronze)',
                      }}
                    />
                  </span>
                  <bdi>{number(p.value)}</bdi>
                </div>
              ))
            : missing}
        </Panel>
      ) : (
        <Message lang={lang} status={series.status} />
      )}
    </>
  );
}
export async function Insights({
  ctx,
  lang,
  query,
  metrics,
}: Props & { metrics: boolean }) {
  const t = translate(lang),
    visible = reports.filter((k) => ctx.can('report:' + k)),
    generate = reports.filter((k) => ctx.can('generate:' + k));
  const start = z.iso.date().safeParse(query.from).data,
    end = z.iso.date().safeParse(query.to).data;
  const after = start && start + 'T00:00:00.000Z',
    before = end && end + 'T23:59:59.999Z';
  const filters = (
    <Filter
      lang={lang}
      reset={metrics ? 'analytics' : 'reports'}
      fields={
        <>
          {metrics ? (
            <Field
              name="metric"
              title={t('Metric name', 'اسم المؤشر')}
              optional
              value={query.metric}
            />
          ) : (
            <Field
              name="type"
              title={t('Report type', 'نوع التقرير')}
              optional
              options={visible}
              lang={lang}
              value={query.type}
            />
          )}
          <Field
            name="from"
            type="date"
            title={t('From (UTC)', 'من (UTC)')}
            optional
            value={start}
          />
          <Field
            name="to"
            type="date"
            title={t('Through (UTC)', 'حتى (UTC)')}
            optional
            value={end}
          />
        </>
      }
    />
  );
  const invalid =
    (query.from && !start) ||
    (query.to && !end) ||
    (start && end && start > end);
  if (metrics) {
    const metricName = query.metric?.trim().slice(0, 100);
    const result = invalid
      ? null
      : await read(
          ctx.send(
            '/analytics/metrics' +
              paramsOf(query, {
                metricName,
                startDate: after,
                endDate: before,
              }),
            z
              .object({
                data: z.array(
                  z.object({
                    id,
                    metricName: z.string(),
                    metricType: z.string(),
                    timestamp: z.string(),
                    value: z.number(),
                  }),
                ),
                total: count,
              })
              .transform((r) => ({ items: r.data, total: r.total })),
          ),
        );
    return (
      <>
        {filters}
        {metricName && after && before && !invalid ? (
          <Trend
            {...{ ctx, lang, metricName, startDate: after, endDate: before }}
          />
        ) : (
          <small>
            {t(
              'Enter a metric name and both dates to see a trend.',
              'أدخل اسم المؤشر وتاريخي البداية والنهاية لعرض الاتجاه.',
            )}
          </small>
        )}
        {result ? (
          <Data lang={lang} query={query} result={result}>
            {(m) => (
              <Row
                key={m.id}
                title={<bdi>{m.metricName}</bdi>}
                detail={
                  when(lang, m.timestamp) + ' · ' + label(lang, m.metricType)
                }
                tag={m.value.toLocaleString(lang)}
              />
            )}
          </Data>
        ) : (
          <Message lang={lang} status={400} />
        )}
      </>
    );
  }
  const type = visible.find((k) => k === query.type);
  const result =
    visible.length && !invalid && (!query.type || type)
      ? await read(
          ctx.send(
            '/reports' +
              paramsOf(query, {
                reportType: type,
                generatedAfter: after,
                generatedBefore: before,
              }),
            z
              .object({
                data: report
                  .array()
                  .refine((items) =>
                    items.every(
                      (r) =>
                        visible.includes(r.reportType) &&
                        (!type || type === r.reportType),
                    ),
                  ),
                total: count,
              })
              .transform((r) => ({ items: r.data, total: r.total })),
          ),
        )
      : null;
  return (
    <>
      {generate.length > 0 && (
        <Panel
          title={t('Generate a report', 'إنشاء تقرير')}
          open={!visible.length}
        >
          <Form
            lang={lang}
            formKey={ctx.formKey}
            label={t('Generate', 'إنشاء')}
            base={{ op: 'generate' }}
            confirm={t(
              'Generate this report now?',
              'هل تريد إنشاء التقرير الآن؟',
            )}
          >
            <Field
              name="type"
              root
              title={t('Report type', 'نوع التقرير')}
              options={generate}
              lang={lang}
            />
            <Field
              name="name"
              title={t('Report name', 'اسم التقرير')}
              max={120}
            />
            <Field
              name="startDate"
              type="date"
              title={t('Start date', 'تاريخ البداية')}
            />
            <Field
              name="endDate"
              type="date"
              title={t('End date', 'تاريخ النهاية')}
            />
          </Form>
        </Panel>
      )}
      {visible.length > 0 && (
        <>
          {filters}
          {result ? (
            <Data lang={lang} query={query} result={result}>
              {(r) => (
                <Row
                  key={r.id}
                  title={<bdi>{r.name}</bdi>}
                  tag={label(lang, r.status)}
                  detail={
                    label(lang, r.reportType) +
                    ' · ' +
                    when(lang, r.generatedAt)
                  }
                >
                  {ctx.can('deleteReport:' + r.reportType) &&
                    ['completed', 'failed'].includes(r.status) && (
                      <Form
                        lang={lang}
                        formKey={ctx.formKey}
                        base={{
                          op: 'deleteReport',
                          id: r.id,
                          type: r.reportType,
                          generatedAt: r.generatedAt,
                        }}
                        label={t('Delete report', 'حذف التقرير')}
                        confirm={
                          t(
                            'Permanently delete this report?',
                            'هل تريد حذف التقرير نهائيًا؟',
                          ) +
                          ' ' +
                          r.name
                        }
                      />
                    )}
                </Row>
              )}
            </Data>
          ) : (
            <Message lang={lang} status={400} />
          )}
        </>
      )}
    </>
  );
}
