import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { LayoutDashboard, CalendarDays, BriefcaseBusiness } from 'lucide-react';
import { AccountError, ClientFrame } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import { kinds } from '@/lib/portal/access';
import { routes } from '@/lib/work/access';
import { professional } from '@/lib/work/context';
import {
  Overview,
  Assignments,
  Calendar,
  type Query,
} from '@/components/work/queues';
import { Assignment } from '@/components/work/detail';
import '../../portal/portal.css';
import '../work.css';

export async function generateMetadata() {
  return {
    title: translate(await language())(
      'Professional workspace',
      'مساحة عمل المختص',
    ),
  };
}
export default async function Work({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Query>;
}) {
  const path = (await params).path ?? [],
    [section, id] = path;
  const kind = kinds.find((k) => routes[k] === section);
  const calendar = ['calendar', 'availability'].includes(section);
  const ctx = await professional(calendar ? 'calls' : kind);
  if (!ctx.ok)
    return <AccountError lang={await language()} status={ctx.status} />;
  if (['profile', 'team', 'services', 'specializations'].includes(section))
    redirect('/access-denied');
  if (
    path.length > 2 ||
    (kind
      ? !z.uuid().safeParse(id).success
      : id || (section && section !== 'assignments' && !calendar))
  )
    notFound();
  const lang = await language(),
    t = translate(lang),
    query = await searchParams;
  const home = t('Professional workspace', 'مساحة عمل المختص');
  const active = calendar ? 'calendar' : section ? 'assignments' : '';
  const nav = [
    ['', LayoutDashboard, t('Overview', 'نظرة عامة')],
    ['assignments', BriefcaseBusiness, t('Assignments', 'مهامي')],
    ['calendar', CalendarDays, t('Calendar', 'التقويم')],
  ] as const;
  const title = kind
    ? t('Assignment details', 'تفاصيل المهمة')
    : active === 'calendar'
      ? nav[2][2]
      : active
        ? nav[1][2]
        : home;
  return (
    <ClientFrame
      lang={lang}
      title={title}
      trail={[
        { href: '/onboarding', label: t('My account', 'حسابي') },
        ...(section
          ? [{ href: '/work', label: t('Workspace', 'مساحة العمل') }]
          : []),
      ]}
    >
      <div className="wrap portal work">
        <div
          className="record-shortcuts work-nav"
          role="navigation"
          aria-label={home}
        >
          {nav.map(([key, Icon, label]) =>
            key === 'calendar' && !ctx.visible.includes('calls') ? null : (
              <a
                key={key}
                href={key ? '/work/' + key : '/work'}
                aria-current={active === key ? 'page' : undefined}
              >
                <Icon size={18} />
                {label}
              </a>
            ),
          )}
        </div>
        {kind ? (
          <Assignment
            {...{ kind, id, ctx, lang }}
            missed={query.join === 'unavailable'}
          />
        ) : calendar ? (
          <Calendar {...{ lang, ctx, query }} />
        ) : section ? (
          <Assignments {...{ lang, ctx, query }} />
        ) : (
          <Overview {...{ lang, ctx }} />
        )}
      </div>
    </ClientFrame>
  );
}
