import { z } from 'zod';
import type { Language } from '../content';

export const languages = ['en', 'ar'] as const;
export const slugSchema = z
  .string()
  .max(90)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const copySchema = z.strictObject({
  title: z.string().trim().min(1).max(140),
  summary: z.string().trim().min(1).max(320),
  body: z.string().trim().min(1).max(24000),
  seoTitle: z.string().trim().max(75),
  description: z.string().trim().max(180),
});
const reference = z.strictObject({ id: z.uuid(), version: z.int().positive() });
export const changeSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('delete'), ...reference.shape }),
  z
    .strictObject({
      action: z.literal('save'),
      target: reference.nullable(),
      slug: slugSchema,
      published: z.boolean(),
      en: copySchema.nullable(),
      ar: copySchema.nullable(),
    })
    .refine((p) => p.en || p.ar),
]);
export type Change = z.infer<typeof changeSchema>;
export type Copy = z.infer<typeof copySchema>;
export type Post = {
  id: string;
  slug: string;
  version: number;
  published: boolean;
  publishedAt: string | null;
  updatedAt: string;
  en: Copy | null;
  ar: Copy | null;
};
export type Card = Omit<Post, 'en' | 'ar'> &
  Record<Language, Pick<Copy, 'title' | 'summary'> | null>;
export type Entry = Pick<Post, 'slug' | 'updatedAt'> &
  Record<Language, boolean>;
export type Result = 'saved' | 'deleted' | 'duplicate' | 'conflict' | 'denied';
export const pageSize = 10;
export function pageNumber(raw?: string | string[]) {
  if (raw === undefined) return 1;
  return typeof raw === 'string' && /^[1-9]\d{0,5}$/.test(raw)
    ? Number(raw)
    : 0;
}
export function blogPath(lang: Language, slug?: string) {
  return (lang === 'ar' ? '/ar/blog' : '/blog') + (slug ? '/' + slug : '');
}
export function pagePath(lang: Language, page: number) {
  return blogPath(lang) + (page > 1 ? '?page=' + page : '');
}
export function searchCopy(copy: Copy) {
  return {
    title: copy.seoTitle || copy.title,
    description: copy.description || copy.summary,
  };
}
export function structuredJson(data: unknown) {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}
