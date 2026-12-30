import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
async function fit(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
async function checkAccessibility(page: Page) {
  // Locale navigation can stream the document metadata after the language changes.
  await expect(page).toHaveTitle(/\S/);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map((v) => [
      page.url(),
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ]),
  ).toEqual([]);
}
test('firm mark and tab icon load and the brand links home in both directions', async ({
  page,
}) => {
  await page.goto('/services');
  const brand = page.locator('.brand');
  const mark = brand.locator('img');
  await expect(mark).toHaveAttribute('src', '/brand/target-firm-mark.svg');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    'href',
    '/brand/target-firm-icon.svg',
  );
  const icon = await page.request.get('/brand/target-firm-icon.svg');
  expect(icon.ok()).toBe(true);
  expect(icon.headers()['content-type']).toContain('image/svg+xml');
  for (const lang of ['en', 'ar']) {
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(brand).toHaveAccessibleName('Target firm LLC');
    await mark.evaluate((image: HTMLImageElement) => image.decode());
    for (const width of [1440, 1080, 1021, 681, 501, 500, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await fit(page);
      await expect(brand).toBeInViewport({ ratio: 1 });
      await expect(brand.locator('bdi')).toBeVisible({ visible: width > 500 });
      expect(
        await mark.evaluate((image) => image.clientWidth),
      ).toBeGreaterThanOrEqual(44);
    }
    await brand.press('Enter');
    await expect(page).toHaveURL('/');
    await page.goto('/services');
  }
});
test('desktop keyboard, brand, phone, consultation and unavailable sign-in', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.brand img')).toHaveAttribute(
    'alt',
    'Target firm LLC',
  );
  await expect(page.locator('main .call')).toHaveAttribute(
    'href',
    'tel:+201107260038',
  );
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('.hero .action')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/consultations$/);
  await page.getByText('Sign in to continue').click();
  await expect(page).toHaveURL(/sign-in\?service=consultations$/);
  await expect(page.getByText('Online sign-in is unavailable')).toBeVisible();
  await expect(page.locator('main input')).toHaveCount(0);
  await page.getByText('Back to service').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Legal consultations',
  );
});
test('disabled auth, protected account pages and recovery guidance', async ({
  page,
}) => {
  for (const path of [
    '/onboarding',
    '/admin',
    '/admin/notifications/send',
    '/admin/templates',
    '/work',
    '/work/calendar',
    '/work/assignments',
    '/support/queue',
    '/support/statistics',
    '/support/workload',
    '/support/tickets/11111111-1111-4111-8111-111111111111',
    '/portal',
    '/portal/calls/new',
    '/portal/notifications',
    '/portal/documents',
    '/portal/transactions',
    '/portal/support/new',
    '/portal/membership',
    '/account/preferences',
    '/account/profile',
    '/account/mobile',
    '/account/security',
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.locator('main input')).toHaveCount(0);
  }
  for (const path of ['/auth/login', '/auth/callback'])
    expect((await page.request.get(path)).status()).toBe(503);
  await page.getByText('Trouble signing in?').click();
  await expect(page).toHaveURL(/\/recovery$/);
  for (const path of ['/pending', '/unlinked', '/suspended']) {
    await page.locator('main a[href="' + path + '"]').click();
    await expect(page).toHaveURL(path);
    await expect(page.locator('main .call')).toHaveAttribute(
      'href',
      'tel:+201107260038',
    );
    await page.goBack();
    await expect(page).toHaveURL('/recovery');
  }
});
test('all service routes and known aliases, missing public pages', async ({
  page,
}) => {
  for (const slug of [
    'consultations',
    'legal-opinions',
    'litigation',
    'calls',
  ]) {
    await page.goto('/services');
    await page.locator('main a[href="/' + slug + '"]').click();
    await expect(page.locator('main .action')).toHaveAttribute(
      'href',
      '/sign-in?service=' + slug,
    );
    await page.goto('/services/' + slug);
    await expect(page).toHaveURL(new RegExp('/' + slug + '$'));
  }
  for (const path of [
    '/unknown-service',
    '/services/unknown',
    '/memberships/not-an-id',
  ]) {
    await page.goto(path);
    await expect(page.getByText('Page unavailable')).toBeVisible();
  }
});
test('phone navigation and RTL persist on links and reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const toggle = page.locator('.toggle');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('nav a').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(page.locator('nav')).toBeHidden();
  await page.locator('.locale').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('main .call bdi')).toHaveAttribute('dir', 'ltr');
  await toggle.click();
  await page.getByRole('navigation').getByText('اتصل بنا').click();
  await expect(page).toHaveURL(/\/contact$/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('main .call')).toHaveText('+20 11 07260038');
  await page.locator('.locale').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});
