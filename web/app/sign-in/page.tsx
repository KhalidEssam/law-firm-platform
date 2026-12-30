import Link from 'next/link';
import { webSession } from '@/lib/auth/web-session';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { Call } from '@/components/common';
import { Intro, Reading } from '@/components/public';
import { SignOut } from '@/components/account';
import { findService, translate } from '@/lib/content';
import { auth, identityOnly, loginSession } from '@/lib/auth/session';
import { onboardingPath } from '@/lib/auth/config';
import { language } from '@/lib/locale';
export async function generateMetadata() {
  return { title: translate(await language())('Sign in', 'تسجيل الدخول') };
}
export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ service?: string | string[] }>;
}) {
  const lang = await language(),
    tr = translate(lang),
    item = findService((await searchParams).service);
  const current = await loginSession();
  const isolated = (await webSession()).mode === 'application-session';
  const suffix = item ? '?service=' + item.slug : '';
  return (
    <>
      <Intro
        icon={LockKeyhole}
        title={tr('Sign in', 'تسجيل الدخول')}
        text={
          isolated
            ? tr(
                'Manage your sessions and check your support tickets.',
                'أدر جلساتك وتابع تذاكر الدعم الخاصة بك.',
              )
            : item
              ? item[lang].title
              : identityOnly
                ? tr(
                    'Sign in to Target firm LLC.',
                    'سجّل الدخول إلى Target firm LLC.',
                  )
                : tr(
                    'Access your requests, messages and account settings.',
                    'اطّلع على طلباتك ورسائلك وإعدادات حسابك.',
                  )
        }
      />
      <Reading>
        {isolated ? (
          <Link className="text-link" href="/session">
            {tr('Sign in or manage devices', 'تسجيل الدخول أو إدارة الأجهزة')}
          </Link>
        ) : !auth ? (
          <>
            <h2>
              {tr(
                'Online sign-in is unavailable',
                'تسجيل الدخول غير متاح حاليًا',
              )}
            </h2>
            <p>
              {tr(
                'No request has been submitted. Please call the firm for assistance.',
                'لم يتم إرسال أي طلب. يُرجى الاتصال بالمكتب للمساعدة.',
              )}
            </p>
            <Call />
          </>
        ) : (
          <>
            <h2>
              {current && !current.expired
                ? tr('You’re signed in', 'أنت مسجّل الدخول')
                : tr('Continue to your account', 'الدخول إلى حسابك')}
            </h2>
            <p>
              {identityOnly
                ? tr(
                    'You can sign in now. Requests and account services are not connected yet.',
                    'يمكنك تسجيل الدخول الآن. خدمات الحساب والطلبات غير متاحة بعد.',
                  )
                : tr(
                    'You’ll sign in on a separate page. Your first visit may create a profile with the firm.',
                    'ستسجل الدخول في صفحة منفصلة. قد يتم إنشاء ملف شخصي لك لدى المكتب في زيارتك الأولى.',
                  )}
            </p>
            {item && (
              <p>
                {tr(
                  'Signing in does not submit a service request.',
                  'تسجيل الدخول لا يرسل طلب خدمة.',
                )}
              </p>
            )}
            {current && !current.expired && (
              <Link
                href={onboardingPath(item?.slug)}
                prefetch={false}
                className="text-link"
              >
                {tr('Open my account', 'فتح حسابي')}
                <ArrowRight size={18} />
              </Link>
            )}
            <a className="action" href={'/auth/login' + suffix}>
              {current && !current.expired
                ? tr('Sign in again', 'تسجيل الدخول مجددًا')
                : tr('Continue to sign in', 'متابعة تسجيل الدخول')}
              <ArrowRight size={18} />
            </a>
            {current && <SignOut lang={lang} />}
          </>
        )}
        <div className="signin-links">
          <Link href="/recovery">
            {tr('Trouble signing in?', 'مشكلة في تسجيل الدخول؟')}
          </Link>
          <Link href={item ? '/' + item.slug : '/services'}>
            {item
              ? tr('Back to service', 'العودة إلى الخدمة')
              : tr('Explore services', 'تصفّح الخدمات')}
          </Link>
        </div>
      </Reading>
    </>
  );
}
