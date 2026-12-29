import { z } from 'zod';
import Link from 'next/link';
import { translate } from '@/lib/content';
import type { Props } from '@/lib/admin/context';
import { specialization, policy, id, count } from '@/lib/admin/contracts';
import { plan, service, formatPrice } from '@/lib/catalog';
import { membership } from '@/lib/records/contracts';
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

export async function Users({
  ctx,
  lang,
  query,
  roles,
}: Props & { roles: boolean }) {
  const t = translate(lang);
  if (roles) {
    const result = await read(
      ctx.send(
        '/admin/roles',
        z
          .object({
            roles: z.array(
              z.object({
                id: count,
                name: z.string(),
                description: z.string().nullish(),
                permissionCount: count.optional(),
              }),
            ),
            total: count,
          })
          .transform((r) => ({ items: r.roles, total: r.total })),
      ),
    );
    return (
      <Data lang={lang} result={result}>
        {(r) => (
          <Row
            key={r.id}
            title={<bdi>{r.name}</bdi>}
            tag={
              r.permissionCount !== undefined
                ? t('Permissions', 'الصلاحيات') + ' · ' + r.permissionCount
                : undefined
            }
            detail={r.description}
          />
        )}
      </Data>
    );
  }
  const q = query.query?.trim().slice(0, 100);
  const result =
    (q && q.length < 2) || (!q && !ctx.can('listUsers'))
      ? null
      : await read(
          ctx.send(
            (q ? '/users/search' : '/users') + paramsOf(query, { query: q }),
            z
              .object({
                users: z.array(
                  z.object({
                    id,
                    email: z.string(),
                    emailVerified: z.boolean(),
                    mobileVerified: z.boolean(),
                    username: z.string(),
                    fullName: z.string().nullish(),
                  }),
                ),
                total: count.optional(),
              })
              .transform((r) => ({ items: r.users, total: r.total })),
          ),
        );
  return (
    <>
      <Filter
        lang={lang}
        reset="users"
        fields={
          <Field
            name="query"
            title={t('Search accounts', 'بحث في الحسابات')}
            value={q}
            optional={ctx.can('listUsers')}
          />
        }
      />
      {result ? (
        <Data lang={lang} result={result} query={query}>
          {(r) => (
            <Row
              key={r.id}
              title={<bdi>{r.fullName || r.username}</bdi>}
              detail={
                <>
                  <bdi>{r.email}</bdi> · <bdi>{r.id}</bdi>
                </>
              }
            >
              {r.emailVerified
                ? t('Email verified', 'البريد موثّق')
                : t('Email unverified', 'البريد غير موثّق')}{' '}
              ·{' '}
              {r.mobileVerified
                ? t('Phone verified', 'الهاتف موثّق')
                : t('Phone unverified', 'الهاتف غير موثّق')}
            </Row>
          )}
        </Data>
      ) : (
        <p>{t('Enter at least two characters.', 'أدخل حرفين على الأقل.')}</p>
      )}
    </>
  );
}
export async function Memberships({ ctx, lang, query }: Props) {
  const t = translate(lang);
  const stats = ctx.can('memberStats')
    ? await read(
        ctx.send(
          '/memberships/admin/statistics',
          z
            .object({
              statistics: z.object({
                totalMemberships: count,
                activeMemberships: count,
                expiringThisMonth: count,
              }),
            })
            .transform((r) => r.statistics),
        ),
      )
    : null;
  const breakdown = ctx.can('memberStats')
    ? await read(
        ctx.send(
          '/memberships/admin/tier-distribution',
          z.object({
            distribution: z.array(
              z.object({
                tierId: count,
                tierName: z.string(),
                activeCount: count,
                totalCount: count,
              }),
            ),
          }),
        ),
      )
    : null;
  const expiring = query.view === 'expiring',
    isActive = ['true', 'false'].includes(query.isActive || '')
      ? query.isActive
      : undefined;
  const result = ctx.can('memberList')
    ? await read(
        ctx.send(
          '/memberships/admin/' +
            (expiring
              ? 'expiring?days=30&includeAutoRenew=true'
              : 'list' +
                paramsOf(query, {
                  isActive,
                  tierId: /^[1-9]\d{0,8}$/.test(query.tierId || '')
                    ? query.tierId
                    : undefined,
                })),
          z
            .object({
              memberships: membership.array(),
              total: count.optional(),
            })
            .transform((r) => ({ items: r.memberships, total: r.total })),
        ),
      )
    : null;
  return (
    <>
      {breakdown &&
        (breakdown.ok ? (
          <Panel title={t('Memberships by tier', 'العضويات حسب الفئة')}>
            {breakdown.data.distribution.length
              ? breakdown.data.distribution.map((r) => (
                  <p key={r.tierId}>
                    <bdi>{r.tierName}</bdi> · {t('Active', 'نشطة')}{' '}
                    {r.activeCount} · {t('Total', 'الإجمالي')} {r.totalCount}
                  </p>
                ))
              : t('No data', 'لا توجد بيانات')}
          </Panel>
        ) : (
          <Message lang={lang} status={breakdown.status} />
        ))}
      {stats &&
        (stats.ok ? (
          <Stats
            items={[
              [t('Memberships', 'العضويات'), stats.data.totalMemberships],
              [t('Active', 'نشطة'), stats.data.activeMemberships],
              [
                t('Expiring this month', 'تنتهي هذا الشهر'),
                stats.data.expiringThisMonth,
              ],
            ]}
          />
        ) : (
          <Message lang={lang} status={stats.status} />
        ))}
      {result && (
        <>
          <Filter
            lang={lang}
            reset="memberships"
            fields={
              <>
                <Field
                  name="view"
                  title={t('View', 'العرض')}
                  options={['all', 'expiring']}
                  value={query.view}
                  lang={lang}
                />
                {!expiring && (
                  <>
                    <Field
                      name="tierId"
                      title={t('Tier number', 'رقم الفئة')}
                      type="number"
                      min={1}
                      max={999999999}
                      optional
                      value={query.tierId}
                    />
                    <Field
                      name="isActive"
                      title={t('Status', 'الحالة')}
                      options={['true', 'false']}
                      lang={lang}
                      optional
                      value={isActive}
                    />
                  </>
                )}
              </>
            }
          />
          <Data
            lang={lang}
            query={expiring ? undefined : query}
            result={result}
          >
            {(r) => (
              <Row
                key={r.id}
                title={t('Tier', 'الفئة') + ' ' + r.tierId}
                tag={label(lang, String(r.isActive))}
                detail={<bdi>{r.userId}</bdi>}
              >
                {when(lang, r.startDate)} ·{' '}
                {r.endDate
                  ? when(lang, r.endDate)
                  : t('No end date', 'بلا تاريخ انتهاء')}{' '}
                ·{' '}
                {r.autoRenew
                  ? t('Auto-renewal', 'تجديد تلقائي')
                  : t('Manual renewal', 'تجديد يدوي')}
              </Row>
            )}
          </Data>
        </>
      )}
    </>
  );
}
export async function Tiers({ ctx, lang, query }: Props) {
  const t = translate(lang),
    result = await read(
      ctx.send(
        '/memberships/tiers',
        z
          .object({ tiers: plan.array() })
          .transform((r) => ({ items: r.tiers })),
      ),
    );
  const selected =
    result.ok && result.data.items.find((r) => String(r.id) === query.tier);
  const services = selected
    ? await read(
        ctx.send(
          '/memberships/tiers/' + selected.id + '/services',
          z
            .object({ tierServices: service.array() })
            .transform((r) => ({ items: r.tierServices })),
        ),
      )
    : null;
  return (
    <Data lang={lang} result={result}>
      {(r) => (
        <Row
          key={r.id}
          title={lang === 'ar' && r.nameAr ? r.nameAr : r.name}
          tag={label(lang, String(r.isActive))}
          detail={
            <>
              <bdi>{formatPrice(r, lang)}</bdi> · {label(lang, r.billingCycle)}{' '}
              · {t('Tier', 'الفئة')} {r.id}
            </>
          }
        >
          <Link
            className="text-link"
            prefetch={false}
            href={'/admin/tiers?tier=' + r.id}
          >
            {t('View service quotas', 'عرض حصص الخدمات')}
          </Link>
          {services && selected && selected.id === r.id && (
            <Data lang={lang} result={services}>
              {(s) => (
                <p key={s.serviceId}>
                  <bdi>{s.serviceId}</bdi> · {t('Monthly', 'شهريًا')}{' '}
                  {s.quotaPerMonth ?? '—'} · {t('Yearly', 'سنويًا')}{' '}
                  {s.quotaPerYear ?? '—'} · {t('Discount', 'خصم')}{' '}
                  {s.discountPercent}%
                </p>
              )}
            </Data>
          )}
        </Row>
      )}
    </Data>
  );
}
type Info = Pick<Props, 'lang' | 'ctx'>;
function Editor({
  ctx,
  lang,
  row,
}: { row?: z.infer<typeof specialization> } & Info) {
  const t = translate(lang);
  return (
    <Panel
      title={
        row
          ? t('Edit specialization', 'تعديل التخصص')
          : t('New specialization', 'تخصص جديد')
      }
    >
      <Form
        lang={lang}
        formKey={ctx.formKey}
        label={t('Save inactive specialization', 'حفظ التخصص غير النشط')}
        base={
          row
            ? {
                op: 'specialization-edit',
                id: row.id,
                updatedAt: row.updatedAt,
              }
            : { op: 'specialization-create' }
        }
      >
        <Field
          name="name"
          title={t('English name', 'الاسم بالإنجليزية')}
          value={row?.name}
          dir="ltr"
        />
        <Field
          name="nameAr"
          title={t('Arabic name', 'الاسم بالعربية')}
          value={row?.nameAr}
          dir="rtl"
        />
        <Field
          name="category"
          title={t('Category', 'الفئة')}
          value={row?.category}
        />
        <Field
          name="description"
          title={t('English description', 'الوصف بالإنجليزية')}
          value={row?.description}
          rows={3}
          max={6000}
          optional={!row?.description}
          dir="ltr"
        />
        <Field
          name="descriptionAr"
          title={t('Arabic description', 'الوصف بالعربية')}
          value={row?.descriptionAr}
          rows={3}
          max={6000}
          optional={!row?.descriptionAr}
          dir="rtl"
        />
      </Form>
    </Panel>
  );
}
function Controls({
  ctx,
  lang,
  resource,
  row,
}: Info & {
  resource: 'specializations' | 'sla';
  row: { name: string; id: string; updatedAt: string; isActive: boolean };
}) {
  const t = translate(lang);
  return (
    <div className="admin-buttons">
      {[row.isActive ? 'disable' : 'enable', 'remove'].map((op) => {
        if (
          (op === 'remove' && row.isActive) ||
          !ctx.can(
            resource === 'sla'
              ? 'manage:sla'
              : 'specializations:' + (op === 'remove' ? 'delete' : 'update'),
          )
        )
          return null;
        const title =
          op === 'enable'
            ? t('Activate', 'تفعيل')
            : op === 'disable'
              ? t('Deactivate', 'إلغاء التفعيل')
              : t('Delete', 'حذف');
        return (
          <Form
            key={op}
            lang={lang}
            formKey={ctx.formKey}
            label={title}
            base={{ op, resource, id: row.id, updatedAt: row.updatedAt }}
            confirm={title + ' · ' + row.name + '?'}
          />
        );
      })}
    </div>
  );
}
export async function Specializations({ ctx, lang, query }: Props) {
  const t = translate(lang);
  const result = await read(
    ctx.send(
      '/specializations' +
        paramsOf(query, { searchTerm: query.search?.slice(0, 100) }),
      z
        .object({ data: specialization.array(), total: count })
        .transform((r) => ({ items: r.data, total: r.total })),
    ),
  );
  return (
    <>
      {ctx.can('specializations:create') && <Editor ctx={ctx} lang={lang} />}
      <Filter
        lang={lang}
        reset="specializations"
        fields={
          <Field
            name="search"
            title={t('Search', 'بحث')}
            optional
            value={query.search}
          />
        }
      />
      <Data lang={lang} query={query} result={result}>
        {(r) => (
          <Row
            key={r.id + r.updatedAt}
            title={
              <>
                <bdi>{r.name}</bdi> · <bdi>{r.nameAr}</bdi>
              </>
            }
            tag={label(lang, String(r.isActive))}
            detail={r.category}
          >
            {!r.isActive && ctx.can('specializations:update') && (
              <Editor ctx={ctx} lang={lang} row={r} />
            )}
            <Controls
              lang={lang}
              ctx={ctx}
              resource="specializations"
              row={r}
            />
          </Row>
        )}
      </Data>
    </>
  );
}
export async function Policies({ ctx, lang }: Props) {
  const t = translate(lang),
    bucket = z.object({
      total: count,
      breached: count,
      atRisk: count,
      onTrack: count,
    });
  const [daily, result] = await Promise.all([
    read(
      ctx.send(
        '/sla/daily-report',
        z.object({
          date: z.string(),
          consultations: bucket,
          legalOpinions: bucket,
          litigationCases: bucket,
          callRequests: bucket,
          serviceRequests: bucket,
        }),
      ),
    ),
    read(
      ctx.send(
        '/sla/policies',
        z
          .object({ policies: policy.array(), total: count })
          .transform((r) => ({ items: r.policies, total: r.total })),
      ),
    ),
  ]);
  return (
    <>
      {daily.ok ? (
        <Panel
          title={
            t('Daily service levels', 'مستوى الخدمة اليومي') +
            ' · ' +
            when(lang, daily.data.date)
          }
          open
        >
          {(
            [
              'consultations',
              'legalOpinions',
              'litigationCases',
              'callRequests',
              'serviceRequests',
            ] as const
          ).map((k, i) => {
            const r = daily.data[k];
            return (
              <p key={k}>
                <strong>
                  {label(
                    lang,
                    [
                      'consultation',
                      'legal_opinion',
                      'litigation',
                      'call',
                      'service',
                    ][i],
                  )}
                </strong>{' '}
                · {t('Total', 'الإجمالي')} {r.total} ·{' '}
                {t('On track', 'ضمن الموعد')} {r.onTrack} ·{' '}
                {t('At risk', 'معرضة للتأخر')} {r.atRisk} ·{' '}
                {t('Breached', 'متأخرة')} {r.breached}
              </p>
            );
          })}
        </Panel>
      ) : (
        <Message lang={lang} status={daily.status} />
      )}
      <Data lang={lang} result={result}>
        {(r) => (
          <Row
            key={r.id + r.updatedAt}
            title={r.name}
            tag={label(lang, String(r.isActive))}
            detail={
              label(lang, r.requestType) + ' · ' + label(lang, r.priority)
            }
          >
            {t('Response (min)', 'الرد (دقيقة)')} {r.responseTime} ·{' '}
            {t('Resolution (min)', 'الحل (دقيقة)')} {r.resolutionTime} ·{' '}
            {t('Escalation (min)', 'التصعيد (دقيقة)')} {r.escalationTime ?? '—'}
            <Controls lang={lang} ctx={ctx} resource="sla" row={r} />
          </Row>
        )}
      </Data>
    </>
  );
}
