import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())(
      'Pending accounts',
      'الحسابات قيد المراجعة',
    ),
  };
}
export default async function Page() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <AccessHelp
      lang={lang}
      heading={tr('Pending accounts', 'الحسابات قيد المراجعة')}
      description={tr(
        'If your account is pending, you can review your profile and check whether mobile verification is available. Only the firm can confirm account access.',
        'إذا كان حسابك قيد المراجعة، يمكنك مراجعة ملفك الشخصي ومعرفة ما إذا كان التحقق من الهاتف متاحًا. يمكن للمكتب فقط تأكيد صلاحية الدخول.',
      )}
      retry
    />
  );
}
