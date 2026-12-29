import Link from 'next/link';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  LayoutList,
  LogOut,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react';
import { Call } from './common';
import { Intro, Reading } from './public';
import { Skyline } from './public-motion';
import '@/app/client.css';
import { translate, type Language } from '@/lib/content';
import { loginSession } from '@/lib/auth/session';
import type { ReactNode } from 'react';

export async function SignOut({ lang }: { lang: Language }) {
  const current = await loginSession();
  if (!current) return null;
  return (
    <form action="/sign-out" method="post">
      <input type="hidden" name="formKey" value={current.formKey} />
      <button className="logout">
        <LogOut size={18} />
        {translate(lang)('Sign out', 'تسجيل الخروج')}
      </button>
    </form>
  );
}
export function Badge({
  verified,
  lang,
}: {
  verified: boolean;
  lang: Language;
}) {
  const tr = translate(lang);
  return (
    <span className={verified ? 'badge verified' : 'badge'}>
      {verified ? <CheckCircle2 size={16} /> : <Circle size={14} />}
      {verified
        ? tr('Verified', 'تم التحقق')
        : tr('Not verified', 'لم يتم التحقق')}
    </span>
  );
}
// Keep sign-out and all permission-filtered links server-rendered.
export function ClientFrame({
  lang,
  title,
  trail = [],
  children,
}: {
  lang: Language;
  title: string;
  trail?: { href: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="client-space">
      <Skyline>
        <div className="client-tools">
          <div className="client-trail">
            <ShieldCheck size={17} />
            {trail.length === 0 && translate(lang)('My account', 'حسابي')}
            {trail.map(({ href, label }, i) => (
              <Link key={href} href={href} prefetch={false}>
                {i > 0 && <ChevronRight size={15} />}
                {label}
              </Link>
            ))}
          </div>
          <SignOut lang={lang} />
        </div>
        <h1 id="welcome">{title}</h1>
      </Skyline>
      {children}
    </div>
  );
}
export function Account({
  lang,
  tab,
  children,
}: {
  lang: Language;
  tab: string;
  children: ReactNode;
}) {
  const tr = translate(lang);
  const pages = [
    ['/onboarding', LayoutList, tr('Overview', 'نظرة عامة')],
    ['/account/profile', UserRound, tr('Profile', 'الملف الشخصي')],
    ['/account/mobile', Smartphone, tr('Mobile', 'الهاتف')],
    ['/account/security', ShieldCheck, tr('Security', 'الأمان')],
  ] as const;
  return (
    <ClientFrame
      lang={lang}
      title={
        tab === '/onboarding'
          ? tr('Account overview', 'نظرة عامة على الحساب')
          : tr('My account', 'حسابي')
      }
      trail={
        tab === '/onboarding'
          ? []
          : [{ href: '/onboarding', label: tr('Overview', 'نظرة عامة') }]
      }
    >
      <div className="wrap account">
        <div className="account-grid">
          <aside aria-label={tr('Account pages', 'صفحات الحساب')}>
            {pages.map(([href, Icon, title]) => (
              <Link
                key={href}
                prefetch={false}
                href={href}
                aria-current={href === tab ? 'page' : undefined}
              >
                <Icon size={20} />
                {title}
              </Link>
            ))}
          </aside>
          <section className="panel">{children}</section>
        </div>
      </div>
    </ClientFrame>
  );
}
export function AccountError({
  status,
  lang,
}: {
  status: number;
  lang: Language;
}) {
  const tr = translate(lang);
  return (
    <ClientFrame
      lang={lang}
      title={tr('Account unavailable', 'الحساب غير متاح')}
    >
      <div className="wrap account">
        <section className="panel">
          <p role="alert">
            {status === 429
              ? tr(
                  'Please wait a few minutes before trying again.',
                  'يرجى الانتظار بضع دقائق قبل المحاولة مجددًا.',
                )
              : tr(
                  'We couldn’t load your profile. Please try again later or contact the firm.',
                  'تعذّر تحميل ملفك الشخصي. حاول لاحقًا أو اتصل بالمكتب.',
                )}
          </p>
          <div className="actions">
            <Link className="action" href="/onboarding" prefetch={false}>
              {tr('Try again', 'حاول مجددًا')}
            </Link>
            <Call />
          </div>
        </section>
      </div>
    </ClientFrame>
  );
}
export async function AccessHelp({
  lang,
  heading,
  description,
  retry = false,
}: {
  lang: Language;
  heading: string;
  description: string;
  retry?: boolean;
}) {
  const tr = translate(lang);
  const current = await loginSession();
  return (
    <>
      <Intro icon={ShieldCheck} title={heading} text={description} />
      <Reading>
        <p>
          {tr(
            'Never share a password or verification code. For help with your account, call the firm directly.',
            'لا تشارك كلمة المرور أو رمز التحقق مع أي شخص. للمساعدة بشأن حسابك، اتصل بالمكتب مباشرة.',
          )}
        </p>
        <Call />
        <div className="actions">
          <Link
            href={
              retry && current && !current.expired ? '/onboarding' : '/sign-in'
            }
            className="action"
            prefetch={false}
          >
            {retry && current && !current.expired
              ? tr('Check again', 'تحقق مجددًا')
              : tr('Sign in', 'تسجيل الدخول')}
            <ArrowUpRight size={18} />
          </Link>
          {current && <SignOut lang={lang} />}
        </div>
      </Reading>
    </>
  );
}
