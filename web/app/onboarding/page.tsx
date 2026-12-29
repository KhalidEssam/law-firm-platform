import { redirect } from 'next/navigation';
import { identityOnly, loginSession } from '@/lib/auth/session';
import { Call } from '@/components/common';
import Link from 'next/link';
import {
  ArrowRight,
  Smartphone,
  UserRound,
  ShieldCheck,
  Bell,
  BriefcaseBusiness,
  Headset,
} from 'lucide-react';
import { currentAccount } from '@/lib/auth/self';
import { allowed } from '@/lib/portal/access';
import { translate, findService } from '@/lib/content';
import { language } from '@/lib/locale';
import {
  Account,
  AccountError,
  Badge,
  ClientFrame,
} from '@/components/account';
export async function generateMetadata() {
  return { title: translate(await language())('My account', 'حسابي') };
}
export default async function Onboarding({
  searchParams,
}: {
  searchParams: Promise<{ service?: string | string[] }>;
}) {
  const lang = await language(),
    tr = translate(lang);
  const service = findService((await searchParams).service);
  if (identityOnly) {
    const current = await loginSession();
    if (!current) redirect('/sign-in');
    if (current.expired) redirect('/session-expired');
    return (
      <ClientFrame
        lang={lang}
        title={tr('You’re signed in', 'أنت مسجّل الدخول')}
      >
        <div className="wrap account">
          <section className="panel">
            <h2>{tr('Account services', 'خدمات الحساب')}</h2>
            <p>
              {tr(
                'Your sign-in was successful. Online requests and account records are not available yet. No request has been submitted.',
                'تم تسجيل الدخول بنجاح. الطلبات الإلكترونية وسجلات الحساب غير متاحة بعد. لم يتم إرسال أي طلب.',
              )}
            </p>
            <p>
              {tr(
                'For help with a legal matter, call the firm.',
                'للمساعدة في مسألة قانونية، اتصل بالمكتب.',
              )}
            </p>
            <Call />
          </section>
        </div>
      </ClientFrame>
    );
  }
  const result = await currentAccount();
  if (!result.ok) return <AccountError lang={lang} status={result.status} />;
  const { user } = result;
  const kind = service?.slug === 'legal-opinions' ? 'opinions' : service?.slug;
  const grants = result.current.portal;
  const canContinue = kind && allowed(grants, kind);
  const links = [
    [
      'profile',
      UserRound,
      tr('Review your profile', 'راجع ملفك الشخصي'),
      tr(
        'Check your name and personal details.',
        'راجع الاسم وبياناتك الشخصية.',
      ),
    ],
    [
      'mobile',
      Smartphone,
      tr('Mobile verification', 'التحقق من الهاتف'),
      tr(
        'Check your mobile verification status.',
        'راجع حالة التحقق من هاتفك.',
      ),
    ],
    [
      'security',
      ShieldCheck,
      tr('Sign-in methods', 'طرق تسجيل الدخول'),
      tr(
        'Manage access or get help signing in.',
        'إدارة الوصول أو طلب المساعدة في تسجيل الدخول.',
      ),
    ],
  ] as const;
  return (
    <Account lang={lang} tab="/onboarding">
      <div className="email-line">
        <bdi>{user.email}</bdi>
        <Badge lang={lang} verified={user.emailVerified} />
      </div>
      {service && kind && (
        <div className="intent">
          <div>
            <h2>{service[lang].title}</h2>
            <p>
              {canContinue
                ? tr('No request has been submitted.', 'لم يتم إرسال أي طلب.')
                : tr(
                    'No request has been submitted. Please call the firm to get started.',
                    'لم يتم إرسال أي طلب. يرجى الاتصال بالمكتب للبدء.',
                  )}
            </p>
          </div>
          {canContinue ? (
            <Link prefetch={false} className="action" href={'/portal/' + kind}>
              {tr('Continue', 'متابعة')}
              <ArrowRight size={18} />
            </Link>
          ) : (
            <Link className="action" href="/contact">
              {tr('Contact the firm', 'اتصل بالمكتب')}
              <ArrowRight size={18} />
            </Link>
          )}
        </div>
      )}
      <h2>{tr('Your workspaces', 'مساحات العمل')}</h2>
      {result.current.admin && (
        <Link prefetch={false} className="account-step" href="/admin">
          <ShieldCheck size={25} />
          <div>
            <strong>{tr('Administration', 'الإدارة')}</strong>
            <span>
              {tr(
                'Open staff tools and reports.',
                'افتح أدوات الإدارة والتقارير.',
              )}
            </span>
          </div>
          <ArrowRight size={20} />
        </Link>
      )}
      {result.current.support.read && (
        <Link prefetch={false} className="account-step" href="/support/queue">
          <Headset size={25} />
          <div>
            <strong>{tr('Support operations', 'إدارة الدعم')}</strong>
            <span>
              {tr(
                'Review tickets and workloads.',
                'راجع تذاكر الدعم وأعباء العمل.',
              )}
            </span>
          </div>
          <ArrowRight size={20} />
        </Link>
      )}
      {result.current.work.length > 0 && (
        <Link prefetch={false} className="account-step" href="/work">
          <BriefcaseBusiness size={25} />
          <div>
            <strong>{tr('Professional workspace', 'مساحة عمل المختص')}</strong>
            <span>
              {tr(
                'Review your assignments and upcoming calls.',
                'راجع المهام المسندة إليك ومكالماتك القادمة.',
              )}
            </span>
          </div>
          <ArrowRight size={20} />
        </Link>
      )}
      {grants.length > 0 && (
        <Link prefetch={false} className="account-step" href="/portal">
          <ShieldCheck size={25} />
          <div>
            <strong>{tr('Client portal', 'بوابة العملاء')}</strong>
            <span>
              {tr(
                'View your requests and next steps.',
                'تابع طلباتك والخطوات التالية.',
              )}
            </span>
          </div>
          <ArrowRight size={20} />
        </Link>
      )}
      <Link
        prefetch={false}
        className="account-step"
        href="/portal/notifications"
      >
        <Bell size={25} />
        <div>
          <strong>
            {tr('Notifications and records', 'الإشعارات والسجلات')}
          </strong>
          <span>
            {tr(
              'View your inbox and personal account services.',
              'راجع صندوق الوارد وخدمات حسابك الشخصي.',
            )}
          </span>
        </div>
        <ArrowRight size={20} />
      </Link>
      <h2>{tr('Your details and security', 'بياناتك وأمان الحساب')}</h2>
      {links.map(([path, Icon, title, detail]) => (
        <Link
          prefetch={false}
          href={'/account/' + path}
          key={path}
          className="account-step"
        >
          <Icon size={25} />
          <div>
            <strong>{title}</strong>
            <span>{detail}</span>
          </div>
          {path === 'mobile' && (
            <Badge verified={user.mobileVerified} lang={lang} />
          )}
          <ArrowRight size={20} />
        </Link>
      ))}
    </Account>
  );
}
