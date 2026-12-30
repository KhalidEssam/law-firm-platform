import { Intake } from '@/app/session/intake';
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Intake action="revise" id={(await params).id} />;
}
