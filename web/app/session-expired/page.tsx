import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())(
      'Please sign in again',
      'يرجى تسجيل الدخول مجددًا',
    ),
  };
}
export default async function Page() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <AccessHelp
      lang={lang}
      heading={tr('Please sign in again', 'يرجى تسجيل الدخول مجددًا')}
      description={tr(
        'Your session is no longer valid. Sign in again and review your account before resubmitting any changes.',
        'انتهت صلاحية جلستك. سجّل الدخول مجددًا وراجع حسابك قبل إعادة إرسال أي تعديلات.',
      )}
    />
  );
}
