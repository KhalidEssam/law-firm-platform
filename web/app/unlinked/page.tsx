import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())(
      'Login not connected',
      'طريقة الدخول غير مرتبطة',
    ),
  };
}
export default async function Page() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <AccessHelp
      lang={lang}
      heading={tr('Login not connected', 'طريقة الدخول غير مرتبطة')}
      description={tr(
        'If a login isn’t connected, sign in with your original method. Use Security to connect or restore a login. Matching email addresses alone cannot link accounts.',
        'إذا كانت طريقة الدخول غير مرتبطة، سجّل الدخول بطريقتك الأصلية. استخدم إعدادات الأمان للربط أو الاستعادة. تطابق البريد الإلكتروني وحده لا يكفي لربط الحسابات.',
      )}
    />
  );
}
