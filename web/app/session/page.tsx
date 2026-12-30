import Link from 'next/link';
import { isolatedContext, sessionView } from '@/lib/auth/web-session';
import { Notice } from './notice';
import { Rotate } from './rotate';
import { MonitorCheck } from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';

function Control({ action, label }: { action: string; label: string }) {
  return (
    <form method="post" action={'/session/' + action}>
      <button type="submit" className="text-link">
        {label}
      </button>
    </form>
  );
}

export default async function SessionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const accounts = (await isolatedContext())?.settings.accounts;
  const view = await sessionView('devices');
  const lang = await language(),
    tr = translate(lang);
  const format = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
  const rows = 'devices' in view ? view.devices : undefined;
  return (
    <>
      <Intro
        title={tr('Your sign-ins', 'جلسات تسجيل الدخول')}
        icon={MonitorCheck}
        text={tr(
          'Review active Target Firm sessions. Times are shown in Cairo time.',
          'راجع جلساتك النشطة لدى تارجت. الأوقات بتوقيت القاهرة.',
        )}
      />
      <Reading>
        <Notice error={view.error ?? (await searchParams).error} lang={lang} />
        {!view.signedIn &&
          (accounts?.registration ?? true) &&
          process.env.TARGET_ONBOARDING_MODE === 'local' && (
            <Link
              prefetch={false}
              href="/session/register"
              className="text-link"
            >
              {tr(
                'Create or resume a customer account',
                'إنشاء حساب عميل أو متابعة التسجيل',
              )}
            </Link>
          )}
        {'dashboard' in view && view.dashboard && (
          <p>
            <Link
              prefetch={false}
              href="/session/dashboard"
              className="text-link"
            >
              {tr('My dashboard', 'لوحة حسابي')}
            </Link>
          </p>
        )}
        {'ownTickets' in view && view.ownTickets && (
          <Link prefetch={false} href="/session/tickets" className="text-link">
            {tr('My support tickets', 'تذاكر الدعم الخاصة بي')}
          </Link>
        )}
        {rows?.map((row) => (
          <section key={row.id}>
            <h2>
              {row.current
                ? tr('This browser', 'هذا المتصفح')
                : tr('Another session', 'جلسة أخرى')}
            </h2>
            <p>
              {tr('Signed in', 'وقت الدخول')}{' '}
              {format.format(new Date(row.createdAt))}
              <br />
              {tr('Last active', 'آخر نشاط')}{' '}
              {format.format(new Date(row.lastActivityAt))}
            </p>
            {row.current ? (
              <Rotate
                unsupported={tr(
                  'Rotation unavailable. Check other tabs or sign in again.',
                  'تعذّر تجديد الجلسة. تحقّق من النوافذ الأخرى أو سجّل الدخول مجددًا.',
                )}
                label={tr('Replace session credential', 'تجديد بيانات الجلسة')}
              />
            ) : (
              <Control
                action={row.id}
                label={tr('End this session', 'إنهاء هذه الجلسة')}
              />
            )}
          </section>
        ))}
        {view.signedIn && (
          <Control
            action="current"
            label={tr('Sign out here', 'تسجيل الخروج من هنا')}
          />
        )}
        {rows && (
          <>
            <p>
              {tr(
                'Signing out everywhere ends Target Firm sessions only. Your identity provider may keep you signed in.',
                'تسجيل الخروج من جميع الأجهزة ينهي جلسات تارجت فقط. قد تظل مسجلاً لدى مزوّد الهوية.',
              )}
            </p>
            <Control
              action="all"
              label={tr('Sign out everywhere', 'تسجيل الخروج من جميع الأجهزة')}
            />
          </>
        )}
        <Control
          action="start"
          label={
            rows
              ? tr('Sign in again', 'إعادة تسجيل الدخول')
              : tr('Sign in', 'تسجيل الدخول')
          }
        />
      </Reading>
    </>
  );
}
