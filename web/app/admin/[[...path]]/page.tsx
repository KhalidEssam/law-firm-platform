import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  ChevronDown,
  ChevronRight,
  LayoutDashboard,
  Newspaper,
  Network,
  Mail,
  Send,
  Inbox,
  Users as UsersIcon,
  UserCheck,
  Tags,
  BookOpen,
  Layers,
  CreditCard,
  Undo2,
  Scale,
  Timer,
  Files,
  ChartColumn,
  Contact,
  UserRoundCog,
  Menu,
} from 'lucide-react';
import { AccountError, ClientFrame } from '@/components/account';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
import { administration, type Props } from '@/lib/admin/context';
import { sections, type Section } from '@/lib/admin/access';
import { Publishing, Dispatch } from '@/components/admin/publishing';
import { BlogAdmin } from '@/components/admin/blog';
import { Dashboard, Insights } from '@/components/admin/insights';
import { Assignments, Requests, Finance } from '@/components/admin/operations';
import {
  Users,
  Memberships,
  Tiers,
  Specializations,
  Policies,
} from '@/components/admin/directory';
import '../../portal/portal.css';
import '../admin.css';

const menu = {
  blog: [Newspaper, 'Legal blog', 'المدونة القانونية'],
  home: [LayoutDashboard, 'Overview', 'نظرة عامة'],
  routing: [Network, 'Routing rules', 'قواعد التوجيه'],
  templates: [Mail, 'Message templates', 'قوالب الرسائل'],
  'notifications/send': [Send, 'Send notification', 'إرسال إشعار'],
  requests: [Inbox, 'Service requests', 'طلبات الخدمات'],
  assignments: [UserCheck, 'Assignments', 'الإسناد'],
  users: [UsersIcon, 'User accounts', 'حسابات المستخدمين'],
  roles: [UserRoundCog, 'Roles', 'الأدوار'],
  providers: [Contact, 'Provider verification', 'التحقق من مقدمي الخدمة'],
  specializations: [Tags, 'Specializations', 'التخصصات'],
  memberships: [BookOpen, 'Memberships', 'العضويات'],
  tiers: [Layers, 'Plans and quotas', 'الباقات والحصص'],
  billing: [CreditCard, 'Billing', 'الفوترة'],
  refunds: [Undo2, 'Refund requests', 'طلبات الاسترداد'],
  disputes: [Scale, 'Disputes', 'النزاعات'],
  sla: [Timer, 'Service levels', 'مستويات الخدمة'],
  reports: [Files, 'Reports', 'التقارير'],
  analytics: [ChartColumn, 'Analytics', 'المؤشرات'],
} as const;
const groups: { en: string; ar: string; tools: Section[] }[] = [
  {
    en: 'Publishing',
    ar: 'النشر',
    tools: ['blog', 'routing', 'templates', 'notifications/send'],
  },
  {
    en: 'Services',
    ar: 'الخدمات',
    tools: ['requests', 'assignments', 'specializations'],
  },
  {
    en: 'People and access',
    ar: 'الحسابات والصلاحيات',
    tools: ['users', 'roles', 'providers'],
  },
  { en: 'Membership', ar: 'العضوية', tools: ['memberships', 'tiers'] },
  { en: 'Finance', ar: 'المالية', tools: ['billing', 'refunds', 'disputes'] },
  { en: 'Performance', ar: 'الأداء', tools: ['sla', 'reports', 'analytics'] },
];

