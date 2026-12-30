import { cookies, headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { MonitorCheck } from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
import {
  devices,
  sessionSettings,
  sessionName,
} from '@/lib/auth/application-sessions';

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
  const config = sessionSettings(process.env, (await headers()).get('host'));
  if (!config) notFound();
  const token = (await cookies()).get(sessionName)?.value;
  const lang = await language(),
    tr = translate(lang);
  const format = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
  const rows = token
    ? await devices(config, token).catch(() => undefined)
    : null;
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
        {(await searchParams).error && (
          <p role="alert">
            {tr(
              'The request failed. Sign in again before trying another change.',
              'تعذّر تنفيذ الطلب. سجّل الدخول مجددًا قبل إجراء تغيير آخر.',
            )}
          </p>
        )}
        {rows === undefined && (
          <p role="alert">
            {tr(
              'Sessions are temporarily unavailable. Try again shortly.',
              'الجلسات غير متاحة مؤقتًا. حاول مجددًا بعد قليل.',
            )}
          </p>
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
              <Control
                action="rotate"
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
        {token && (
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
