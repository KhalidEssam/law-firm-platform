'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { config, session } from '../auth/session';
import { administration } from '../admin/context';
import { changeSchema } from './model';
import { storage } from './storage';

export async function saveArticle(key: string, input: unknown) {
  const current = await session();
  if (!current || !config || current.expired || current.formKey !== key)
    redirect('/session-expired');
  if ((await headers()).get('origin') !== config.app)
    redirect('/access-denied');
  const ctx = await administration();
  if (!ctx.ok || !ctx.can('blog')) redirect('/access-denied');
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return 'invalid';
  const change = parsed.data;
  if (change.action === 'delete' && !ctx.can('blog:delete'))
    redirect('/access-denied');
  let result;
  try {
    result = await storage().change(change, ctx.can('blog:publish'));
  } catch {
    return 'failed';
  }
  if (result !== 'saved' && result !== 'deleted') return result;
  revalidatePath('/admin/blog');
  revalidatePath('/blog/[[...path]]', 'page');
  revalidatePath('/ar/blog/[[...path]]', 'page');
  revalidatePath('/sitemap.xml');
  redirect('/admin/blog?done=' + result);
}
