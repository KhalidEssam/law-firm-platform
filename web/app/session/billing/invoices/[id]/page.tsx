import { RecordsPage } from '../../../records';
import type { DetailProps } from '../../../services';
export default async function Page({ params }: DetailProps) {
  return <RecordsPage section="invoices" id={(await params).id} />;
}
