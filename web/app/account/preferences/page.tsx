import { Screen } from '@/components/records/screen';
import { language } from '@/lib/locale';
import { name } from '@/components/records/shared';
export async function generateMetadata() {
  return { title: name(await language(), 'preferences') };
}
export default function Preferences() {
  return <Screen area="preferences" />;
}
