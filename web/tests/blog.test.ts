import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { repository } from '../lib/blog/repository';
import { adminGrants } from '../lib/admin/access';
import {
  changeSchema,
  structuredJson,
  pageSize,
  pageNumber,
} from '../lib/blog/model';
import { fixtureArticle } from './blog-fixture';
import { metadata, articleData } from '../lib/blog/seo';

const store = () => {
  const db = new DatabaseSync(':memory:');
  return repository((s, ...args) => db.prepare(s).all(...args));
};
const example = changeSchema.parse(fixtureArticle);
if (example.action !== 'save') throw Error();
const draft = { ...example, published: false };
test('the blog is role gated even when unrelated publishing grants exist', () => {
  for (const role of [
    'manager',
    'platform',
    'user',
    'system',
    'support',
    'finance admin',
    'platform admin',
  ]) {
    assert.equal(
      adminGrants([role], ['template:activate', 'blog:publish']).includes(
        'blog',
      ),
      false,
    );
  }
  assert.deepEqual(
    adminGrants(['admin'], []).filter((x) => x.startsWith('blog')),
    ['blog'],
  );
  assert.ok(adminGrants(['system_admin'], []).includes('blog:delete'));
});
test('saved drafts stay out of public reads. Version, slug, publication and delete gates are enforced at write time', () => {
  const db = store();
  assert.equal(db.change(draft, false), 'saved');
  assert.equal(db.change(draft, false), 'duplicate');
  assert.equal(db.list(null, 1).length, 1);
  assert.equal(db.get(draft.slug, true), null);
  assert.equal(db.entries().length, 0);
  assert.equal(db.list('ar', 1).length, 0);
  const { id, version } = db.get(draft.slug, false)!;
  const publish = { ...draft, target: { id, version }, published: true };
  assert.equal(db.change(publish, false), 'denied');
  assert.equal(db.change({ ...publish, slug: 'other' }, true), 'conflict');
  assert.equal(db.change(publish, true), 'saved');
  assert.equal(db.change(publish, true), 'conflict');
  const post = db.get(draft.slug, true)!;
  assert.equal(post.en?.body, draft.en?.body);
  assert.equal(
    db.change({ ...draft, target: { id, version: post.version } }, false),
    'conflict',
  );
  assert.equal(
    db.change({ action: 'delete', id, version: post.version }, false),
    'denied',
  );
  assert.equal(
    db.change(
      { ...publish, ar: null, target: { id, version: post.version } },
      true,
    ),
    'saved',
  );
  assert.equal(db.list('ar', 1).length, 0);
  assert.equal(db.list('en', 1).length, 1);
  assert.equal(db.entries()[0].ar, false);
  assert.equal(db.get(draft.slug, true)?.publishedAt, post.publishedAt);
  assert.equal(
    db.change({ ...draft, target: { id, version: 3 } }, true),
    'saved',
  );
  assert.equal(db.entries().length, 0);
  assert.equal(
    db.change({ action: 'delete', id, version: 3 }, true),
    'conflict',
  );
  assert.equal(
    db.change({ action: 'delete', id, version: 4 }, true),
    'deleted',
  );
  assert.equal(db.get(draft.slug, false), null);
});
test('only valid content is saved and script text cannot escape the JSON-LD container', () => {
  for (const slug of [
    '../x',
    'about?foo',
    'a--b',
    'abc/slug',
    '',
    'a'.repeat(91),
  ])
    assert.equal(changeSchema.safeParse({ ...draft, slug }).success, false);
  for (const overrides of [
    { ar: null, en: null },
    { id: 'fake' },
    { version: 7 },
    { ar: { ...draft.ar, body: '  ' } },
  ])
    assert.equal(
      changeSchema.safeParse({ ...draft, ...overrides }).success,
      false,
    );
  const db = store();
  const title = '</script><script>alert(1)</script>';
  db.change(
    {
      ...draft,
      ar: null,
      published: true,
      en: { ...draft.en!, title, seoTitle: 'Custom', description: 'Snippet' },
    },
    true,
  );
  const post = db.get(draft.slug, true)!;
  const json = structuredJson(articleData('en', post));
  assert.ok(!json.includes('<'));
  assert.equal(JSON.parse(json)['@graph'][0].headline, title);
  const meta = metadata('en', 1, post, ['en']);
  assert.equal(meta.title, 'Custom');
  assert.equal(meta.description, 'Snippet');
  assert.equal(meta.alternates?.languages?.ar, undefined);
});
test('directory pagination stays deterministic and does not load article bodies', () => {
  const db = store();
  for (let i = 0; i < 13; i++)
    db.change({ ...draft, slug: 'entry-' + i, published: true }, true);
  const items = [...db.list('en', 1).slice(0, pageSize), ...db.list('en', 2)];
  assert.equal(new Set(items.map((p) => p.id)).size, 13);
  assert.ok(!('body' in items[0].en!));
  assert.equal(pageNumber('0'), 0);
  assert.equal(pageNumber(['1', '2']), 0);
});
