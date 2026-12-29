import { Suspense } from 'react';
import { publicCatalog } from '@/lib/api';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Intro, Reading, ContactBand } from '@/components/public';
import { language } from '@/lib/locale';
import { services, translate } from '@/lib/content';
export async function generateMetadata() {
  return { title: translate(await language())('Services', 'الخدمات') };
}
async function PracticeAreas({ lang }: { lang: 'en' | 'ar' }) {
  const tr = translate(lang);
  const result = await publicCatalog().specializations();
  if (!result.ok)
    return (
      <p role="status">
        {tr(
          'Practice areas are currently unavailable.',
          'التخصصات غير متاحة حاليًا.',
        )}{' '}
        <Link className="text-link" href="/services">
          {tr('Try again', 'حاول مجددًا')}
        </Link>
      </p>
    );
  if (!result.data.data.length)
    return (
      <p>
        {tr('No practice areas listed yet.', 'لا توجد تخصصات منشورة حاليًا.')}
      </p>
    );
  return (
    <ul>
      {result.data.data.map((area) => {
        const description =
          lang === 'ar' ? area.descriptionAr : area.description;
        return (
          <li key={area.id}>
            <h3>{lang === 'ar' ? area.nameAr : area.name}</h3>
            {description && <p>{description}</p>}
          </li>
        );
      })}
    </ul>
  );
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
        {process.env.PUBLIC_CATALOG_PREVIEW === 'true' && (
          <section className="practice-areas">
            <h2>{tr('Practice areas', 'التخصصات القانونية')}</h2>
            <Suspense
              fallback={
                <p role="status">
                  {tr('Loading practice areas…', 'جارٍ تحميل التخصصات…')}
                </p>
              }
            >
              <PracticeAreas lang={lang} />
            </Suspense>
          </section>
        )}
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
