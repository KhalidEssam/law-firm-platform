import { RecordsPage } from '../../../records';
import type { DetailProps } from '../../../services';
export default async function Page({ params }: DetailProps) {
  return <RecordsPage section="refunds" id={(await params).id} />;
}
