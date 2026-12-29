import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { translate } from '@/lib/content';
import { publicCatalog } from '@/lib/api';
import { size, ensure } from '@/lib/records/api';
import { allowed } from '@/lib/portal/access';
import { reference } from '@/lib/portal/records';
import { service, when } from '../portal/queues';
import { Control } from './control';
import { Empty, FilesList, Item, Pager, term, type Props, url } from './shared';
export async function plans({
  lang,
  formKey,
  api,
  rights,
  page,
  area,
  filter,
}: Props) {
  const tr = translate(lang);
  const m = await api.membership();
  const compare = (
    <Link className="text-link" href="/memberships">
      {tr('Compare plans', 'مقارنة الخطط')}
    </Link>
  );
  if (!m)
    return (
      <section className="portal-box">
        <h2>{tr('No active membership', 'لا توجد عضوية نشطة')}</h2>
        {compare}
      </section>
    );
  if (area === 'usage') {
    const data = await api.usage(m, page, filter),
      path = url(area);
    const used = (n: number) => tr('Used', 'المستخدم') + ' · ' + n;
    const remaining = (n: number | null) =>
      n === null
        ? tr('Limit unavailable', 'الحد غير متاح')
        : tr('Remaining', 'المتبقي') + ' · ' + n;
    return (
      <>
        <section className="portal-box">
          <h2>{tr('Current allowances', 'الحصص الحالية')}</h2>
          {data.quotas.map((q) => (
            <Item
              key={q.name}
              title={term(lang, q.name)}
              detail={
                used(q.used) +
                (q.limit !== null ? tr(' of ', ' من ') + q.limit : '')
              }
              tag={remaining(q.remaining)}
            >
              {q.limit !== null && q.limit > 0 && (
                <progress
                  aria-label={term(lang, q.name)}
                  max={q.limit}
                  value={Math.min(q.used, q.limit)}
                />
              )}
            </Item>
          ))}
        </section>
        {data.summary && data.usage && (
          <section className="portal-box">
            <h2>{tr('Service usage', 'استخدام الخدمات')}</h2>
            {!!data.summary.length && (
              <form className="filters" action={path}>
                <label htmlFor="service">{tr('Service', 'الخدمة')}</label>
                <select
                  id="service"
                  name="filter"
                  defaultValue={data.service?.serviceId ?? ''}
                >
                  <option value="">{tr('All', 'الكل')}</option>
                  {data.summary.map((s) => (
                    <option key={s.serviceId} value={s.serviceId}>
                      {s.serviceName || term(lang, s.serviceId)} ·{' '}
                      {s.totalUsage}
                    </option>
                  ))}
                </select>
                <button className="text-link">{tr('Filter', 'تصفية')}</button>
              </form>
            )}
            {data.remaining && (
              <p>
                {tr('This month', 'هذا الشهر')} · {used(data.remaining.used)} ·{' '}
                {data.remaining.isUnlimited
                  ? tr('Unlimited', 'غير محدود')
                  : remaining(data.remaining.remaining)}
              </p>
            )}
            {!data.usage.length && <Empty lang={lang} />}
            {data.usage.slice(0, size).map((s, i) => (
              <Item
                key={i}
                title={
                  data.summary?.find((v) => v.serviceId === s.serviceId)
                    ?.serviceName || term(lang, s.serviceId)
                }
                detail={when(lang, s.usedAt)}
                tag={
                  s.isBilled
                    ? tr('Billed', 'مفوتر')
                    : tr('Unbilled', 'غير مفوتر')
                }
              />
            ))}
            <Pager
              {...{
                lang,
                page,
                path,
                more: data.usage.length > size,
                filter: data.service?.serviceId,
              }}
            />
          </section>
        )}
      </>
    );
  }
  const [tier, extra] = await Promise.all([
    publicCatalog().detail(m.tierId),
    rights.extended ? api.plan(m, page) : null,
  ]);
  const planName = tier.ok
    ? (lang === 'ar' && tier.data.nameAr) || tier.data.name
    : tr('Plan', 'الخطة') + ' ' + m.tierId;
  const state = extra?.status;
  return (
    <>
      <section className="portal-box">
        <div className="record-line">
          <h2>{planName}</h2>
          <span className="state-tag">
            {state?.isExpired
              ? tr('Expired', 'منتهية')
              : m.isActive
                ? tr('Active', 'نشطة')
                : tr('Inactive', 'غير نشطة')}
          </span>
        </div>
        <Item
          title={tr('Start date', 'بداية العضوية')}
          detail={when(lang, m.startDate)}
        />
        {m.endDate && (
          <Item
            title={tr('End date', 'نهاية العضوية')}
            detail={when(lang, m.endDate)}
            tag={state?.isExpiringSoon && tr('Expiring soon', 'تنتهي قريبًا')}
          />
        )}
        <Item
          title={tr('Automatic renewal', 'التجديد التلقائي')}
          tag={m.autoRenew ? tr('On', 'مفعّل') : tr('Off', 'معطّل')}
        >
          {rights.renewal &&
            m.isActive &&
            state?.isActive &&
            !state.isExpired &&
            state.autoRenew === m.autoRenew && (
              <Control
                {...{ lang, formKey }}
                target={{
                  op: 'renewal',
                  id: m.id,
                  version: m.updatedAt,
                  enabled: !m.autoRenew,
                }}
                label={
                  m.autoRenew
                    ? tr('Turn off renewal', 'إيقاف التجديد')
                    : tr('Turn on renewal', 'تفعيل التجديد')
                }
                warning={
                  m.autoRenew
                    ? tr(
                        'Stop automatic renewal at the end of this period.',
                        'أوقف التجديد التلقائي بنهاية هذه الفترة.',
                      )
                    : tr(
                        'Enable automatic renewal for this plan.',
                        'تفعيل التجديد التلقائي لهذه الخطة.',
                      )
                }
              />
            )}
        </Item>
        <div className="control-buttons">
          {compare}
          {rights.quotas && (
            <Link prefetch={false} className="text-link" href="/portal/usage">
              {tr('See usage', 'عرض الاستخدام')}
            </Link>
          )}
        </div>
        <Link href="/contact" className="text-link">
          {tr(
            'Ask about a pause, renewal or plan change',
            'استفسر عن الإيقاف المؤقت أو التجديد أو تغيير الخطة',
          )}
        </Link>
      </section>
      {extra && (
        <section className="portal-box">
          <h2>{tr('Plan history', 'سجل الخطط')}</h2>
          {!extra.history.length && <Empty lang={lang} />}
          {extra.history.slice(0, size).map((h, i) => (
            <Item
              key={i}
              title={
                tr('Previous plan', 'الخطة السابقة') +
                ' ' +
                (h.oldTierId ?? '—') +
                ' · ' +
                tr('New plan', 'الخطة الجديدة') +
                ' ' +
                (h.newTierId ?? '—')
              }
              detail={when(lang, h.changedAt)}
            />
          ))}
          <Pager
            {...{
              lang,
              page,
              path: url(area),
              more: extra.history.length > size,
            }}
          />
        </section>
      )}
    </>
  );
}

