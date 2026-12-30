import { ServicePage, type ListProps } from '../services';
export default async function Page({ searchParams }: ListProps) {
  return (
    <ServicePage section="consultations" page={(await searchParams).page} />
  );
}
