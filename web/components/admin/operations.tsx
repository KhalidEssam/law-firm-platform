import { z } from 'zod';
import { assignable, requestPaths } from '@/lib/admin/api';
import Link from 'next/link';
import { translate } from '@/lib/content';
import { types } from '@/lib/admin/access';
import type { Props } from '@/lib/admin/context';
import { id, count, priorities, disputeActions } from '@/lib/admin/contracts';
import { read } from '@/lib/support/context';
import { invoice, transaction, refund, dispute } from '@/lib/records/contracts';
import { recordSchema, reference } from '@/lib/portal/records';
import { when } from '../portal/queues';
import { Form } from './form';
import {
  Row,
  Field,
  Panel,
  Filter,
  Data,
  label,
  paramsOf,
  pageOf,
} from './shared';

export async function Assignments({ ctx, lang, query }: Props) {
  const t = translate(lang);
  const result = ctx.can('workload')
    ? await read(
        ctx.send(
          '/admin/routing/providers/workload',
          z
            .object({
              providers: z.array(
                z.object({
                  providerId: id,
                  providerName: z.string(),
                  activeRequests: count,
                  pendingRequests: count,
                  inProgressRequests: count,
                  completedToday: count,
                  isAvailable: z.boolean(),
                }),
              ),
              total: count,
            })
            .transform((r) => ({ items: r.providers, total: r.total })),
        ),
      )
    : null;
  return (
    <>
      {['assign', 'reassign'].map((op) => {
        const options = types.filter((k) => ctx.can(op + ':' + k));
        if (!options.length) return null;
        const auto = op === 'assign',
          title = auto
            ? t('Auto-assign', 'إسناد تلقائي')
            : t('Reassign', 'إعادة الإسناد');
        return (
          <Panel
            key={op}
            title={title}
            open={!!query.id && options.some((k) => k === query.type)}
          >
            <Form
              lang={lang}
              formKey={ctx.formKey}
              base={{ op }}
              label={title}
              confirm={t('Confirm this assignment?', 'هل تؤكد هذا الإسناد؟')}
            >
              <Field
                name="requestType"
                title={t('Request type', 'نوع الطلب')}
                options={options}
                lang={lang}
                value={query.type}
              />
              <Field
                name="requestId"
                title={t('Request ID', 'معرّف الطلب')}
                dir="ltr"
                value={id.safeParse(query.id).data}
              />
              {!auto && (
                <>
                  <Field
                    name="newProviderId"
                    title={t('New provider ID', 'معرّف مقدم الخدمة الجديد')}
                    dir="ltr"
                    wide
                  />
                  <Field
                    name="reason"
                    title={t('Reason', 'السبب')}
                    rows={3}
                    max={500}
                  />
                </>
              )}
            </Form>
          </Panel>
        );
      })}
      {result && (
        <>
          <h2>{t('Provider workload', 'عبء عمل مقدمي الخدمة')}</h2>
          <Data lang={lang} result={result}>
            {(r) => (
              <Row
                key={r.providerId}
                title={<bdi>{r.providerName}</bdi>}
                tag={
                  r.isAvailable
                    ? t('Available', 'متاح')
                    : t('Unavailable', 'غير متاح')
                }
                detail={<bdi>{r.providerId}</bdi>}
              >
                {t('Active', 'نشط')} {r.activeRequests} ·{' '}
                {t('Pending', 'قيد الانتظار')} {r.pendingRequests} ·{' '}
                {t('In progress', 'قيد التنفيذ')} {r.inProgressRequests} ·{' '}
                {t('Completed today', 'اكتمل اليوم')} {r.completedToday}
              </Row>
            )}
          </Data>
        </>
      )}
    </>
  );
}
export async function Requests({ ctx, lang, query }: Props) {
  const t = translate(lang);
  const options = types.filter((k) => k !== 'service' && ctx.can('read:' + k));
  const type = options.find((k) => k === query.type) ?? options[0];
  if (!type || type === 'service') return null;
  const page = pageOf(query),
    pagination = type === 'call' ? paramsOf(query) : '?limit=10&page=' + page;
  const data = recordSchema.array();
  const response =
    type === 'call'
      ? z.object({ data, total: count })
      : z.object({ data, pagination: z.object({ total: count }) });
  const result = await read(
    ctx.send(
      requestPaths[type] + pagination,
      response.transform((r) => ({
        items: r.data,
        total: 'total' in r ? r.total : r.pagination.total,
      })),
    ),
  );
  return (
    <>
      <Filter
        reset="requests"
        lang={lang}
        fields={
          <Field
            name="type"
            title={t('Request type', 'نوع الطلب')}
            value={type}
            options={options}
            lang={lang}
          />
        }
      />
      <Data lang={lang} query={query} result={result}>
        {(r) => (
          <Row
            key={r.id}
            title={<bdi>{reference(r) || r.id}</bdi>}
            detail={when(lang, r.createdAt)}
            tag={label(lang, r.status)}
          >
            {ctx.can('direct:' + type) && assignable(type, r) && (
              <Panel title={t('Assign directly', 'إسناد مباشر')}>
                <Form
                  lang={lang}
                  formKey={ctx.formKey}
                  base={{
                    op: 'direct',
                    id: r.id,
                    requestType: type,
                    status: r.status,
                    updatedAt: r.updatedAt ?? undefined,
                  }}
                  label={t('Confirm assignment', 'تأكيد الإسناد')}
                  confirm={t(
                    'Assign this request now?',
                    'هل تريد إسناد هذا الطلب الآن؟',
                  )}
                >
                  <Field
                    root
                    wide
                    dir="ltr"
                    name="providerId"
                    title={
                      type === 'legal_opinion'
                        ? t('Lawyer ID', 'معرّف المحامي')
                        : t('Provider ID', 'معرّف مقدم الخدمة')
                    }
                  />
                </Form>
              </Panel>
            )}
            {(ctx.can('assign:' + type) || ctx.can('reassign:' + type)) && (
              <Link
                prefetch={false}
                className="text-link"
                href={'/admin/assignments?type=' + type + '&id=' + r.id}
              >
                {t('Open assignment tools', 'فتح أدوات الإسناد')}
              </Link>
            )}
          </Row>
        )}
      </Data>
    </>
  );
}
export async function Finance({
  ctx,
  lang,
  query,
  area,
}: Props & { area: 'billing' | 'disputes' | 'refunds' }) {
  const t = translate(lang),
    props = { lang, formKey: ctx.formKey };
  const options = ['invoices', 'transactions'].filter((k) =>
      ctx.can('read:' + k),
    ),
    type =
      area === 'billing'
        ? (options.find((k) => k === query.type) ?? options[0])
        : area;
  const path = '/billing/' + type + paramsOf(query);
  if (area === 'billing') {
    const result =
      type === 'invoices'
        ? await read(
            ctx.send(
              path,
              z
                .object({ invoices: invoice.array(), total: count })
                .transform((r) => ({ items: r.invoices, total: r.total })),
            ),
          )
        : await read(
            ctx.send(
              path,
              z
                .object({ transactions: transaction.array(), total: count })
                .transform((r) => ({ items: r.transactions, total: r.total })),
            ),
          );
    return (
      <>
        <Filter
          reset="billing"
          lang={lang}
          fields={
            <Field
              title={t('Ledger', 'السجل')}
              name="type"
              value={type}
              options={options}
              lang={lang}
            />
          }
        />
        <Data<z.infer<typeof invoice> | z.infer<typeof transaction>>
          result={result}
          query={query}
          lang={lang}
        >
          {(r) => (
            <Row
              key={r.id}
              title={
                'invoiceNumber' in r ? r.invoiceNumber : label(lang, r.type)
              }
              detail={
                <>
                  {when(lang, r.createdAt)} ·{' '}
                  <bdi>
                    {r.amount} {r.currency}
                  </bdi>
                </>
              }
              tag={label(lang, r.status)}
            >
              <small>
                <bdi>{r.id}</bdi>
              </small>
            </Row>
          )}
        </Data>
      </>
    );
  }
  if (area === 'refunds') {
    const result = await read(
      ctx.send(
        path,
        z
          .object({ refunds: refund.array(), total: count })
          .transform((r) => ({ items: r.refunds, total: r.total })),
      ),
    );
    return (
      <Data result={result} query={query} lang={lang}>
        {(r) => (
          <Row
            key={r.id}
            title={
              <bdi>
                {r.amount} {r.currency}
              </bdi>
            }
            tag={label(lang, r.status)}
            detail={
              <>
                {when(lang, r.createdAt)} · <bdi>{r.id}</bdi>
              </>
            }
          >
            <p dir="auto">{r.reason}</p>
            {ctx.can('approve:refunds') &&
              r.userId !== ctx.self &&
              r.status === 'pending' &&
              ['approve', 'reject'].map((op) => {
                const title =
                  op === 'approve'
                    ? t('Approve request', 'الموافقة على الطلب')
                    : t('Reject request', 'رفض الطلب');
                return (
                  <Panel key={op} title={title}>
                    <Form
                      {...props}
                      base={{ op, id: r.id }}
                      label={title}
                      confirm={
                        title + ' · ' + r.amount + ' ' + r.currency + '?'
                      }
                    >
                      <Field
                        root
                        name="reviewNotes"
                        title={t('Review notes', 'ملاحظات المراجعة')}
                        rows={3}
                        max={2000}
                      />
                    </Form>
                  </Panel>
                );
              })}
          </Row>
        )}
      </Data>
    );
  }
  const result = await read(
    ctx.send(
      path,
      z
        .object({ disputes: dispute.array(), total: count })
        .transform((r) => ({ items: r.disputes, total: r.total })),
    ),
  );
  const titles: Record<string, string> = {
    review: t('Start review', 'بدء المراجعة'),
    close: t('Close dispute', 'إغلاق النزاع'),
    resolve: t('Resolve dispute', 'حل النزاع'),
    priority: t('Change priority', 'تغيير الأولوية'),
    escalate: t('Escalate', 'تصعيد'),
  };
  return (
    <Data result={result} query={query} lang={lang}>
      {(r) => (
        <Row
          key={r.id + r.updatedAt}
          title={<bdi>{r.reason}</bdi>}
          tag={label(lang, r.status)}
          detail={label(lang, r.priority) + ' · ' + when(lang, r.updatedAt)}
        >
          <p dir="auto">{r.description}</p>
          {r.resolution && <p dir="auto">{r.resolution}</p>}
          {ctx.can('update:disputes') &&
            r.userId !== ctx.self &&
            disputeActions(r.status).map((op) => (
              <Panel key={op} title={titles[op]}>
                <Form
                  {...props}
                  label={titles[op]}
                  base={{ op, id: r.id, updatedAt: r.updatedAt }}
                  confirm={titles[op] + '?'}
                >
                  {op === 'priority' && (
                    <Field
                      root
                      name="priority"
                      options={priorities}
                      lang={lang}
                      value={r.priority}
                      title={t('Priority', 'الأولوية')}
                    />
                  )}
                  {op === 'resolve' && (
                    <Field
                      root
                      name="resolution"
                      title={t(
                        'Resolution (at least 10 characters)',
                        'الحل (١٠ أحرف على الأقل)',
                      )}
                      rows={3}
                      max={6000}
                    />
                  )}
                  {op === 'escalate' && (
                    <Field
                      root
                      name="escalatedTo"
                      title={t('Staff account ID', 'معرّف حساب الموظف')}
                      wide
                    />
                  )}
                </Form>
              </Panel>
            ))}
        </Row>
      )}
    </Data>
  );
}
