import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { blogPath } from './blog/model';
import type { Language } from './content';

export async function language(): Promise<Language> {
  return (await cookies()).get('locale')?.value === 'ar' ? 'ar' : 'en';
}

export async function changeLanguage(data: FormData) {
  'use server';
  const current = await language();
  const next = current === 'en' ? 'ar' : 'en';
  (await cookies()).set('locale', next, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 31536000,
  });
  const path = String(data.get('path'));
  const blog = /^\/(?:ar\/)?blog(?:\/([a-z0-9-]{1,90}))?$/.exec(path);
  if (blog) {
    const post = blog[1]
      ? await (await import('./blog/storage')).publicPost(blog[1])
      : null;
    redirect(blogPath(next, post?.[next] ? post.slug : undefined));
  }
}
