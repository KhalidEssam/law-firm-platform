import { ServicePage, type ListProps } from '../services';
export default async function Page({ searchParams }: ListProps) {
  return <ServicePage section="calls" page={(await searchParams).page} />;
}
