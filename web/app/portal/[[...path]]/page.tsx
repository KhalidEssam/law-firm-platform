import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { type ReactNode } from 'react';
import { AccountError, ClientFrame } from '@/components/account';
import {
  Dashboard,
  PersonalList,
  Unavailable,
  service,
} from '@/components/portal/queues';
import { Detail } from '@/components/portal/detail';
import { RequestForm } from '@/components/portal/form';
import { allowed, isKind, statuses } from '@/lib/portal/access';
import { workspace, check } from '@/lib/portal/context';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import '../portal.css';
import { Screen } from '@/components/records/screen';
import { Navigation } from '@/components/records/shared';
import { section } from '@/lib/records/contracts';

export async function generateMetadata() {
  return {
    title: translate(await language())('Client portal', 'بوابة العملاء'),
  };
}
export default async function Portal({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const path = (await params).path ?? [],
    [segment, id, tab] = path;
  const kind = isKind(segment) ? segment : undefined;
  const personal = section.safeParse(segment);
  if (personal.success && personal.data !== 'preferences' && path.length <= 2)
    return <Screen area={personal.data} id={id} query={await searchParams} />;
  if (
    (!kind && path.length && !(segment === 'requests' && !id)) ||
    path.length > 3 ||
    (tab && (tab !== 'timeline' || id === 'new')) ||
    (id && id !== 'new' && !z.uuid().safeParse(id).success)
  )
    notFound();
  const lang = await language(),
    tr = translate(lang);
  const context = await workspace(kind);
  if (!context.ok) return <AccountError lang={lang} status={context.status} />;
  const { api, visible, grants, key: formKey } = context;
  const home = tr('Client portal', 'بوابة العملاء');
  const title = kind
    ? service(kind)[lang].title
    : segment
      ? tr('All requests', 'كل الطلبات')
      : home;
  const base = '/portal/' + kind;
  const query = await searchParams;
  let content: ReactNode;
  if (!kind) {
    const groups = await Promise.all(
      visible.map(async (k) => ({ kind: k, queue: await api.list(k) })),
    );
    for (const g of groups)
      if (!g.queue.ok && g.queue.status === 401) check(401);
    const accessible = groups.filter(
      (g) => g.queue.ok || g.queue.status !== 403,
    );
    if (!accessible.length) redirect('/access-denied');
    content = (
      <Dashboard {...{ lang, grants, groups: accessible, all: !!segment }} />
    );
  } else {
    const page =
      !id &&
      typeof query.page === 'string' &&
      /^[1-9]\d{0,4}$|^100000$/.test(query.page)
        ? Number(query.page)
        : 1;
    const status =
      !id &&
      kind !== 'calls' &&
      typeof query.status === 'string' &&
      statuses[kind].includes(query.status)
        ? query.status
        : '';
    const canCreate = allowed(grants, kind, 'create');
    if (id === 'new' && !canCreate) redirect('/access-denied');
    const queue = await api.list(kind, page, status);
    if (!queue.ok)
      content = (
        <Unavailable lang={lang} status={check(queue.status)} path={base} />
      );
    else if (id === 'new')
      content = (
        <section className="portal-box intake">
          <h2>{tr('New request', 'طلب جديد')}</h2>
          <p>
            {kind === 'opinions'
              ? tr(
                  'Save a draft, then review it before submission.',
                  'احفظ مسودة وراجعها قبل إرسالها.',
                )
              : kind === 'calls'
                ? tr(
                    'The firm will confirm your appointment separately.',
                    'سيؤكد المكتب موعدك بشكل منفصل.',
                  )
                : kind === 'litigation'
                  ? tr(
                      'For each party, include both the name and type or leave both blank.',
                      'أدخل الاسم والنوع لكل طرف أو اترك الحقلين فارغين.',
                    )
                  : tr(
                      'Describe your question and the help you need.',
                      'اشرح سؤالك والمساعدة التي تحتاج إليها.',
                    )}
          </p>
          <RequestForm {...{ lang, kind, formKey }} op="create" />
        </section>
      );
    else if (id) {
      const result = await api.detail(kind, id);
      const attachments =
        result.ok &&
        !tab &&
        context.ownerOnly &&
        (kind === 'litigation' || kind === 'opinions')
          ? await api.attachments(kind, result.data)
          : null;
      if (attachments && !attachments.ok) check(attachments.status);
      content = result.ok ? (
        <Detail
          {...{
            kind,
            lang,
            formKey,
            grants,
            r: result.data,
            attachments,
            timeline: !!tab,
            joinFailed: query.join === 'unavailable',
          }}
        />
      ) : (
        <Unavailable lang={lang} status={check(result.status)} path={base} />
      );
    } else {
      const minutes = kind === 'calls' ? await api.minutes() : null;
      content = (
        <>
          {minutes &&
            (minutes.ok ? (
              <p className="minutes">
                {tr('Last 30 days', 'آخر ٣٠ يومًا')} ·{' '}
                {tr('Minutes used', 'الدقائق المستخدمة')}{' '}
                <strong>{minutes.data.totalMinutes}</strong> ·{' '}
                {tr('Billable minutes', 'الدقائق المحتسبة')}{' '}
                <strong>{minutes.data.billableMinutes}</strong>
              </p>
            ) : (
              <Unavailable
                lang={lang}
                status={check(minutes.status)}
                path={base}
              />
            ))}
          <PersonalList
            {...{ kind, lang, page, status, canCreate, queue: queue.data }}
          />
        </>
      );
    }
  }
  const trail = [{ href: '/onboarding', label: tr('My account', 'حسابي') }];
  if (segment) trail.push({ href: '/portal', label: home });
  if (id)
    trail.push({ href: base, label: tr('Request list', 'قائمة الطلبات') });
  return (
    <ClientFrame lang={lang} title={title} trail={trail}>
      <div className="wrap portal">
        {!segment && (
          <Navigation lang={lang} rights={context.rights} docs={context.docs} />
        )}
        {content}
      </div>
    </ClientFrame>
  );
}
