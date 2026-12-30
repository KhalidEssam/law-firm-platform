import { notFound } from 'next/navigation';
import { Action } from '@/components/common';
import { Intro, Reading, ContactBand, TextLink } from '@/components/public';
import { language } from '@/lib/locale';
import { findService, translate } from '@/lib/content';
type Props = { params: Promise<{ service: string }> };
export async function generateMetadata({ params }: Props) {
  const lang = await language();
  return {
    title:
      findService((await params).service)?.[lang].title ??
      translate(lang)('Page unavailable', 'الصفحة غير متاحة'),
  };
}
export default async function Intake({ params }: Props) {
  const item = findService((await params).service);
  if (!item) notFound();
  const lang = await language(),
    tr = translate(lang),
    copy = item[lang];
  return (
    <>
      <Intro icon={item.icon} title={copy.title} text={copy.summary} />
      <Reading>
        <h2>{copy.prompt}</h2>
        <p>{copy.prepare}</p>
        {process.env.TARGET_RELEASE_PROFILE === 'accounts' ? (
          <Action href="/contact">
            {tr('Contact the firm', 'تواصل مع المكتب')}
          </Action>
        ) : (
          <>
            <p>
              {tr(
                'Sign in to prepare your request. You can review the details before you send it.',
                'سجّل الدخول لإعداد طلبك. يمكنك مراجعة التفاصيل قبل إرساله.',
              )}
            </p>
            <Action href={'/sign-in?service=' + item.slug}>
              {tr('Sign in to continue', 'سجّل الدخول للمتابعة')}
            </Action>
          </>
        )}
        <TextLink href="/services">
          {tr('All legal services', 'جميع الخدمات القانونية')}
        </TextLink>
      </Reading>
      <ContactBand lang={lang} />
    </>
  );
}
