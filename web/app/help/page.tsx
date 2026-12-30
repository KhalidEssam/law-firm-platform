import { BookOpen, Plus } from 'lucide-react';
import { Intro, Reading, ContactBand, TextLink } from '@/components/public';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
export async function generateMetadata() {
  return { title: translate(await language())('Help', 'المساعدة') };
}
export default async function Help() {
  const lang = await language(),
    tr = translate(lang);
  const questions = [
    [
      tr('Which service should I choose?', 'أي خدمة أختار؟'),
      tr(
        'For a question you want to discuss, start with a consultation or schedule a call. For an assessment you can keep, request a written opinion. Choose litigation for a dispute or an existing case.',
        'لمناقشة سؤال، ابدأ باستشارة أو حدّد موعدًا لمكالمة. إذا كنت بحاجة إلى تقييم تحتفظ به، فاطلب رأيًا مكتوبًا. اختر التقاضي إذا كان لديك نزاع أو قضية قائمة.',
      ),
      '/services',
      tr('Compare services', 'قارن الخدمات'),
    ],
    [
      tr('How do I follow a request?', 'كيف أتابع طلبي؟'),
      tr(
        'Sign in with the account you used to send the request. Open the client portal and choose the request to see its status and updates.',
        'سجّل الدخول بالحساب الذي أرسلت منه الطلب. افتح بوابة العميل واختر الطلب للاطّلاع على حالته ومستجداته.',
      ),
      '/portal',
      tr('Open client portal', 'الدخول إلى بوابة العميل'),
    ],
    [
      tr('Where can I find plan prices?', 'أين أجد أسعار الخطط؟'),
      tr(
        'The membership catalog lists available plans, prices and billing periods. Open a plan to see its monthly limits. If the catalog is unavailable, call the firm.',
        'يعرض دليل العضويات الخطط المتاحة والأسعار وفترات الفوترة. افتح الخطة للاطّلاع على حدودها الشهرية. إذا تعذّر عرض الدليل، فاتصل بالمكتب.',
      ),
      '/memberships',
      tr('View memberships', 'عرض العضويات'),
    ],
    [
      tr('What if I can’t sign in?', 'ماذا أفعل إذا تعذّر تسجيل الدخول؟'),
      tr(
        'Try your original sign-in method. If you no longer have access, contact the firm. Keep passwords and verification codes private.',
        'جرّب طريقة الدخول الأصلية. إذا فقدت إمكانية الوصول، فاتصل بالمكتب. حافظ على سرية كلمات المرور ورموز التحقق.',
      ),
      '/recovery',
      tr('Account recovery', 'استعادة الحساب'),
    ],
  ];
  return (
    <>
      <Intro
        icon={BookOpen}
        title={
          lang === 'en' ? (
            <>
              Common <em>questions</em>
            </>
          ) : (
            <>
              أسئلة <em>شائعة</em>
            </>
          )
        }
        text={tr(
          'Find help with services, requests, memberships and your account.',
          'تعرّف على الخدمات وكيفية متابعة طلباتك وإدارة عضويتك وحسابك.',
        )}
      />
      <Reading wide>
        <div className="questions">
          {questions
            .filter(
              ([, , href]) =>
                process.env.TARGET_RELEASE_PROFILE !== 'accounts' ||
                !['/portal', '/recovery'].includes(href),
            )
            .map(([question, answer, href, label], i) => (
              <details name="help" key={href} open={i === 0}>
                <summary>
                  {question}
                  <Plus size={23} />
                </summary>
                <div>
                  <p>{answer}</p>
                  <TextLink href={href}>{label}</TextLink>
                </div>
              </details>
            ))}
        </div>
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
