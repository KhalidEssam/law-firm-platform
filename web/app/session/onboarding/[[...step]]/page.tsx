import Link from 'next/link';
import { headers, cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Intro, Reading } from '@/components/public';
import {
  base,
  onboardingContext,
  paths,
  progress,
} from '@/lib/auth/onboarding';
import { phone, translate } from '@/lib/content';
import { language } from '@/lib/locale';

function Form({
  op,
  label,
  children,
}: {
  op: string;
  label: string;
  children?: ReactNode;
}) {
  return (
    <form method="post" action={'/session/onboarding-action/' + op}>
      {children}
      <p>
        <button className="text-link" type="submit">
          {label}
        </button>
      </p>
    </form>
  );
}
export default async function Onboarding({
  params,
  searchParams,
}: {
  params: Promise<{ step?: string[] }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = onboardingContext(await headers(), await cookies());
  if (!ctx) notFound();
  const lang = await language(),
    tr = translate(lang);
  const step = (await params).step?.join('/') ?? '';
  const error = (await searchParams).error;
  const here = step ? '/' + step : '';
  if (here === '/recovery')
    return (
      <>
        <Intro
          title={tr('Check your sign-in', 'تحقّق من تسجيل الدخول')}
          icon={ClipboardCheck}
          text={tr(
            'Your request could not continue. If approved, sign in again. Otherwise resume with the same sign-in method or contact the firm.',
            'تعذر إكمال الطلب. إذا تمت الموافقة، سجّل الدخول مجددًا. وإلا فتابع بنفس طريقة الدخول أو تواصل مع المكتب.',
          )}
        />
        <Reading>
          <p>
            <Link prefetch={false} href="/session">
              {tr('Sign in', 'تسجيل الدخول')}
            </Link>
          </p>
          <p>
            <Link prefetch={false} href="/session/register">
              {tr('Resume registration', 'متابعة التسجيل')}
            </Link>
          </p>
          <a dir="ltr" href={phone.href}>
            {phone.number}
          </a>
        </Reading>
      </>
    );
  if (!Object.values(paths).some((p) => p === here)) notFound();
  const status = await progress(ctx);
  if (!status) redirect(base + '/recovery');
  const { state, ending } = status;
  if (paths[state] !== here)
    redirect(
      base +
        paths[state] +
        (error === 'limited' || error === 'invalid' ? '?error=' + error : ''),
    );
  const titles = {
    registration_required: tr(
      'Create your customer account',
      'إنشاء حساب العميل',
    ),
    profile_required: tr('Your details', 'بياناتك'),
    mobile_verification_required: tr('Verify your mobile', 'تأكيد رقم الهاتف'),
    ready_to_submit: tr('Request approval', 'طلب الموافقة'),
    pending_approval: tr('Awaiting review', 'قيد المراجعة'),
  };
  return (
    <>
      <Intro
        title={titles[state]}
        icon={ClipboardCheck}
        text={tr(
          'Local test only. Use fictional information. Access requires manual approval.',
          'اختبار محلي فقط. استخدم بيانات وهمية. يتطلب الدخول موافقة يدوية.',
        )}
      />
      <Reading>
        {error === 'limited' ? (
          <p role="alert">
            {tr(
              'Too many attempts. Wait before trying again.',
              'محاولات كثيرة. انتظر قبل المحاولة مجددًا.',
            )}
          </p>
        ) : error === 'invalid' ? (
          <p role="alert">
            {tr(
              'Check your details or request a new code.',
              'راجع بياناتك أو اطلب رمزًا جديدًا.',
            )}
          </p>
        ) : null}
        {state === 'registration_required' && (
          <Form
            op="register"
            label={tr('Create pending account', 'إنشاء حساب قيد المراجعة')}
          >
            <input type="hidden" name="confirm" value="yes" />
            <p>
              {tr(
                'We will save your verified sign-in and email to a new customer record.',
                'سنحفظ هوية الدخول والبريد الموثّق في سجل عميل جديد.',
              )}
            </p>
          </Form>
        )}
        {state === 'profile_required' && (
          <Form op="profile" label={tr('Save and continue', 'حفظ ومتابعة')}>
            <p>
              <label>
                {tr('Full name', 'الاسم الكامل')}{' '}
                <input
                  name="fullName"
                  minLength={2}
                  maxLength={120}
                  autoComplete="off"
                  required
                />
              </label>
            </p>
            <p>
              <label>
                {tr('City (optional)', 'المدينة (اختياري)')}{' '}
                <input name="city" maxLength={80} />
              </label>
            </p>
            <p>
              <label>
                {tr('Profession (optional)', 'المهنة (اختياري)')}{' '}
                <input name="profession" maxLength={80} />
              </label>
            </p>
            <p>
              <label>
                {tr('Preferred language', 'اللغة المفضلة')}{' '}
                <select name="language" defaultValue={lang}>
                  <option value="en">English</option>
                  <option value="ar">العربية</option>
                </select>
              </label>
            </p>
            <p>
              <label>
                <input
                  type="checkbox"
                  required
                  name="terms"
                  value="terms-local-v1"
                />{' '}
                {tr(
                  'I accept the test terms (v1). No legal services are provided.',
                  'أقبل شروط الاختبار (١). لا تقدم خدمات قانونية.',
                )}
              </label>
            </p>
            <p>
              <label>
                <input
                  type="checkbox"
                  required
                  name="privacy"
                  value="privacy-local-v1"
                />{' '}
                {tr(
                  'I agree to local storage of test details for this rehearsal (privacy v1).',
                  'أوافق على تخزين بيانات الاختبار محليًا لهذه التجربة (الخصوصية ١).',
                )}
              </label>
            </p>
          </Form>
        )}
        {state === 'mobile_verification_required' && (
          <>
            {ending && (
              <Form op="verify" label={tr('Verify code', 'تأكيد الرمز')}>
                <p>
                  {tr(
                    'Enter the six-digit test code for the number ending in ',
                    'أدخل رمز الاختبار المكوّن من ستة أرقام للرقم المنتهي بـ ',
                  )}
                  <bdi>{ending}</bdi>
                </p>
                <label>
                  {tr('Code', 'الرمز')}{' '}
                  <input
                    dir="ltr"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    pattern="[0-9]{6}"
                    maxLength={6}
                  />
                </label>
              </Form>
            )}
            <Form
              op="send"
              label={
                ending
                  ? tr('Send a replacement code', 'إرسال رمز بديل')
                  : tr('Send test code', 'إرسال رمز الاختبار')
              }
            >
              <p>
                {tr(
                  'Test codes stay in the local inbox for up to five minutes. Wait one minute to resend.',
                  'تبقى رموز الاختبار في الصندوق المحلي لخمس دقائق كحد أقصى. انتظر دقيقة لإعادة الإرسال.',
                )}
              </p>
              <label>
                {tr('International mobile number', 'رقم الهاتف الدولي')}{' '}
                <input
                  dir="ltr"
                  name="phone"
                  type="tel"
                  maxLength={32}
                  placeholder="+20…"
                  required
                />
              </label>
            </Form>
          </>
        )}
        {state === 'ready_to_submit' && (
          <Form op="submit" label={tr('Submit for review', 'إرسال للمراجعة')}>
            <input type="hidden" name="confirm" value="yes" />
            <p>
              {tr(
                'Your mobile is verified. Submit your profile to the firm for review.',
                'تم تأكيد هاتفك. أرسل بياناتك إلى المكتب للمراجعة.',
              )}
            </p>
          </Form>
        )}
        {state === 'pending_approval' && (
          <>
            <p>
              {tr(
                'Your application was submitted. Sign in again after approval.',
                'تم إرسال طلبك. سجّل الدخول مجددًا بعد الموافقة.',
              )}
            </p>
            <form action="/session/start" method="post">
              <button className="text-link">
                {tr('Sign in', 'تسجيل الدخول')}
              </button>
            </form>
          </>
        )}
        <Form
          op="cancel"
          label={tr(
            'End this sign-in and keep saved progress',
            'إنهاء الجلسة والاحتفاظ بالتقدم المحفوظ',
          )}
        />
      </Reading>
    </>
  );
}
