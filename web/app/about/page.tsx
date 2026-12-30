import { Action } from '@/components/common';
import { Intro, Reading, ContactBand } from '@/components/public';
import { translate, firm } from '@/lib/content';
import { language } from '@/lib/locale';
export async function generateMetadata() {
  return { title: translate(await language())('About', 'عن المكتب') };
}
export default async function About() {
  const accounts = process.env.TARGET_RELEASE_PROFILE === 'accounts';
  const lang = await language(),
    tr = translate(lang);
  return (
    <>
      <Intro
        title={<bdi lang="en">{firm}</bdi>}
        text={tr(
          'Our lawyers advise on legal questions, prepare written opinions and assist with disputes.',
          'يقدّم محامونا الاستشارات القانونية والآراء المكتوبة ويساعدونك في التعامل مع النزاعات.',
        )}
      />
      <Reading>
        <h2>{tr('Working with the firm', 'كيف نعمل معك')}</h2>
        <p>
          {accounts
            ? tr(
                'Contact the firm to discuss the decision you need to make and the advice you need.',
                'تواصل مع المكتب لمناقشة القرار الذي تحتاج إلى اتخاذه والمشورة التي تحتاج إليها.',
              )
            : tr(
                'Start with the decision you need to make. You can ask a lawyer a question online, arrange a call, or request a written opinion to refer back to.',
                'ابدأ بالقرار الذي تحتاج إلى اتخاذه. يمكنك طرح سؤال على محامٍ عبر الإنترنت أو تحديد موعد لمكالمة أو طلب رأي مكتوب للرجوع إليه.',
              )}
        </p>
        <p>
          {accounts
            ? tr(
                'For a dispute, tell us who is involved and where the case stands.',
                'إذا كان لديك نزاع، فأخبرنا عن أطرافه والمرحلة التي وصلت إليها القضية.',
              )
            : tr(
                'For a dispute, tell us who is involved and where the case stands. Your client portal brings together the fee quote, hearing dates and updates on your case.',
                'إذا كان لديك نزاع، فأخبرنا عن أطرافه والمرحلة التي وصلت إليها القضية. تجمع بوابة العميل عرض الأتعاب ومواعيد الجلسات ومستجدات القضية في مكان واحد.',
              )}
        </p>
        <Action href="/services">
          {tr('Explore services', 'تصفّح الخدمات')}
        </Action>
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
