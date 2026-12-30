import { translate, type Language } from '@/lib/content';

export function Notice({
  error,
  lang,
}: {
  error?: string | null;
  lang: Language;
}) {
  if (!error) return null;
  const tr = translate(lang);
  const messages = new Map([
    [
      'expired',
      tr(
        'Your session ended. Sign in again.',
        'انتهت جلستك. سجّل الدخول مجددًا.',
      ),
    ],
    [
      'denied',
      tr(
        'Access denied. Try your original sign-in method and complete any verification. If you still need help, contact the firm.',
        'الوصول مرفوض. استخدم طريقة دخولك الأصلية وأكمل خطوات التحقق. إذا كنت لا تزال بحاجة إلى مساعدة، تواصل مع المكتب.',
      ),
    ],
    [
      'missing',
      tr('This item is no longer available.', 'لم يعد هذا العنصر متاحًا.'),
    ],
    [
      'refresh',
      tr(
        'The information changed. Refresh before continuing.',
        'تغيّرت المعلومات. حدّث الصفحة قبل المتابعة.',
      ),
    ],
    [
      'limited',
      tr(
        'Too many requests. Wait before trying again.',
        'طلبات كثيرة. انتظر قليلًا قبل المحاولة مجددًا.',
      ),
    ],
    [
      'retry',
      tr(
        'Sign-in failed. Please start a new sign-in.',
        'تعذّر تسجيل الدخول. ابدأ تسجيل دخول جديدًا.',
      ),
    ],
  ]);
  return (
    <p role="alert">
      {messages.get(error) ??
        tr(
          'Service temporarily unavailable. Check your session later.',
          'الخدمة غير متاحة مؤقتًا. تحقّق من جلستك لاحقًا.',
        )}
    </p>
  );
}
