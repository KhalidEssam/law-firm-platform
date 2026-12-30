import { cookies, headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { UserRoundPlus } from 'lucide-react';
import { Intro, Reading } from '@/components/public';
import { onboardingContext } from '@/lib/auth/onboarding';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';

export default async function Register() {
  if (!onboardingContext(await headers(), await cookies())) notFound();
  const tr = translate(await language());
  return (
    <>
      <Intro
        icon={UserRoundPlus}
        title={tr('Customer registration', 'تسجيل العملاء')}
        text={tr(
          'Use a test account and fictional details only. Sign in to start or resume your application.',
          'استخدم حسابًا تجريبيًا وبيانات وهمية فقط. سجّل الدخول لبدء طلبك أو متابعته.',
        )}
      />
      <Reading>
        <p>
          {tr(
            'We will check your verified email first. You choose whether to create an account in the next step.',
            'سنتحقق أولاً من بريدك الإلكتروني الموثّق. يمكنك اختيار إنشاء الحساب في الخطوة التالية.',
          )}
        </p>
        <form action="/session/enroll" method="post">
          <button className="text-link">
            {tr('Continue securely', 'متابعة آمنة')}
          </button>
        </form>
      </Reading>
    </>
  );
}
