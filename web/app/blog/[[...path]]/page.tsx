import { Blog, blogMetadata } from '@/components/blog';
type Args = PageProps<'/blog/[[...path]]'>;
export async function generateMetadata(args: Args) {
  return blogMetadata('en', args);
}
export default function Page(args: Args) {
  return <Blog lang="en" args={args} />;
}
