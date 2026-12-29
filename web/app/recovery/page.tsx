import Link from 'next/link';
import { AccessHelp } from '@/components/account';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())('Account recovery', 'استعادة الحساب'),
  };
}
export default async function Recovery({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const lang = await language(),
    tr = translate(lang);
  const { reason } = await searchParams;
  const text =
    reason === 'login'
      ? tr(
          'Sign-in couldn’t be completed. Start a new sign-in from this site and use your original login.',
          'تعذّر إكمال تسجيل الدخول. ابدأ من هذا الموقع واستخدم طريقة دخولك الأصلية.',
        )
      : reason === 'logout'
        ? tr(
            'We couldn’t confirm sign-out with the identity provider. Close your browser before leaving this device.',
            'تعذّر تأكيد تسجيل الخروج لدى مزود الهوية. أغلق المتصفح قبل مغادرة هذا الجهاز.',
          )
        : reason === 'conflict'
          ? tr(
              'Your account needs review. Use an existing login or contact the firm.',
              'يحتاج حسابك إلى مراجعة. استخدم طريقة دخول سابقة أو اتصل بالمكتب.',
            )
          : tr(
              'Try a sign-in method you’ve used before. If you lost access to all methods or your second factor, contact the firm for verification.',
              'جرّب إحدى طرق الدخول السابقة. إذا فقدت جميع طرق الدخول أو وسيلة التحقق الإضافية، اتصل بالمكتب للتحقق من هويتك.',
            );
  return (
    <>
      <AccessHelp
        lang={lang}
        heading={tr('Account recovery', 'استعادة الحساب')}
        description={text}
      />
      <div className="wrap recovery-links">
        <Link href="/pending">
          {tr('Pending accounts', 'الحسابات قيد المراجعة')}
        </Link>
        <Link href="/unlinked">
          {tr('Unlinked logins', 'طرق الدخول غير المرتبطة')}
        </Link>
        <Link href="/suspended">
          {tr('Suspended accounts', 'الحسابات الموقوفة')}
        </Link>
      </div>
    </>
  );
}
