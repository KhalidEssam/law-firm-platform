import { CircleAlert, RotateCw } from 'lucide-react';
import { translate, type Language } from '@/lib/content';
import { formatPrice, type Tier } from '@/lib/catalog';
import { Call } from './common';

export function Unavailable({
  lang,
  status,
  href,
  showPhone = false,
}: {
  lang: Language;
  status: number;
  href: string;
  showPhone?: boolean;
}) {
  const tr = translate(lang);
  const title =
    status === 429
      ? tr('Too many requests', 'طلبات كثيرة')
      : status === 404
        ? tr('Plan information unavailable', 'تفاصيل الخطة غير متاحة')
        : tr(
            'Membership information is unavailable',
            'معلومات العضوية غير متاحة حاليًا',
          );
  return (
    <div role="status" className="notice">
      <CircleAlert size={29} className="accent" />
      <h2>{title}</h2>
      <p>
        {status === 429
          ? tr(
              'Please wait before trying again.',
              'يرجى الانتظار قبل إعادة المحاولة.',
            )
          : tr(
              'Please try again later or call the firm for details.',
              'يُرجى المحاولة لاحقًا أو الاتصال بالمكتب لمعرفة التفاصيل.',
            )}
      </p>
      <div className="actions">
        {showPhone && <Call />}
        <a className="text-link" href={href}>
          <RotateCw size={16} />
          {tr('Try again', 'حاول مجددًا')}
        </a>
      </div>
    </div>
  );
}
export function tierCopy(tier: Tier, lang: Language) {
  return {
    name: (lang === 'ar' && tier.nameAr) || tier.name,
    description: (lang === 'ar' && tier.descriptionAr) || tier.description,
  };
}
export function Price({ tier, lang }: { tier: Tier; lang: Language }) {
  const tr = translate(lang);
  const cycle = {
    monthly: tr('Monthly', 'شهريًا'),
    quarterly: tr('Quarterly', 'ربع سنوي'),
    yearly: tr('Yearly', 'سنويًا'),
  };
  return (
    <div className="price">
      <bdi>{formatPrice(tier, lang)}</bdi> · {cycle[tier.billingCycle]}
    </div>
  );
}
export function Limits({ tier, lang }: { tier: Tier; lang: Language }) {
  const tr = translate(lang);
  const names = {
    consultationsPerMonth: tr('Consultations', 'الاستشارات'),
    opinionsPerMonth: tr('Legal opinions', 'الآراء القانونية'),
    casesPerMonth: tr('Cases', 'القضايا'),
    servicesPerMonth: tr('Services', 'الخدمات'),
    callMinutesPerMonth: tr('Call minutes', 'دقائق المكالمات'),
  };
  return (
    <>
      <h2>{tr('Monthly limits', 'الحدود الشهرية')}</h2>
      <dl>
        {(Object.keys(names) as Array<keyof typeof names>).map((key) => (
          <div key={key}>
            <dt>{names[key]}</dt>
            <dd>
              {tier.quota[key]?.toLocaleString(tr('en', 'ar-EG')) ??
                tr('Not listed', 'غير محدد')}
            </dd>
          </div>
        ))}
      </dl>
      {tier.benefits.length > 0 && (
        <>
          <h2>{tr('Benefits', 'المزايا')}</h2>
          <ul>
            {tier.benefits.map((b, i) => (
              <li key={i} dir="auto">
                {b}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
