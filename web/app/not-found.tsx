import { Compass } from 'lucide-react';
import { Action } from '@/components/common';
import { Intro, Reading, TextLink } from '@/components/public';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export async function generateMetadata() {
  return {
    title: translate(await language())('Page unavailable', 'الصفحة غير متاحة'),
  };
}
export default async function Missing() {
  const tr = translate(await language());
  return (
    <>
      <Intro
        icon={Compass}
        title={tr('Page unavailable', 'الصفحة غير متاحة')}
        text={tr('We couldn’t find this page.', 'تعذّر العثور على هذه الصفحة.')}
      />
      <Reading>
        <Action href="/">{tr('Return home', 'العودة للرئيسية')}</Action>
        <TextLink href="/help">
          {tr('Common questions', 'أسئلة شائعة')}
        </TextLink>
      </Reading>
    </>
  );
}
