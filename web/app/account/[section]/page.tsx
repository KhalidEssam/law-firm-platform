import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import { currentAccount } from '@/lib/auth/self';
import { challenge, fields } from '@/lib/auth/contracts';
import { config, settingsEnabled, mobileEnabled } from '@/lib/auth/session';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
import { Account, AccountError, Badge } from '@/components/account';
import { ProfileForm, MobileForm } from '@/components/account-forms';

type Props = { params: Promise<{ section: string }> };
export async function generateMetadata() {
  return {
    title: translate(await language())('Account settings', 'إعدادات الحساب'),
  };
}
export default async function Settings({ params }: Props) {
  const { section } = await params;
  if (!['profile', 'mobile', 'security'].includes(section)) notFound();
  const lang = await language(),
    tr = translate(lang);
  const result = await currentAccount();
  if (!result.ok) return <AccountError lang={lang} status={result.status} />;
  const { current, user } = result;
  const canEdit = current.selfService === true;
  const pending = challenge.safeParse(current.challenge).data;
  const profile = Object.fromEntries(
    Object.keys(fields.shape).map((k) => [
      k,
      user[k as keyof typeof fields.shape] ?? '',
    ]),
  );
  const settings =
    canEdit &&
    settingsEnabled &&
    config &&
    new URL(config.api).hostname !== new URL(config.app).hostname
      ? config.api + '/account/login-methods'
      : null;
  const denied = (
    <p>
      {tr(
        'This sign-in has read-only access to your profile.',
        'يتيح لك تسجيل الدخول هذا عرض ملفك الشخصي فقط.',
      )}
    </p>
  );
  return (
    <Account tab={'/account/' + section} lang={lang}>
      {section === 'profile' ? (
        <>
          <h2>{tr('Personal details', 'البيانات الشخصية')}</h2>
          <div className="email-line">
            <bdi>{user.email}</bdi>
            <Badge lang={lang} verified={user.emailVerified} />
          </div>
          {!canEdit && denied}
          <ProfileForm
            key={current.formKey}
            lang={lang}
            values={profile}
            formKey={current.formKey}
            readOnly={!canEdit}
          />
        </>
      ) : section === 'mobile' ? (
        <>
          <h2>{tr('Mobile verification', 'التحقق من الهاتف')}</h2>
          <div className="email-line">
            <Badge lang={lang} verified={user.mobileVerified} />
          </div>
          {user.mobileVerified ? (
            <p>
              {tr(
                'Your account shows a verified mobile.',
                'تم التحقق من الهاتف في حسابك.',
              )}
            </p>
          ) : !canEdit ? (
            denied
          ) : !mobileEnabled ? (
            <p>
              {tr(
                'Mobile verification is currently unavailable. Please try again later.',
                'التحقق من الهاتف غير متاح حاليًا. يرجى المحاولة لاحقًا.',
              )}
            </p>
          ) : (
            <MobileForm
              key={current.formKey}
              lang={lang}
              formKey={current.formKey}
              pending={
                pending
                  ? {
                      last: pending.phone.slice(-4),
                      expires: pending.expires,
                      resend: pending.resend,
                    }
                  : undefined
              }
            />
          )}
        </>
      ) : (
        <>
          <h2>{tr('Account security', 'أمان الحساب')}</h2>
          <p>
            {tr(
              'Use the separate sign-in settings page to connect, restore or remove a login, or choose your primary sign-in method. You’ll be asked to sign in again.',
              'استخدم صفحة إعدادات تسجيل الدخول المنفصلة لربط طريقة دخول أو استعادتها أو إزالتها أو تحديد الطريقة الأساسية. سيُطلب منك تسجيل الدخول مجددًا.',
            )}
          </p>
          {settings ? (
            <a
              className="action"
              href={settings}
              referrerPolicy="no-referrer"
              rel="noreferrer"
            >
              {tr('Manage sign-in methods', 'إدارة طرق الدخول')}{' '}
              <ArrowUpRight size={18} />
            </a>
          ) : !canEdit ? (
            denied
          ) : (
            <p className="intent">
              {tr(
                'Sign-in settings are currently unavailable.',
                'إعدادات تسجيل الدخول غير متاحة حاليًا.',
              )}
            </p>
          )}
          <Link className="text-link" href="/recovery">
            {tr('Account recovery help', 'مساعدة في استعادة الحساب')}
          </Link>
        </>
      )}
    </Account>
  );
}
