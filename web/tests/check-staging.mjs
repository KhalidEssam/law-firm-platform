import { chromium, expect } from '@playwright/test';

const baseURL = 'https://target-firm-staging.rwaq.app';
const api = 'https://api-staging.rwaq.app';
const read = async (path) => {
  const response = await fetch(api + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  expect(response.status).toBe(200);
  return response.json();
};
const { tiers } = await read('/memberships/tiers');
const areas = await read('/specializations/active');
expect(tiers.length).toBe(2);
expect(areas.data.length).toBe(2);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
});
try {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.name));
  page.on('request', (req) => {
    if (
      [
        api,
        'https://rwaq.eu.auth0.com',
        'https://target-firm.rwaq.app',
      ].includes(new URL(req.url()).origin)
    )
      failures.push('unexpected cross-origin request');
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && res.status() !== 404) {
      const failure = res.status() + ' ' + new URL(res.url()).pathname;
      failures.push(failure);
      console.error(failure);
    }
  });
  const checkWidth = async (width) => {
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  };
  for (const [lang, width] of [
    ['en', 1440],
    ['ar', 390],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    const res = await page.goto('/memberships');
    expect(res.status()).toBe(200);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
    expect(res.headers()['cache-control']).toContain('no-store');
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      lang === 'ar' ? 'rtl' : 'ltr',
      { timeout: 15000 },
    );
    await expect(page.locator('.preview-label')).toBeVisible();
    for (const tier of tiers) {
      const link = page.locator('a[href="/memberships/' + tier.id + '"]');
      await expect(link).toContainText(lang === 'ar' ? tier.nameAr : tier.name);
      await expect(link).toContainText('EGP');
    }
    await expect(page.locator('.plan-link').first()).toContainText(
      lang === 'ar' ? '٤٩٩٫٧٥' : '499.75',
    );
    await checkWidth(width);
    await page.locator('a[href="/memberships/7001"]').click();
    await expect(page.locator('main')).toContainText(
      lang === 'en' ? 'Check allowance' : 'عرض الحصة',
      { timeout: 12000 },
    );
    await page
      .locator('a[href*="service=consultation"]')
      .click({ timeout: 15000 });
    await expect(page.locator('#allowance')).toContainText(
      lang === 'ar' ? '٢٤' : '24',
      { timeout: 15000 },
    );
    await checkWidth(width);
    await page.goto('/services');
    for (const area of areas.data)
      await expect(page.locator('.practice-areas')).toContainText(
        lang === 'ar' ? area.nameAr : area.name,
      );
    await checkWidth(width);
    await page.goto('/sign-in');
    await expect(page.locator('main')).toContainText(
      lang === 'ar' ? 'غير متاح' : 'Online sign-in is unavailable',
    );
    console.log(
      lang,
      width,
      'catalog, quota, specializations, disabled login passed',
    );
  }
  for (const path of [
    '/auth/login',
    '/auth/callback',
    '/portal',
    '/admin',
    '/account',
    '/work',
    '/support/queue',
  ]) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['set-cookie']).toBeUndefined();
  }
  expect(failures).toEqual([]);
  console.log('Staging isolation and browser checks passed');
} finally {
  await browser.close();
}
