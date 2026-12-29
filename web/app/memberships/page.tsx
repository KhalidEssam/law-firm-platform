import Link from 'next/link';
import { ArrowRight, BookMarked } from 'lucide-react';
import { publicCatalog } from '@/lib/api';
import { Intro, ContactBand, Reading } from '@/components/public';
import { Price, tierCopy, Unavailable } from '@/components/plans';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
export async function generateMetadata() {
  return { title: translate(await language())('Memberships', 'العضويات') };
}
export default async function Plans() {
  const lang = await language(),
    tr = translate(lang);
  const result = await publicCatalog().list();
  return (
    <>
      <Intro
        icon={BookMarked}
        title={tr('Memberships', 'العضويات')}
        text={tr(
          'Compare fees, billing periods and the legal services included in each plan.',
          'قارن الرسوم وفترات الفوترة والخدمات القانونية التي تشملها كل خطة.',
        )}
      />
      <Reading wide>
        {!result.ok ? (
          <Unavailable
            lang={lang}
            status={result.status}
            href="/memberships"
            showPhone
          />
        ) : result.data.length === 0 ? (
          <h2>
            {tr(
              'No membership plans are currently listed.',
              'لا توجد خطط عضوية معروضة حاليًا.',
            )}
          </h2>
        ) : (
          <div className="directory">
            {result.data.map((tier) => {
              const { name, description } = tierCopy(tier, lang);
              return (
                <Link
                  className="directory-link plan-link"
                  href={'/memberships/' + tier.id}
                  key={tier.id}
                >
                  <div>
                    <h2 dir="auto">{name}</h2>
                    {description && <p dir="auto">{description}</p>}
                  </div>
                  <div className="terms">
                    <Price tier={tier} lang={lang} />
                    <span className="text-link">
                      {tr('Plan details', 'تفاصيل الخطة')}{' '}
                      <ArrowRight size={18} />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Reading>
      {result.ok && <ContactBand lang={lang} />}
    </>
  );
}
