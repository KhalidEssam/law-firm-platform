import { chromium, expect } from '@playwright/test';

const baseURL = new URL(process.argv[2]).origin;
const issuer = process.argv[3] ? new URL(process.argv[3]).origin : null;
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
});
try {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(new URL(response.url()).pathname);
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
      if (path === '/sign-in' && issuer) {
        await expect(page.locator('main a[href="/auth/login"]')).toBeVisible();
        const start = await page.request.get('/auth/login', {
          maxRedirects: 0,
        });
        expect([302, 307]).toContain(start.status());
        const url = new URL(start.headers().location, baseURL);
        expect(url.origin).toBe(issuer);
        expect(url.pathname).toBe('/authorize');
        const params = url.searchParams;
        expect(params.get('redirect_uri')).toBe(baseURL + '/auth/callback');
        expect(params.get('ui_locales')).toBe(lang);
        expect(params.get('response_type')).toBe('code');
        expect(params.get('code_challenge_method')).toBe('S256');
        expect(params.has('audience')).toBe(false);
        expect(params.has('state') && params.has('nonce')).toBe(true);
        const cookies = await page.context().cookies();
        expect(
          cookies.some(
            (c) =>
              c.name.startsWith('target_identity_login_') &&
              c.httpOnly &&
              c.secure &&
              c.sameSite === 'Lax',
          ),
        ).toBe(true);
      }
      if (path === '/sign-in' && !issuer)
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
