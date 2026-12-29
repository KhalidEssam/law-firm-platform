import { notFound, redirect } from 'next/navigation';
import { findService } from '@/lib/content';
export default async function Alias({
  params,
}: {
  params: Promise<{ service: string }>;
}) {
  const item = findService((await params).service);
  if (!item) notFound();
  redirect('/' + item.slug);
}