function Tools({
  area,
  lang,
  ctx,
}: Pick<Props, 'lang' | 'ctx'> & { area: Section | 'home' }) {
  const t = translate(lang);
  const home = area === 'home';
  return (
    <div
      className={home ? 'admin-tools' : 'admin-nav'}
      role="navigation"
      aria-label={t('Administration tools', 'أدوات الإدارة')}
    >
      {!home && (
        <Link prefetch={false} href="/admin">
          <LayoutDashboard size={18} />
          {t(menu.home[1], menu.home[2])}
        </Link>
      )}
      {groups.map(({ en, ar, tools }) => {
        const visible = tools.filter((key) => ctx.visible.includes(key));
        if (!visible.length) return null;
        const links = visible.map((key) => {
          const [Icon, name, arabic] = menu[key];
          return (
            <Link
              prefetch={false}
              href={'/admin/' + key}
              key={key}
              aria-current={key === area ? 'page' : undefined}
            >
              <Icon size={home ? 20 : 17} />
              {t(name, arabic)}
              {home && <ChevronRight size={16} />}
            </Link>
          );
        });
        return home ? (
          <section key={en}>
            <h2>{t(en, ar)}</h2>
            {links}
          </section>
        ) : (
          <details key={en} open={visible.includes(area)}>
            <summary>
              {t(en, ar)}
              <ChevronDown size={16} />
            </summary>
            {links}
          </details>
        );
      })}
    </div>
  );
}
export async function generateMetadata() {
  return { title: translate(await language())('Administration', 'الإدارة') };
}
function Content({ area, ...props }: Props & { area: Section | 'home' }) {
  const t = translate(props.lang);
  switch (area) {
    case 'blog':
      return <BlogAdmin {...props} />;
    case 'routing':
    case 'templates':
      return <Publishing {...props} isRule={area === 'routing'} />;
    case 'notifications/send':
      return <Dispatch {...props} />;
    case 'reports':
    case 'analytics':
      return <Insights {...props} metrics={area === 'analytics'} />;
    case 'requests':
      return <Requests {...props} />;
    case 'assignments':
      return <Assignments {...props} />;
    case 'billing':
    case 'refunds':
    case 'disputes':
      return <Finance {...props} area={area} />;
    case 'roles':
    case 'users':
      return <Users {...props} roles={area === 'roles'} />;
    case 'memberships':
      return <Memberships {...props} />;
    case 'tiers':
      return <Tiers {...props} />;
    case 'specializations':
      return <Specializations {...props} />;
    case 'sla':
      return <Policies {...props} />;
    case 'providers':
      return (
        <div className="portal-box">
          {t(
            'Provider verification is unavailable while profile access is under review.',
            'التحقق من مقدمي الخدمة غير متاح أثناء مراجعة صلاحيات الملفات الشخصية.',
          )}
        </div>
      );
    case 'home':
      return (
        <>
          <Dashboard {...props} />
          <Tools area="home" {...props} />
        </>
      );
  }
}
export default async function Admin({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await administration(),
    lang = await language(),
    t = translate(lang);
  if (!ctx.ok) return <AccountError lang={lang} status={ctx.status} />;
  const path = (await params).path ?? [],
    area = path.length ? sections.find((k) => k === path.join('/')) : 'home';
  if (!area) notFound();
  if (area !== 'home' && !ctx.can(area)) redirect('/access-denied');
  const query: Props['query'] = {};
  for (const [key, v] of Object.entries(await searchParams))
    if (typeof v === 'string' && /^[a-zA-Z]+$/.test(key) && v.length <= 150)
      query[key] = v;
  const title = t('Administration', 'الإدارة');
  const nav = <Tools area={area} lang={lang} ctx={ctx} />;
  const home = area === 'home';
  return (
    <ClientFrame
      lang={lang}
      title={home ? title : t(menu[area][1], menu[area][2])}
      trail={[
        { href: '/onboarding', label: t('My account', 'حسابي') },
        ...(home ? [] : [{ href: '/admin', label: title }]),
      ]}
    >
      <div className="wrap portal admin">
        <div className={home ? 'admin-home' : 'admin-layout'}>
          {!home && (
            <aside key={area}>
              <div className="admin-desktop">{nav}</div>
              <details className="admin-mobile">
                <summary>
                  <Menu size={18} />
                  {t('Administration menu', 'قائمة الإدارة')}
                  <ChevronDown size={17} />
                </summary>
                {nav}
              </details>
            </aside>
          )}
          <div className="admin-body" key={area + JSON.stringify(query)}>
            <Content area={area} ctx={ctx} lang={lang} query={query} />
          </div>
        </div>
      </div>
    </ClientFrame>
  );
}
