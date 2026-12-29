import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Intro, Reading, ContactBand } from '@/components/public';
import { language } from '@/lib/locale';
import { services, translate } from '@/lib/content';
export async function generateMetadata() {
  return { title: translate(await language())('Services', 'الخدمات') };
}
export default async function Services() {
  const lang = await language(),
    tr = translate(lang);
  return (
    <>
      <Intro
        title={
          lang === 'en' ? (
            <>
              Legal <em>services</em>
            </>
          ) : (
            <>
              الخدمات <em>القانونية</em>
            </>
          )
        }
        text={tr(
          'Choose a service to see what to prepare before you speak with a lawyer.',
          'اختر الخدمة لمعرفة ما تحتاج إلى تحضيره قبل التحدّث إلى محامٍ.',
        )}
      />
      <Reading wide>
        <div className="directory">
          {services.map(({ icon: Icon, slug, ...copy }) => (
            <Link key={slug} href={'/' + slug} className="directory-link">
              <Icon size={30} />
              <div>
                <h2>{copy[lang].title}</h2>
                <p>{copy[lang].summary}</p>
              </div>
              <ArrowRight size={23} />
            </Link>
          ))}
        </div>
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
