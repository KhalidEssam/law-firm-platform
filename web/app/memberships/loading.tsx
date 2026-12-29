import { BookMarked } from 'lucide-react';
import { Intro } from '@/components/public';
import { language } from '@/lib/locale';
import { translate } from '@/lib/content';
export default async function Loading() {
  const tr = translate(await language());
  return (
    <div role="status">
      <Intro
        icon={BookMarked}
        title={tr('Memberships', 'العضويات')}
        text={tr(
          'Loading membership information…',
          'جارٍ تحميل معلومات العضوية…',
        )}
      />
    </div>
  );
}
