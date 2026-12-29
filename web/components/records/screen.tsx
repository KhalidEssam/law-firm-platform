import { notFound, redirect } from 'next/navigation';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
import { records } from '@/lib/records/context';
import { Unavailable } from '@/lib/records/api';
import { type Section, accessible, uuid } from '@/lib/records/contracts';
import { check } from '@/lib/portal/context';
import { ClientFrame, AccountError } from '../account';
import { Unavailable as ErrorBox } from '../portal/queues';
import { Navigation, name, url } from './shared';
import { finance } from './billing';
import { plans, parents } from './plans';
import { support, notifications, preferences } from './communications';
import '@/app/portal/portal.css';
import '@/app/portal/records.css';

export async function Screen({
  area,
  id,
  query = {},
}: {
  area: Section;
  id?: string;
  query?: Record<string, string | string[] | undefined>;
}) {
  if (
    (area === 'invoices' && !id) ||
    (id &&
      (![
        'invoices',
        'transactions',
        'refunds',
        'disputes',
        'support',
        'documents',
      ].includes(area) ||
        (!uuid.safeParse(id).success &&
          !(id === 'new' && ['support', 'disputes'].includes(area)))))
  )
    notFound();
  const lang = await language(),
    tr = translate(lang);
  const ctx = await records();
  if (!ctx.ok) return <AccountError lang={lang} status={ctx.status} />;
  if (!accessible(area, ctx.rights, ctx.docs)) redirect('/access-denied');
  const page =
    !id || area === 'documents' || id === 'new'
      ? typeof query.page === 'string' &&
        /^[1-9]\d{0,3}$|^10000$/.test(query.page)
        ? Number(query.page)
        : 1
      : 1;
  const props = {
    ...ctx,
    lang,
    area,
    id,
    page,
    filter: typeof query.filter === 'string' ? query.filter : '',
  };
  const render =
    area === 'support'
      ? support
      : area === 'notifications'
        ? notifications
        : area === 'preferences'
          ? preferences
          : area === 'membership' || area === 'usage'
            ? plans
            : area === 'documents'
              ? parents
              : finance;
  const content = await render(props).catch((error) => {
    if (!(error instanceof Unavailable)) throw error;
    const status = check(error.status);
    return (
      <ErrorBox
        lang={lang}
        status={status}
        path={url(area === 'invoices' ? 'billing' : area)}
      />
    );
  });
  const trail = [{ href: '/onboarding', label: tr('My account', 'حسابي') }];
  if (ctx.grants.length)
    trail.push({
      href: '/portal',
      label: tr('Client portal', 'بوابة العملاء'),
    });
  return (
    <ClientFrame lang={lang} title={name(lang, area)} trail={trail}>
      <div className="wrap portal records">
        <div className="record-layout">
          <Navigation {...{ area, lang, rights: ctx.rights, docs: ctx.docs }} />
          <div className="record-body">{content}</div>
        </div>
      </div>
    </ClientFrame>
  );
}
