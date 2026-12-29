import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChartColumn, Inbox, ListChecks } from 'lucide-react';
import { AccountError, ClientFrame } from '@/components/account';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
import { uuid } from '@/lib/records/contracts';
import { operations } from '@/lib/support/context';
import type { Query } from '@/lib/support/contracts';
import { Queue } from '@/components/support/queue';
import { Workload, Statistics } from '@/components/support/reports';
import { Ticket } from '@/components/support/detail';
import '../../portal/portal.css';
import '../support.css';

export async function generateMetadata() {
  return {
    title: translate(await language())('Support operations', 'إدارة الدعم'),
  };
}
export default async function Support({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Query>;
}) {
  const path = (await params).path ?? [],
    [section, id] = path;
  const ctx = await operations(),
    lang = await language(),
    t = translate(lang);
  if (!ctx.ok) return <AccountError lang={lang} status={ctx.status} />;
  if (!path.length) redirect('/support/queue');
  if (
    path.length > 2 ||
    (section === 'tickets'
      ? !uuid.safeParse(id).success
      : id || !['queue', 'workload', 'statistics'].includes(section))
  )
    notFound();
  if (section === 'statistics' && !ctx.rights.report)
    redirect('/access-denied');
  const query = await searchParams;
  const active = id ? 'queue' : section;
  const home = t('Support operations', 'إدارة الدعم');
  const tabs = [
    ['queue', Inbox, t('Ticket queue', 'قائمة التذاكر')],
    ['workload', ListChecks, t('Workload', 'عبء العمل')],
    ['statistics', ChartColumn, t('Statistics', 'الإحصائيات')],
  ] as const;
  const props = { ctx, lang, query };
  const title = id
    ? t('Support ticket', 'تذكرة الدعم')
    : (tabs.find(([key]) => key === active)?.[2] ?? home);
  return (
    <ClientFrame
      lang={lang}
      title={title}
      trail={[
        { href: '/onboarding', label: t('My account', 'حسابي') },
        { href: '/support/queue', label: t('Support desk', 'إدارة الدعم') },
      ]}
    >
      <div className="wrap portal desk">
        <div
          role="navigation"
          className="record-shortcuts work-nav"
          aria-label={home}
        >
          {tabs.map(([key, Icon, title]) =>
            key === 'statistics' && !ctx.rights.report ? null : (
              <Link
                key={key}
                prefetch={false}
                href={'/support/' + key}
                aria-current={key === active ? 'page' : undefined}
              >
                <Icon size={18} />
                {title}
              </Link>
            ),
          )}
        </div>
        {id ? (
          <Ticket {...{ id, lang, ctx }} />
        ) : section === 'statistics' ? (
          <Statistics {...props} />
        ) : section === 'workload' ? (
          <Workload {...props} />
        ) : (
          <Queue {...props} />
        )}
      </div>
    </ClientFrame>
  );
}