test('live-shaped catalog, details and selected service allowance', async ({
  page,
}) => {
  await page.goto('/memberships');
  await expect(page.getByText('Hidden tier')).toHaveCount(0);
  await page.getByText('Plan details').click();
  await expect(page.getByText(/EGP\s21\.75/)).toBeVisible();
  await expect(page.getByText('Not listed')).toHaveCount(4);
  await page.getByText('Check allowance').click();
  await expect(page.locator('#allowance')).toContainText('11');
  await page.locator('.locale').click();
  await expect(page.locator('h1')).toHaveText('خطة اختبار');
  await expect(page.locator('#allowance')).toContainText('١١');
  await page.goto('/memberships/9');
  await expect(page.getByText('هذه الخطة لم تعد متاحة.')).toBeVisible();
});
test('empty, denied, throttled, offline and retry', async ({
  page,
  request,
}) => {
  const set = (state: string) =>
    request.post('http://127.0.0.1:3121/state/' + state);
  try {
    for (const state of ['empty', '401', '429', '503']) {
      await set(state);
      await page.goto('/memberships');
      await expect(page.locator('main')).toContainText(
        state === 'empty'
          ? 'No membership plans'
          : state === '429'
            ? 'Too many requests'
            : 'Membership information is unavailable',
      );
      await expect(page.locator('main')).not.toContainText('do not expose');
      await expect(page.locator('.price')).toHaveCount(0);
      await expect(page.locator('main .call')).toHaveAttribute(
        'href',
        'tel:+201107260038',
      );
    }
    await set('full');
    await page.getByRole('link', { name: 'Try again' }).click();
    await expect(page.getByText('Fixture tier')).toBeVisible();
  } finally {
    await set('full');
  }
});
test('public help questions and contact links work with a keyboard and reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const lang of ['en', 'ar']) {
    await page.goto('/help');
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('.opening h1')).toHaveCSS(
      'animation-name',
      'none',
    );
    const questions = page.locator('details');
    await expect(questions).toHaveCount(4);
    for (const [i, href] of [
      '/services',
      '/portal',
      '/memberships',
      '/recovery',
    ].entries()) {
      if (i) await questions.nth(i).locator('summary').press('Enter');
      await expect(page.locator('details[open]')).toHaveCount(1);
      const link = questions.nth(i).getByRole('link');
      await expect(link).toHaveAttribute('href', href);
      await expect(link).toBeVisible();
    }
    await expect(page.locator('.river')).toHaveCSS('transform', 'none');
    await page.goto('/contact');
    await expect(page.locator('main .call')).toHaveAttribute(
      'href',
      'tel:+201107260038',
    );
    await page.locator('main a[href="/calls"]').click();
    await page.locator('main .action').click();
    await expect(page).toHaveURL('/sign-in?service=calls');
    await expect(page.locator('.opening p')).toHaveText(
      lang === 'en' ? 'Scheduled calls' : 'المكالمات المجدولة',
    );
  }
});
test('bilingual page widths and automated accessibility checks', async ({
  page,
}) => {
  test.setTimeout(150000);
  for (const lang of ['en', 'ar']) {
    await page.goto('/');
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const width of [1440, 1024, 820, 680, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await fit(page);
      if (width === 1440 || width === 390) await checkAccessibility(page);
    }
    for (const path of [
      '/about',
      '/services',
      '/consultations',
      '/calls',
      '/legal-opinions',
      '/litigation',
      '/contact',
      '/help',
      '/sign-in',
      '/recovery',
      '/pending',
      '/suspended',
      '/unlinked',
      '/access-denied',
      '/session-expired',
      '/unknown-service',
      '/memberships',
      '/memberships/7',
      '/memberships/9',
    ]) {
      await page.goto(path);
      await expect(page.locator('.page-copy')).toBeVisible();
      if (path === '/unknown-service') {
        await expect(page).toHaveTitle(
          lang === 'ar' ? /الصفحة غير متاحة/ : /Page unavailable/,
        );
      }
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      for (const width of [1440, 1024, 820, 680, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await fit(page);
        if (width === 1440 || width === 390) await checkAccessibility(page);
      }
    }
  }
});
