import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Call } from '@/components/common';
import { Hero, ServiceGuide, PortalGuide } from '@/components/landing';
import { translate } from '@/lib/content';
import { language } from '@/lib/locale';
import { Chapter } from '@/components/public-motion';
import './landing.css';

export default async function Home() {
  const lang = await language(),
    t = translate(lang);
  return (
    <div className="landing" key={lang}>
      <Hero
        lang={lang}
        accounts={process.env.TARGET_RELEASE_PROFILE === 'accounts'}
      />
      <section
        className="choices"
        id="services"
        aria-labelledby="service-title"
        tabIndex={-1}
      >
        <div className="reading">
          <Chapter>
            <h2 id="service-title">
              {t('How can we help?', 'كيف يمكننا مساعدتك؟')}
            </h2>
            <p>
              {t(
                'Choose the situation closest to yours.',
                'اختر الوصف الأقرب إلى حالتك.',
              )}
            </p>
          </Chapter>
          <ServiceGuide lang={lang} />
          <div className="phone-line">
            {t(
              'Unsure where to start? Call us',
              'تحتاج إلى مساعدة في الاختيار؟ اتصل بنا',
            )}{' '}
            <Call />
          </div>
        </div>
      </section>
      {process.env.TARGET_RELEASE_PROFILE !== 'accounts' && (
        <section className="journey" aria-labelledby="portal-title">
          <div className="reading">
            <Chapter>
              <h2 id="portal-title">
                {t('Inside your client portal', 'داخل بوابة العميل')}
              </h2>
              <p>
                {t(
                  'Sign in to send a request and follow it through to a response.',
                  'سجّل الدخول لإرسال طلبك ومتابعته حتى يصلك الرد.',
                )}
              </p>
            </Chapter>
            <PortalGuide lang={lang} />
            <Link className="text-link" prefetch={false} href="/portal">
              {t('Open client portal', 'الدخول إلى بوابة العميل')}{' '}
              <ArrowRight size={18} />
            </Link>
          </div>
        </section>
      )}
      <section aria-labelledby="plan-title" className="plan-note">
        <div className="reading">
          <Chapter>
            <h2 id="plan-title">
              {t(
                'Need legal advice regularly?',
                'هل تحتاج إلى استشارات قانونية بانتظام؟',
              )}
            </h2>
            <p>
              {t(
                'Compare membership fees and see how many consultations, written opinions and call minutes each plan includes.',
                'قارن رسوم العضوية وعدد الاستشارات والآراء المكتوبة ودقائق المكالمات التي تشملها كل باقة.',
              )}
            </p>
            <Link className="text-link" href="/memberships">
              {t('Compare memberships', 'قارن العضويات')}{' '}
              <ArrowRight size={18} />
            </Link>
          </Chapter>
        </div>
      </section>
    </div>
  );
}
