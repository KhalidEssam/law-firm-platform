import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BookMarked } from 'lucide-react';
import { publicCatalog } from '@/lib/api';
import { tierId } from '@/lib/catalog';
import { Intro, ContactBand, Reading } from '@/components/public';
import { Price, tierCopy, Unavailable, Limits } from '@/components/plans';
import { translate, type Language } from '@/lib/content';
import { language } from '@/lib/locale';

export async function generateMetadata() {
  return { title: translate(await language())('Plan details', 'تفاصيل الخطة') };
}

async function Services({
  id,
  selected,
  lang,
}: {
  id: number;
  selected: unknown;
  lang: Language;
}) {
  const tr = translate(lang);
  const href = '/memberships/' + id;
  const result = await publicCatalog().services(id);
  if (!result.ok)
    return <Unavailable status={result.status} lang={lang} href={href} />;
  if (!result.data.length)
    return (
      <p>
        {tr('No individual services listed.', 'لا توجد خدمات منفصلة معروضة.')}
      </p>
    );
  const active = result.data.find((row) => row.serviceId === selected);
  const quota = active ? await publicCatalog().quota(id, active) : null;
  return (
    <>
      {result.data.map((item) => {
        const link =
          href +
          '?service=' +
          encodeURIComponent(item.serviceId) +
          '#allowance';
        return (
          <div className="service-limit" key={item.serviceId}>
            <p>
              {item.serviceId === 'consultation' ? (
                tr('Legal consultation', 'استشارة قانونية')
              ) : (
                <>
                  {tr('Service reference', 'مرجع الخدمة')}{' '}
                  <bdi>{item.serviceId}</bdi>
                </>
              )}
            </p>
            {item.discountPercent > 0 && (
              <p>
                {tr('Discount', 'الخصم')}{' '}
                {item.discountPercent.toLocaleString(tr('en', 'ar-EG'))}%
              </p>
            )}
            {active === item && quota ? (
              <div id="allowance" tabIndex={-1}>
                {!quota.ok ? (
                  <Unavailable lang={lang} status={quota.status} href={link} />
                ) : !quota.data ? (
                  <p>{tr('Allowance unavailable.', 'الحصة غير متاحة.')}</p>
                ) : (
                  <dl>
                    {quota.data.isUnlimited ? (
                      <div>
                        <dt>{tr('Allowance', 'الحصة')}</dt>
                        <dd>{tr('Unlimited', 'غير محدودة')}</dd>
                      </div>
                    ) : (
                      <>
                        <div>
                          <dt>{tr('Monthly', 'شهريًا')}</dt>
                          <dd>
                            {quota.data.quotaPerMonth?.toLocaleString(
                              tr('en', 'ar-EG'),
                            ) ?? tr('Not listed', 'غير محدد')}
                          </dd>
                        </div>
                        <div>
                          <dt>{tr('Yearly', 'سنويًا')}</dt>
                          <dd>
                            {quota.data.quotaPerYear?.toLocaleString(
                              tr('en', 'ar-EG'),
                            ) ?? tr('Not listed', 'غير محدد')}
                          </dd>
                        </div>
                      </>
                    )}
                    <div>
                      <dt>
                        {tr(
                          'Unused allowance rolls over',
                          'ترحيل الحصة المتبقية',
                        )}
                      </dt>
                      <dd>
                        {quota.data.rolloverUnused
                          ? tr('Yes', 'نعم')
                          : tr('No', 'لا')}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            ) : (
              <Link prefetch={false} className="text-link" href={link}>
                {tr('Check allowance', 'عرض الحصة')}
              </Link>
            )}
          </div>
        );
      })}
    </>
  );
}

export default async function Detail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ service?: string | string[] }>;
}) {
  const id = tierId((await params).id);
  if (!id) notFound();
  const lang = await language(),
    tr = translate(lang);
  const result = await publicCatalog().detail(id);
  const back = (
    <Link className="text-link" href="/memberships">
      <ArrowLeft size={18} />
      {tr('All memberships', 'كل العضويات')}
    </Link>
  );
  if (!result.ok)
    return (
      <>
        <Intro icon={BookMarked} title={tr('Plan details', 'تفاصيل الخطة')} />
        <Reading>
          {result.status === 404 ? (
            <p>
              {tr(
                'This plan is no longer available.',
                'هذه الخطة لم تعد متاحة.',
              )}
            </p>
          ) : (
            <Unavailable
              lang={lang}
              href={'/memberships/' + id}
              status={result.status}
            />
          )}
          {back}
        </Reading>
        <ContactBand lang={lang} />
      </>
    );
  const { name, description } = tierCopy(result.data, lang);
  return (
    <>
      <Intro icon={BookMarked} title={name} text={description ?? ''}>
        <Price tier={result.data} lang={lang} />
      </Intro>
      <Reading>
        <div className="allowances">
          <section>
            <Limits tier={result.data} lang={lang} />
          </section>
          <section>
            <h2>{tr('Service allowances', 'حصص الخدمات')}</h2>
            <Services
              lang={lang}
              id={id}
              selected={(await searchParams).service}
            />
          </section>
        </div>
        {back}
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
