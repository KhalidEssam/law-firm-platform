import { Intake } from '@/app/session/intake';
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Intake action="submit" id={(await params).id} />;
}
