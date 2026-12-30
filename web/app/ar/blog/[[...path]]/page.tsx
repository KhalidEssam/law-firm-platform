import { Blog, blogMetadata } from '@/components/blog';
type Args = PageProps<'/ar/blog/[[...path]]'>;
export async function generateMetadata(args: Args) {
  return blogMetadata('ar', args);
}
export default function Page(args: Args) {
  return <Blog lang="ar" args={args} />;
}
