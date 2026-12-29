import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())(
      'Suspended accounts',
      'الحسابات الموقوفة',
    ),
  };
}
export default async function Page() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <AccessHelp
      lang={lang}
      heading={tr('Suspended accounts', 'الحسابات الموقوفة')}
      description={tr(
        'If you received a suspension notice, contact the firm to request a review. Creating another login won’t restore access.',
        'إذا تلقيت إشعارًا بإيقاف الحساب، اتصل بالمكتب لطلب مراجعة. إنشاء طريقة دخول أخرى لن يعيد صلاحية الوصول.',
      )}
    />
  );
}
