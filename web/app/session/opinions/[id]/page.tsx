import { ServicePage, type DetailProps } from '../../services';
export default async function Page({ params }: DetailProps) {
  return <ServicePage section="opinions" id={(await params).id} />;
}
