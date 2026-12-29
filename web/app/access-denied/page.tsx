import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return { title: translate(await language())('Access denied', 'تعذّر الوصول') };
}
export default async function Page() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <AccessHelp
      lang={lang}
      heading={tr('Access denied', 'تعذّر الوصول')}
      description={tr(
        'This login cannot access the requested account action. Try your original sign-in method or contact the firm.',
        'لا تسمح طريقة الدخول هذه بالوصول إلى الإجراء المطلوب. جرّب طريقة دخولك الأصلية أو اتصل بالمكتب.',
      )}
    />
  );
}
