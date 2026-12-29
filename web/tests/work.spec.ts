import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { app, login } from './login';
test.use({ baseURL: app });
const paths = [
  'consultations',
  'opinions',
  'cases',
  'calls',
  'calls',
  'calls',
].map((k, i) => '/work/' + k + '/12345678-1234-4123-8123-12345678901' + i);
const future = new Date(Date.now() + 172800000).toISOString().slice(0, 16);
async function enter(page: Page, scenario = 'work') {
  await login(page, scenario);
  await expect(page.locator('.account-grid')).toBeVisible();
}
async function submit(
  page: Page,
  name: string,
  fields: Record<string, string> = {},
) {
  await page
    .locator('summary')
    .filter({ hasText: name })
    .click({ timeout: 5000 });
  const form = page.locator('details[open] form');
  for (const [key, value] of Object.entries(fields)) {
    const input = form.locator('[name="' + key + '"]');
    if (key === 'currency') await input.selectOption(value);
    else await input.fill(value);
  }
  await form.getByRole('checkbox').check();
  await form.getByRole('button').click();
}
const quote = {
  amount: '1400.25',
  currency: 'SAR',
  validUntil: future,
  notes: 'Includes filing fees',
};
test('provider queues, status filters, message receipt and consultation completion', async ({
  page,
}) => {
  await enter(page);
  await page.locator('a[href="/work"]').click();
  await expect(page.locator('.work-tiles a')).toHaveCount(4);
  await page.locator('.work-tiles a').first().click();
  await page.selectOption('#status', 'completed');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.queue-empty')).toBeVisible();
  await page.goto(paths[0]);
  await submit(page, 'Start consultation');
  await expect(page.locator('.state-tag')).toHaveText('In progress');
  await submit(page, 'Send message', {
    message: 'Please confirm the notice period.',
  });
  await expect(page.locator('details[open]')).toHaveCount(0);
  await expect(page.locator('main [role=status]')).toBeVisible();
  await submit(page, 'Complete consultation');
  await expect(page.locator('.state-tag')).toHaveText('Completed');
  await page.reload();
  await expect(page.locator('summary')).toHaveCount(0);
});
test('lawyer accesses assigned opinions and moves draft to review only', async ({
  page,
}) => {
  await enter(page, 'work-lawyer');
  await page.goto('/work');
  await expect(page.locator('.work-tiles a')).toHaveCount(3);
  await page.goto(paths[0]);
  await expect(page).toHaveURL(/access-denied/);
  await page.goto(paths[1]);
  await expect(page.getByText('Statement.pdf')).toBeVisible();
  for (const label of ['Start research', 'Start drafting', 'Submit for review'])
    await submit(page, label);
  await expect(page.locator('.state-tag')).toHaveText('Internal review');
  await expect(page.locator('summary')).toHaveCount(0);
  await expect(
    page.locator('.facts').getByText('1', { exact: true }),
  ).toHaveCount(1);
});
test('revision increments version and quote replacement has no settlement controls', async ({
  page,
}) => {
  await enter(page, 'work-revise');
  await page.goto(paths[1]);
  await submit(page, 'Start revision');
  await expect(page.locator('.state-tag')).toHaveText('In revision');
  await submit(page, 'Submit for review');
  await expect(
    page.locator('.facts').getByText('4', { exact: true }),
  ).toHaveCount(1);
  await page.goto(paths[2]);
  await submit(page, 'Send quote', quote);
  await expect(page.locator('.state-tag')).toHaveText('Quote sent');
  await expect(page.locator('.quote')).toContainText('1,400.25');
  await submit(page, 'Send quote', { ...quote, amount: '2100' });
  await expect(page.locator('.quote')).toContainText('2,100.00');
  await expect(page.locator('.quote dd').first()).toHaveText('2');
  await expect(page.locator('summary')).toHaveCount(1);
});
test('calendar, conflicts, booking, link update, rescheduling and attendance', async ({
  page,
}) => {
  await enter(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/work/calendar');
  await page.locator('a[href="#availability"]').click();
  await expect(page.locator('#availability')).toBeInViewport();
  await expect(page.locator('.matter-row')).toHaveCount(1);
  await page.locator('[name=scheduledAt]').fill(future);
  await page.getByRole('button', { name: 'Check availability' }).click();
  await expect(page.locator('main [role=status]')).toContainText('Available');
  await page.locator('[name=durationMinutes]').fill('45');
  await page.getByRole('button', { name: 'Check availability' }).click();
  await expect(page.locator('main [role=status]')).toContainText(
    'Time unavailable',
  );
  await expect(page.locator('.work-slot')).toBeInViewport();
  await page.goto(paths[3]);
  await submit(page, 'Schedule call', {
    scheduledAt: future,
    durationMinutes: '45',
  });
  await expect(page.locator('main [role=alert]')).toContainText('unavailable');
  await page.reload();
  await submit(page, 'Schedule call', {
    scheduledAt: future,
    callLink: 'https://meet.google.com/private-room',
  });
  await expect(page.locator('.state-tag')).toHaveText('Scheduled');
  await submit(page, 'Set meeting link', {
    callLink: 'https://zoom.us/private-room',
  });
  await expect(page.locator('.facts')).toContainText('Zoom');
  await submit(page, 'Reschedule call', {
    scheduledAt: future,
    reason: 'Time change',
  });
  await expect(page.locator('.state-tag')).toHaveText('Rescheduled');
  await page.goto(paths[4]);
  await submit(page, 'Mark no-show');
  await expect(page.locator('.state-tag')).toHaveText('Missed');
  await expect(page.locator('summary')).toHaveText('Reschedule call');
});
test('join rechecks window and assignment, start and end close the room', async ({
  page,
}) => {
  await enter(page);
  const redirect = async (i: number) =>
    (await page.request.get(paths[i] + '/join', { maxRedirects: 0 })).headers()
      .location;
  expect(await redirect(5)).toContain('?join=unavailable');
  await page.goto(paths[4]);
  await expect(page.getByText('Join call')).toBeVisible();
  expect(await redirect(4)).toBe('https://meet.google.com/private-room');
  await submit(page, 'Start call');
  await expect(page.locator('.state-tag')).toHaveText('In progress');
  await submit(page, 'End call');
  await expect(page.locator('.state-tag')).toHaveText('Completed');
  expect(await redirect(4)).toContain('?join=unavailable');
});
test('stale quote and reassignment after load prevent changes', async ({
  page,
}) => {
  await enter(page, 'work-stale');
  await page.goto(paths[2]);
  await submit(page, 'Send quote', quote);
  await expect(page.locator('main [role=alert]')).toContainText('changed');
});
test('reassignment discards open record and blocks direct access', async ({
  page,
}) => {
  await enter(page, 'work-lost');
  await page.goto(paths[0]);
  await submit(page, 'Complete consultation');
  await expect(page).toHaveURL(/lost=1/);
  await expect(page.locator('main')).not.toContainText('FOREIGN_DATA');
  await page.goto(paths[0]);
  await expect(page.locator('.facts')).toHaveCount(0);
  const res = await page.request.get(paths[4] + '/join', { maxRedirects: 0 });
  expect(res.headers().location).toContain('?join=unavailable');
});
for (const scenario of [
  'work-manager',
  'work-staff',
  'work-denied',
  'portal-sub',
  'work-mixed',
  'work-read',
  'work-revoked',
  'work-partial',
  'work-limited',
]) {
  test('professional boundaries ' + scenario, async ({ page }) => {
    await enter(page, scenario);
    await page.goto('/work/team');
    await expect(page).toHaveURL(/access-denied/);
    await page.goto('/work');
    if (scenario === 'work-read') {
      await page.goto(paths[0]);
      await expect(page.locator('.facts')).toBeVisible();
      await expect(page.locator('summary')).toHaveCount(0);
    } else if (scenario === 'work-revoked') {
      await page.goto(paths[0]);
      await submit(page, 'Start consultation');
      await expect(page).toHaveURL(/access-denied/);
    } else if (scenario === 'work-mixed') {
      await page.goto(paths[2]);
      await expect(page.locator('.facts')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('Construction');
    } else if (scenario === 'work-partial') {
      await expect(page.locator('.work-tiles a')).toHaveCount(3);
      await page.goto('/work/assignments');
      await expect(page.locator('.work-tabs a')).toHaveCount(3);
      await page.goto(paths[1]);
      await expect(page).toHaveURL(/access-denied/);
    } else if (scenario === 'work-limited') {
      await expect(page.locator('main [role=alert]').first()).toContainText(
        'wait',
      );
    } else {
      await expect(page).toHaveURL(/access-denied/);
      await page.goto(paths[0]);
      await expect(page).toHaveURL(/access-denied/);
    }
  });
}
test('keyboard navigation without motion or call permissions', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 760 });
  await enter(page, 'work-no-calls');
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    await page.goto('/work');
    const nav = page.locator('.work-nav');
    await expect(nav.locator('a')).toHaveCount(2);
    await expect(nav.locator('[href="/work/calendar"]')).toHaveCount(0);
    await expect(page.locator('.work-tiles a')).toHaveCount(3);
    await expect(page.locator('.work-tiles')).toHaveCSS(
      'animation-name',
      'none',
    );
    await nav.locator('[href="/work/assignments"]').press('Enter');
    await expect(page.locator('.work-tabs a')).toHaveCount(3);
    await page.locator('.work-tabs a[href$="service=opinions"]').press('Enter');
    await expect(page.locator('.work-tabs [aria-current]')).toHaveAttribute(
      'href',
      '/work/assignments?service=opinions',
    );
    await page.locator('.matter-row').first().press('Enter');
    await page.locator('summary').first().press('Enter');
    await expect(
      page.locator('details[open] input[type=checkbox]'),
    ).toBeVisible();
    await page.goto('/work/calendar');
    await expect(page).toHaveURL(/access-denied/);
  }
});
test('bilingual professional layout, privacy and accessibility', async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    for (const [i, path] of [
      '/work',
      '/work/assignments',
      '/work/calendar',
      ...paths.slice(0, 5),
    ].entries()) {
      const response = await page.goto(path);
      expect(response!.headers()['cache-control']).toContain('no-store');
      expect(await response!.text()).not.toMatch(
        /PRIVATE_STAFF|PRIVATE_DRAFT|unsafe-storage|private-room|8d77c2ce|fa789652|Bearer |eyJhbGci/,
      );
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(page.locator('.work')).toBeVisible();
      await expect(page.locator('.work-nav [aria-current]')).toHaveAttribute(
        'href',
        ['/work', '/work/assignments', '/work/calendar'][i] ??
          '/work/assignments',
      );
      await expect(page.locator('main [role=alert]')).toHaveCount(0);
      if (i >= 3) await page.locator('summary').first().click();
      await page.locator('.client-space').evaluate(async (frame) => {
        await Promise.all(
          frame
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished.catch(() => {})),
        );
      });
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: 'instant' }),
        );
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          lang + width + path,
        ).toBe(true);
        expect(
          await page
            .locator('.work-nav a')
            .evaluateAll((links) =>
              links.every(
                (link) =>
                  link.clientHeight >= 44 &&
                  link.scrollWidth <= link.clientWidth,
              ),
            ),
          lang + width + path,
        ).toBe(true);
        if ([0, 1, 2, 4, 5, 6].includes(i) && [1280, 360].includes(width))
          await page.screenshot({
            path: 'test-results/' + lang + width + '-work' + i + '.png',
            fullPage: true,
          });
      }
      if (i === 3) {
        await page.locator('.steps-jump').press('Enter');
        await expect(page.locator('#next-steps')).toBeFocused();
        await expect(page.locator('#next-steps')).toBeInViewport();
      }
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        lang + path,
      ).toEqual([]);
    }
  }
});
