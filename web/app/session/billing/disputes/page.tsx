import { RecordsPage } from '../../records';
import type { ListProps } from '../../services';
export default async function Page({ searchParams }: ListProps) {
  return <RecordsPage section="disputes" page={(await searchParams).page} />;
}
