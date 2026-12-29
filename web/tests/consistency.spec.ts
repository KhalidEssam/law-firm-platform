import { test, expect } from '@playwright/test';
import { app, login } from './login';
test.use({ baseURL: app, reducedMotion: 'reduce' });
const screens = {
  public: [
    '/',
    '/about',
    '/services',
    '/calls',
    '/memberships',
    '/help',
    '/contact',
    '/recovery',
    '/sign-in',
  ],
  layout: [
    '/onboarding',
    '/account/profile',
    '/account/mobile',
    '/account/security',
  ],
  'portal-records': [
    '/portal',
    '/portal/notifications',
    '/portal/support',
    '/account/preferences',
    '/portal/billing',
    '/portal/documents',
  ],
  work: ['/work', '/work/assignments', '/work/calendar'],
  desk: ['/support/queue', '/support/workload', '/support/statistics'],
  ops: [
    '/admin',
    '/admin/templates',
    '/admin/notifications/send',
    '/admin/analytics',
  ],
};
for (const [scenario, paths] of Object.entries(screens))
  test(
    'shared controls and reduced motion in ' + scenario,
    async ({ page }) => {
      test.setTimeout(90000);
      if (scenario !== 'public') {
        await login(page, scenario);
        await expect(page.locator('.account-grid')).toBeVisible();
      }
      for (const lang of ['en', 'ar']) {
        await page
          .context()
          .addCookies([{ url: app, name: 'locale', value: lang }]);
        for (const path of paths) {
          await page.goto(path);
          await expect(page).toHaveURL(app + path);
          await expect(page.locator('html')).toHaveAttribute('lang', lang);
          if (path === '/memberships')
            await expect(page.locator('.page-copy')).toBeVisible();
          await expect(page.locator('main h1')).toHaveCount(1);
          await expect(page.locator('.river')).toBeVisible();
          for (const width of [1366, 1024, 390, 320]) {
            await page.setViewportSize({ width, height: 830 });
            const issues = await page.evaluate(async () => {
              await document.fonts.ready;
              const problems: string[] = [];
              for (const el of document.querySelectorAll<HTMLElement>(
                'header a,header button,footer a,main button,main summary,main [role=navigation] a,.client-trail a,main .text-link,main .action',
              )) {
                const r = el.getBoundingClientRect();
                if (!r.width || !r.height || el.closest('[inert]')) continue;
                const name = el.className || el.innerText.slice(0, 22);
                if (r.height < 43.9 || r.width < 43.9)
                  problems.push(
                    'small ' +
                      name +
                      ' ' +
                      Math.round(r.width) +
                      'x' +
                      Math.round(r.height),
                  );
                if (
                  r.x < -1 ||
                  r.right > innerWidth + 1 ||
                  el.scrollWidth > el.clientWidth + 1
                )
                  problems.push('clipped ' + name);
              }
              if (document.documentElement.scrollWidth > innerWidth)
                problems.push('page overflow');
              if (
                document.getAnimations().some((a) => a instanceof CSSAnimation)
              )
                problems.push('animation');
              return problems;
            });
            expect.soft(issues, lang + width + path).toEqual([]);
          }
        }
      }
    },
  );

test('short landscape menu stays reachable and resets on desktop', async ({
  page,
}) => {
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    const landscape = { width: 668, height: 320 };
    await page.setViewportSize(landscape);
    await page.goto('/help');
    const trigger = page.locator('.toggle');
    const last = page.locator('#navigation a').last();
    await trigger.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize(landscape);
    await expect(last).toBeHidden();
  }
});
test('account loading failure keeps help, retry and sign-out accessible', async ({
  page,
}) => {
  await login(page, 'account-throttle');
  await expect(page.locator('main [role=alert]')).toContainText('few minutes');
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    await page.goto('/onboarding');
    await expect(page.locator('.client-space h1')).toHaveText(
      lang === 'en' ? 'Account unavailable' : 'الحساب غير متاح',
    );
    await expect(page.locator('main .call')).toHaveAttribute(
      'href',
      'tel:+201107260038',
    );
    await expect(page.locator('main .action')).toHaveAttribute(
      'href',
      '/onboarding',
    );
    await expect(page.locator('.logout')).toHaveCount(1);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 780 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.screenshot({
        path: 'test-results/' + lang + width + '-failure.png',
        fullPage: true,
      });
    }
  }
});
