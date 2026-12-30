import { ServicePage, type DetailProps } from '../../services';
export default async function Page({ params }: DetailProps) {
  return <ServicePage section="consultations" id={(await params).id} />;
}
