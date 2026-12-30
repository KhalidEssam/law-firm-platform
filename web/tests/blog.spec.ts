import { expect, test } from '@playwright/test';
import { app, login } from './login';

const slug = 'test-entry';
test('crawlable English and Arabic pages, article markup and switching languages', async ({
  page,
  request,
}) => {
  const map = await (await request.get('/sitemap.xml')).text();
  expect(map).toContain('/ar/blog/' + slug);
  expect(map).toContain('hreflang="ar"');
  expect(map).not.toContain('/admin');
  expect(await (await request.get('/robots.txt')).text()).toContain(
    'https://target-firm.rwaq.app/sitemap.xml',
  );
  for (const lang of ['en', 'ar']) {
    const path = lang === 'en' ? '/blog' : '/ar/blog';
    const html = await (
      await request.get(path + '/' + slug, {
        headers: {
          'User-Agent': 'Googlebot',
          cookie: 'locale=' + (lang === 'ar' ? 'en' : 'ar'),
        },
      })
    ).text();
    expect(html).toContain('lang="' + lang + '"');
    expect(html).toContain(
      'rel="canonical" href="https://target-firm.rwaq.app' +
        path +
        '/' +
        slug +
        '"',
    );
    expect(html).toContain('BlogPosting');
    expect(html).toContain(lang === 'en' ? 'Test heading' : 'عنوان تجريبي');
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page
      .locator('.journal-row[href="' + path + '/' + slug + '"]')
      .click();
    await expect(page.locator('.story-body h2')).toHaveCount(3);
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(
      2,
    );
    expect(
      JSON.parse(
        await page.locator('[type="application/ld+json"]').innerText(),
      )['@graph'][0].inLanguage,
    ).toBe(lang);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 870 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await page.locator('.locale').click();
  await expect(page).toHaveURL('/blog/' + slug);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
test.describe('article editor', () => {
  test.use({ baseURL: app });
  test('system admin creates a draft, publishes, updates, unpublishes and deletes it', async ({
    page,
    request,
  }) => {
    test.setTimeout(55000);
    await login(page, 'ops');
    await expect(page.locator('.account-grid')).toBeVisible();
    await page.goto('/admin');
    await page.locator('.admin-tools a[href="/admin/blog"]').click();
    await page.getByRole('link', { name: 'New article' }).click();
    const title = 'A checklist for meetings';
    const path = '/blog/meeting-notes';
    const edit = () =>
      page
        .locator('.desk-entry')
        .filter({ hasText: title })
        .getByText('Edit', { exact: true })
        .click();
    const button = async (name: string) =>
      page.getByRole('button', { name, exact: true }).click();
    const inMap = async () =>
      (await (await request.get('/sitemap.xml')).text()).includes(path);
    await page.locator('[name=slug]').fill('meeting-notes');
    await page.locator('[name=title]').fill(title);
    await page.locator('[name=summary]').fill('Make notes before you meet.');
    await page
      .locator('[name=body]')
      .fill('Your first paragraph.\n\n## Questions\n\n- First\n- Second');
    await page.locator('[name=seoTitle]').fill('Preparing meeting notes');
    await page.locator('[name=description]').fill('Search snippet test.');
    await button('Preview');
    await expect(page.locator('.desk-preview li')).toHaveCount(2);
    await button('Save draft');
    await expect(
      page.locator('.desk-entry').filter({ hasText: title }),
    ).toContainText('Draft');
    expect(await inMap()).toBe(false);
    expect(
      (
        await request.get(path, { headers: { 'User-Agent': 'Googlebot' } })
      ).status(),
    ).toBe(404);
    await edit();
    await button('Publish');
    await expect(
      page.locator('.desk-entry').filter({ hasText: title }),
    ).toContainText('Published');
    expect(await inMap()).toBe(true);
    const html = await (await request.get(path)).text();
    expect(html).toContain('Preparing meeting notes | Target firm LLC');
    expect(html).toContain('Search snippet test.');
    expect(html).not.toMatch(/<link[^>]+hreflang="ar"/i);
    await edit();
    await page.locator('[name=body]').fill('The new paragraph.');
    await button('Update article');
    await expect(page.locator('.desk [role=status]')).toHaveText(
      'Article saved.',
    );
    expect(await (await request.get(path)).text()).toContain(
      'The new paragraph.',
    );
    page.on('dialog', (d) => d.accept());
    await edit();
    await button('Unpublish to draft');
    await expect(
      page.locator('.desk-entry').filter({ hasText: title }),
    ).toContainText('Draft');
    expect(await inMap()).toBe(false);
    await edit();
    await button('Delete article');
    await expect(page.locator('.desk [role=status]')).toContainText('deleted');
    await expect(page.getByText(title)).toHaveCount(0);
    expect(await inMap()).toBe(false);
    expect(
      (
        await request.get(path, { headers: { 'User-Agent': 'Googlebot' } })
      ).status(),
    ).toBe(404);
  });
  test('draft editor in Arabic has no publishing controls', async ({
    page,
  }) => {
    await login(page, 'ops-editor');
    await expect(page.locator('.account-grid')).toBeVisible();
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto('/admin/blog?new=1');
    await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.locator('.desk-btn[lang=ar]').click();
    await expect(page.locator('[name=body]')).toHaveAttribute('dir', 'rtl');
    await expect(
      page.getByRole('button', { name: 'حفظ المسودة' }),
    ).toBeVisible();
    await expect(
      page.locator('.desk-btn.primary,.desk-btn.danger'),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  });
  test('ordinary account cannot enter publishing', async ({ page }) => {
    await login(page);
    await expect(page.locator('.account-grid')).toBeVisible();
    await page.goto('/admin/blog');
    await expect(page).toHaveURL('/access-denied');
  });
});
