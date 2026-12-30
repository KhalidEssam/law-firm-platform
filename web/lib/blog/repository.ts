import {
  pageSize,
  type Post,
  type Card,
  type Change,
  type Entry,
  type Result,
} from './model';
import type { Language } from '../content';

export type Query = (
  statement: string,
  ...args: (string | number | null)[]
) => Record<string, unknown>[];
const fields = 'id, slug, version, published, publishedAt, updatedAt';
const essentials = (lang: Language) =>
  `CASE WHEN ${lang} IS NOT NULL THEN json_object('title',json_extract(${lang},'$.title'),'summary',json_extract(${lang},'$.summary')) END AS ${lang}`;
function decode(row: Record<string, unknown>): Post {
  return {
    ...row,
    published: row.published === 1,
    en: row.en ? JSON.parse(String(row.en)) : null,
    ar: row.ar ? JSON.parse(String(row.ar)) : null,
  } as Post;
}
export function repository(query: Query) {
  query(`CREATE TABLE IF NOT EXISTS posts(
 id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
 published INTEGER NOT NULL, publishedAt TEXT, updatedAt TEXT NOT NULL,
 en TEXT, ar TEXT, CHECK(en IS NOT NULL OR ar IS NOT NULL))`);
  query(
    'CREATE INDEX IF NOT EXISTS public_posts ON posts(published, publishedAt DESC, slug)',
  );
  return {
    list(lang: Language | null, page: number): Card[] {
      const clause =
        lang === null
          ? 'ORDER BY updatedAt DESC, slug'
          : `WHERE published=1 AND ${lang === 'en' ? 'en' : 'ar'} IS NOT NULL ORDER BY publishedAt DESC, slug`;
      return query(
        `SELECT ${fields},${essentials('en')},${essentials('ar')} FROM posts ${clause} LIMIT ? OFFSET ?`,
        pageSize + 1,
        (page - 1) * pageSize,
      ).map(decode);
    },
    get(slug: string, publicOnly: boolean): Post | null {
      const [row] = query(
        'SELECT * FROM posts WHERE slug=?' +
          (publicOnly ? ' AND published=1' : ''),
        slug,
      );
      return row ? decode(row) : null;
    },
    entries(): Entry[] {
      return query(
        'SELECT slug, updatedAt, en IS NOT NULL AS en, ar IS NOT NULL AS ar FROM posts WHERE published=1 ORDER BY slug',
      ).map((row) => ({
        slug: String(row.slug),
        updatedAt: String(row.updatedAt),
        en: !!row.en,
        ar: !!row.ar,
      }));
    },
    change(command: Change, publisher: boolean): Result {
      if (command.action === 'delete') {
        if (!publisher) return 'denied';
        return query(
          'DELETE FROM posts WHERE id=? AND version=? RETURNING id',
          command.id,
          command.version,
        ).length
          ? 'deleted'
          : 'conflict';
      }
      const { target, published, slug, en, ar } = command;
      if (published && !publisher) return 'denied';
      const now = new Date().toISOString();
      const values = [
        Number(published),
        published ? now : null,
        now,
        en ? JSON.stringify(en) : null,
        ar ? JSON.stringify(ar) : null,
      ];
      if (!target) {
        return query(
          `INSERT INTO posts (${fields}, en, ar) VALUES(?,?,1,?,?,?,?,?) ON CONFLICT(slug) DO NOTHING RETURNING id`,
          crypto.randomUUID(),
          slug,
          ...values,
        ).length
          ? 'saved'
          : 'duplicate';
      }
      // The version, slug and publication check belong in the same atomic update.
      const result = query(
        `UPDATE posts SET version=version+1, published=?, publishedAt=COALESCE(publishedAt,?),updatedAt=?,en=?,ar=?
    WHERE id=? AND version=? AND slug=? AND (published=0 OR ?=1) RETURNING id`,
        ...values,
        target.id,
        target.version,
        slug,
        Number(publisher),
      );
      return result.length ? 'saved' : 'conflict';
    },
  };
}
export type Repository = ReturnType<typeof repository>;
export type BlogStore = {
  [K in keyof Repository]: (
    ...args: Parameters<Repository[K]>
  ) => Promise<ReturnType<Repository[K]>> | ReturnType<Repository[K]>;
};
