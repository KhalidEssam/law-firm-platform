import 'server-only';
import { cookies } from 'next/headers';
import type { Language } from './content';

export async function language(): Promise<Language> {
  return (await cookies()).get('locale')?.value === 'ar' ? 'ar' : 'en';
}

export async function changeLanguage() {
  'use server';
  const current = await language();
  (await cookies()).set('locale', current === 'en' ? 'ar' : 'en', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 31536000,
  });
}
