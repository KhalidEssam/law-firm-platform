import { Phone } from 'lucide-react';
import { Call } from '@/components/common';
import { Intro, Reading, TextLink } from '@/components/public';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
export async function generateMetadata() {
  return { title: translate(await language())('Contact', 'اتصل بنا') };
}
export default async function Contact() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <>
      <Intro
        icon={Phone}
        title={
          lang === 'en' ? (
            <>
              Contact <em>the firm</em>
            </>
          ) : (
            <>
              اتصل <em>بالمكتب</em>
            </>
          )
        }
        text={tr(
          'Call us to discuss your question, ask about memberships or arrange a consultation.',
          'اتصل بنا لمناقشة سؤالك أو الاستفسار عن العضويات أو ترتيب استشارة.',
        )}
      >
        <Call />
      </Intro>
      <Reading>
        <h2>{tr('Before you call', 'قبل الاتصال')}</h2>
        <p>
          {tr(
            'Have a brief summary and any important dates ready. Ask how to share documents privately before sending anything.',
            'حضّر ملخصًا موجزًا وأي تواريخ مهمة. اسأل عن طريقة مشاركة المستندات بخصوصية قبل إرسالها.',
          )}
        </p>
        <div className="related">
          <TextLink href="/calls">
            {tr('Schedule a call', 'حدّد موعدًا لمكالمة')}
          </TextLink>
          <TextLink href="/help">
            {tr('Common questions', 'أسئلة شائعة')}
          </TextLink>
        </div>
      </Reading>
    </>
  );
}