export async function parents({
  lang,
  area,
  filter,
  page,
  id,
  rights,
  api,
  grants,
  ownerOnly,
  formKey,
}: Props) {
  const tr = translate(lang),
    documents = area === 'documents';
  const sources = (
    ['opinions', 'litigation', 'consultations', 'support'] as const
  ).filter((k) =>
    k === 'support'
      ? documents && rights.support
      : allowed(grants, k) &&
        (!documents || (k !== 'consultations' && ownerOnly)),
  );
  const source = sources.find((s) => s === filter) ?? sources[0];
  const path = documents ? url(area) : url(area) + '/new';
  if (!source)
    return (
      <section className="portal-box">
        <p>
          {tr(
            'No eligible requests. Contact the firm for help.',
            'لا توجد طلبات مؤهلة. تواصل مع المكتب للمساعدة.',
          )}
        </p>
      </section>
    );
  const tabs = (
    <div className="control-buttons tabs">
      {sources.map((k) => (
        <Link
          key={k}
          prefetch={false}
          aria-current={source === k ? 'page' : undefined}
          href={path + '?filter=' + k}
        >
          {k === 'support' ? tr('Tickets', 'التذاكر') : service(k)[lang].title}
        </Link>
      ))}
    </div>
  );
  const queue = source === 'support' ? null : await api.matters(source, page);
  const items = !queue
    ? (await api.tickets(page)).map((t) => ({
        id: t.id,
        title: t.subject,
        number: t.ticketNumber,
      }))
    : queue.items.map((t) => ({
        id: t.id,
        title: t.subject || t.title,
        number: reference(t),
      }));
  const more = queue?.more ?? items.length > size;
  const selected = items.find((t) => t.id === id);
  if (documents && id) ensure(selected);
  return (
    <section className="portal-box">
      <h2>
        {documents
          ? tr('Files by request', 'الملفات حسب الطلب')
          : tr('Choose a request to dispute', 'اختر طلبًا لفتح نزاع')}
      </h2>
      {tabs}
      {!items.length && <Empty lang={lang} />}
      {items.slice(0, size).map((t) => (
        <details
          className="record-expand"
          key={t.id}
          open={selected?.id === t.id || undefined}
        >
          <summary>
            <span>
              <bdi>{t.number}</bdi> · <bdi>{t.title}</bdi>
            </span>
            <ChevronDown size={18} />
          </summary>
          {documents ? (
            <Link
              prefetch={false}
              className="text-link"
              href={
                path +
                '/' +
                t.id +
                '?filter=' +
                source +
                '&page=' +
                page +
                '#attachments'
              }
            >
              {tr('View attachments', 'عرض المرفقات')}
            </Link>
          ) : (
            source !== 'support' && (
              <Control
                {...{ lang, formKey }}
                target={{ op: 'dispute', id: t.id, kind: source }}
                label={tr('Open billing dispute', 'فتح نزاع مالي')}
                warning={tr(
                  'Submit a dispute for this request.',
                  'تقديم نزاع بشأن هذا الطلب.',
                )}
              >
                <label>
                  {tr('Reason', 'السبب')}
                  <input
                    name="reason"
                    dir="auto"
                    minLength={5}
                    maxLength={200}
                    required
                  />
                </label>
                <label>
                  {tr(
                    'Description (20 characters minimum)',
                    'الوصف (٢٠ حرفًا على الأقل)',
                  )}
                  <textarea
                    name="description"
                    rows={5}
                    dir="auto"
                    minLength={20}
                    maxLength={10000}
                    required
                  />
                </label>
              </Control>
            )
          )}
        </details>
      ))}
      <Pager {...{ lang, page, path, more, filter: source }} />
      {selected && documents && source !== 'consultations' && (
        <div id="attachments">
          <FilesList
            lang={lang}
            files={await api.documents(source, selected.id)}
          />
        </div>
      )}
    </section>
  );
}
