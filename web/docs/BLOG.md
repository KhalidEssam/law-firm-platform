# Legal blog

## Publishing a post

Open **Administration → Publishing → Legal blog** at `/admin/blog`. Choose **New article** and enter a short URL slug such as `contract-review`. The slug is fixed after saving so that inbound links remain valid. Switching between English and Arabic in the editor keeps both sets of fields. Leave a language completely empty if no translation is ready.

Each version needs a title, summary and article text. Separate paragraphs with a blank line. Put a heading on a line of its own after `## ` and begin each bullet with `- `. Separate the heading, list and surrounding text with blank lines. HTML is displayed as text. Use **Preview** to check the article and the search snippet. Save before leaving the editor.

- An admin can list posts, create drafts and edit drafts.
- A system admin can also publish, update public articles, unpublish and delete. Deletion removes all translations. Use **Unpublish to draft** to retain a copy.
- The publication state applies to all supplied translations. Updating a published article makes those changes public immediately. The original publication date is retained. A conflicting edit requires reloading before resubmission.
- The server checks the authenticated API session, origin, form key and existing admin role on every write. An identity-only login cannot access the editor.

## Search and sharing

Public directories live at `/blog` and `/ar/blog`. Each published translation gets its own server-rendered URL. A shared article URL selects its own language regardless of a visitor’s saved preference. Missing translations, drafts and removed posts return the missing-page experience. Empty directories request no indexing.

Each translation can override the SEO title and description. The default values come from the title and summary. Check that they describe the actual page. The firm is credited as the publisher and author. Before publishing, verify the text, legal references, dates, translation and absence of client information.

The production canonical origin is `https://target-firm.rwaq.app`. If the domain changes, update `lib/blog/seo.ts` and the snippet preview. Article pages include BlogPosting and BreadcrumbList JSON-LD, canonical links, language alternates and social preview metadata. The dynamic sitemap lists published translations with modification dates. Search engines decide when to crawl, index and update results.

After deployment and publication, inspect the public HTML, validate a published URL in [Google’s Rich Results Test](https://search.google.com/test/rich-results) and submit [the sitemap](https://target-firm.rwaq.app/sitemap.xml) in the verified site’s search tools. The sitemap does not remove old results immediately.

## Storage and verification

The Next.js web app owns this feature. It uses no NestJS blog endpoints or Prisma migrations. The Worker exports `BlogLibrary` with the `BLOG` Durable Object binding and the `blog-v1` SQLite class migration. Keep the class, binding, migration history and instance name stable across deploys. A new Cloudflare library is empty. A separate staging Worker needs its own binding and isolated storage before including these routes.

Local Node previews on Node 22.23 use the ignored `web/target-blog.sqlite` file. New libraries start empty. Browser tests load synthetic text into a separate database per Next.js test server under `.next/`. Keep fixture sessions and databases local.

Run from `web/` with Node 22.23 or a compatible newer release.

```sh
npm run typecheck
npm run lint
npm test
npm run build:worker
npm run test:e2e -- tests/blog.spec.ts
npx wrangler deploy --dry-run
```

A Worker build or dry run does not deploy the feature. Do not enable public editing or bypass the existing admin authentication to populate a new library.
