import { chromium, expect } from '@playwright/test';

const baseURL = new URL(process.argv[2]).origin;
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
});
try {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(response.url());
  });
  for (const [lang, width] of [
    ['en', 1440],
    ['ar', 390],
  ]) {
    await page.setViewportSize({ width, height: 880 });
    const home = await page.goto('/');
    expect(home.status()).toBe(200);
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang, {
      timeout: 12000,
    });
    await expect(page.locator('main .call')).toHaveAttribute(
      'href',
      'tel:+201107260038',
    );
    await page
      .locator('.brand img, .river img')
      .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({ path: 'test-results/deployment-' + lang + '.png' });
    for (const path of [
      '/services',
      '/consultations',
      '/contact',
      '/help',
      '/memberships',
      '/sign-in',
    ]) {
      const response = await page.goto(path);
      expect(response.status(), path).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('.page-copy')).toBeVisible();
      if (path === '/memberships')
        await expect(page.locator('main .notice .call')).toBeVisible();
      if (path === '/sign-in')
        await expect(page.locator('main h2').first()).toContainText(
          lang === 'en' ? 'Online sign-in is unavailable' : 'غير متاح',
        );
    }
    console.log(lang, width, 'public pages, fallback and language passed');
  }
  for (const path of [
    '/onboarding',
    '/portal',
    '/work',
    '/support/queue',
    '/admin',
  ]) {
    const res = await page.request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(new URL(res.headers().location, baseURL).href).toBe(
      baseURL + '/sign-in',
    );
    expect(res.headers()['cache-control']).toContain('no-store');
  }
  expect(errors).toEqual([]);
  console.log(
    'Protected routes redirect to sign-in. No page or server errors.',
  );
} finally {
  await browser.close();
}
