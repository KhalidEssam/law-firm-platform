import 'server-only';
import { cache } from 'react';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { repository, type BlogStore } from './repository';
import { changeSchema, slugSchema } from './model';

type Library = { getByName: (name: string) => BlogStore };
let local: BlogStore | undefined;
export function storage(): BlogStore {
  if (local) return local;
  if (navigator.userAgent === 'Cloudflare-Workers') {
    const env = getCloudflareContext().env as CloudflareEnv & { BLOG: Library };
    return env.BLOG.getByName('legal-blog');
  }
  // Only Node development and the isolated test servers use local SQLite.
  const sqlite = process.getBuiltinModule(
    'node:sqlite',
  ) as typeof import('node:sqlite');
  const fixture = process.env.BLOG_TEST_FIXTURE;
  const db = new sqlite.DatabaseSync(
    fixture ? `.next/blog-test-${process.pid}.sqlite` : 'target-blog.sqlite',
  );
  db.exec('PRAGMA busy_timeout=3000');
  const fresh = !db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='posts'")
    .get();
  const posts = repository((sql, ...values) => db.prepare(sql).all(...values));
  if (fresh && fixture)
    posts.change(changeSchema.parse(JSON.parse(fixture)), true);
  local = posts;
  return local;
}
export const publicPost = cache(async (slug: string) =>
  slugSchema.safeParse(slug).success ? storage().get(slug, true) : null,
);
