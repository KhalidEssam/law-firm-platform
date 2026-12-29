import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { app, login } from './login';
import { sections } from '../lib/admin/access';
test.use({ baseURL: app, actionTimeout: 5000 });
const id = '12345678-1111-4111-8111-111111111111',
  other = '23456789-1111-4111-8111-111111111111';
async function enter(page: Page, scenario = 'ops') {
  await login(page, scenario);
  await expect(page.locator('.account-grid')).toBeVisible();
  page.on('dialog', (d) => d.accept());
}
const open = async (page: Page, name: string) => {
  await page.locator('summary').filter({ hasText: name }).first().click();
};
const click = async (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click();
test('editor previews both languages and edits drafts without publication rights', async ({
  page,
}) => {
  await enter(page, 'ops-editor');
  await page.locator('a[href="/admin"]').click();
  await page.locator('.admin-tools a[href="/admin/templates"]').click();
  await expect(page.locator('article h3')).toBeVisible();
  await expect(page.locator('.admin-buttons button')).toHaveCount(0);
  await open(page, 'Preview with values');
  await page.locator('[name=variables]:visible').fill('name=Amal');
  await click(page, 'Render preview');
  await expect(page.locator('.admin-result')).toContainText('مرحبًا Amal');
  await open(page, 'Edit draft');
  await page.locator('[name=name]:visible').fill('Renamed template');
  await click(page, 'Save changes');
  await expect(page.locator('article h3')).toHaveText('Renamed template');
  await expect(page.locator('article')).toContainText('Version 2');
  await page.goto('/admin/billing');
  await expect(page).toHaveURL(/access-denied/);
});
for (const area of ['routing', 'templates'])
  test(
    'versioned ' + area + ' lifecycle and inactive deletion',
    async ({ page }) => {
      await enter(page);
      await page.goto('/admin/' + area);
      await click(page, 'Publish');
      await expect(page.locator('article')).toContainText('Version 2');
      await expect(page.getByText('Edit draft')).toHaveCount(0);
      await expect(page.getByText('Delete draft')).toHaveCount(0);
      await click(page, 'Deactivate');
      await expect(page.locator('article')).toContainText('Version 3');
      await click(page, 'Delete draft');
      await expect(page.getByText('No matching records.')).toBeVisible();
      await open(page, 'New ');
      await page.locator('[name=name]:visible').fill('New draft');
      if (area === 'templates') {
        await page.locator('[name=code]').fill('new_notice');
        await page.locator('[name=body]').fill('Hello {{name}}');
        await page.locator('[name=bodyAr]').fill('أهلا {{name}}');
      }
      await click(page, 'Save draft');
      await expect(page.locator('article')).toContainText('New draft');
      await expect(page.locator('article')).toContainText('Version 1');
    },
  );
test('conflicts, revoked and machine grants deny writes', async ({ page }) => {
  await enter(page, 'ops-stale');
  await page.goto('/admin/templates');
  await click(page, 'Publish');
  await expect(page.locator('main [role=alert]')).toContainText('Reload');
  await expect(page.locator('article .state-tag')).toHaveText('Draft');
});
for (const scenario of ['ops-machine', 'ops-revoked', 'portal'])
  test(scenario + ' cannot access publishing', async ({ page }) => {
    await enter(page, scenario);
    await page.goto('/admin/templates');
    await expect(page).toHaveURL(/access-denied/);
  });
for (const scenario of ['ops-send', 'ops-template'])
  test(
    scenario + ' separate notification grants and receipt',
    async ({ page }) => {
      await enter(page, scenario);
      await page.goto('/admin/notifications/send');
      await expect(page.locator('.admin-body form')).toHaveCount(1);
      await page.locator('[name=userId]').fill(id);
      if (scenario === 'ops-send') {
        await page.locator('[name=title]').fill('Notice');
        await page.locator('[name=message]').fill('Content');
      } else await page.locator('[name=templateCode]').fill('reminder');
      await click(page, 'Send notification');
      await expect(page.locator('.admin-result')).toContainText(
        scenario === 'ops-send' ? 'Email failed' : 'Email accepted',
      );
      await expect(page.locator('.admin-result')).toContainText(
        scenario === 'ops-send' ? 'Stored in' : 'Not stored',
      );
      await expect(page.locator('form button[type=submit]')).toBeDisabled();
    },
  );
test('routing test, failed auto-assignment and explicit reassignment', async ({
  page,
}) => {
  await enter(page);
  await page.goto('/admin/routing');
  await open(page, 'Test routing');
  await click(page, 'Find match');
  await expect(page.locator('.admin-result')).toContainText(id);
  await page.goto('/admin/requests');
  await page.getByText('Open assignment tools').click();
  await expect(page.locator('[name=requestId]').first()).toHaveValue(id);
  await click(page, 'Auto-assign');
  await expect(page.locator('main [role=alert]')).toContainText(
    'No assignment',
  );
  await page.locator('[name=newProviderId]').fill(other);
  await page.locator('[name=reason]').fill('Conflict check');
  await click(page, 'Reassign');
  await expect(page.locator('.admin-result')).toContainText(other);
});
test('financial review stays separate from posting', async ({ page }) => {
  await enter(page);
  await page.goto('/admin/refunds');
  await open(page, 'Approve request');
  await page.locator('[name=reviewNotes]:visible').fill('Reviewed');
  await click(page, 'Approve request');
  await expect(page.locator('article .state-tag')).toHaveText(/approved/i);
  await expect(page.locator('article button')).toHaveCount(0);
  await page.goto('/admin/disputes');
  await open(page, 'Start review');
  await click(page, 'Start review');
  await expect(page.locator('article .state-tag')).toHaveText(/under review/i);
});
test('manager cannot see financial output or generate financial reports', async ({
  page,
}) => {
  await enter(page, 'ops-manager-leak');
  await page.goto('/admin/reports');
  await expect(page.locator('main [role=alert]')).toBeVisible();
  await expect(page.locator('[value=financial]')).toHaveCount(0);
  await page.goto('/admin/routing');
  await expect(page).toHaveURL(/access-denied/);
});
test('policy and specialization toggles require deactivation before removal', async ({
  page,
}) => {
  await enter(page);
  for (const area of ['sla', 'specializations']) {
    await page.goto('/admin/' + area);
    await click(page, 'Activate');
    await expect(page.locator('article .state-tag')).toHaveText('Active');
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await click(page, 'Deactivate');
    await expect(page.locator('article .state-tag')).toHaveText('Inactive');
    await click(page, 'Delete');
    await expect(page.locator('article')).toHaveCount(0);
  }
});
test('report generation, date validation and confirmed removal', async ({
  page,
}) => {
  await enter(page);
  await page.goto('/admin/reports');
  await open(page, 'Generate a report');
  await page.locator('input[name=name]').fill('Review period');
  await page.locator('input[name=startDate]').fill('2026-03-15');
  await page.locator('input[name=endDate]').fill('2026-03-01');
  await click(page, 'Generate');
  await expect(page.locator('.admin-alert')).toBeVisible();
  await page.locator('input[name=endDate]').fill('2026-03-31');
  await click(page, 'Generate');
  await expect(page.locator('.admin-result')).toContainText(/completed/i);
  await click(page, 'Delete report');
  await expect(page.locator('article')).toHaveCount(0);
});
test('platform staff can assign a pending call without routing access', async ({
  page,
}) => {
  await enter(page, 'ops-direct');
  await page.goto('/admin/requests?type=call');
  await expect(page.getByText('Open assignment tools')).toHaveCount(0);
  await open(page, 'Assign directly');
  await page.locator('[name=providerId]').fill(other);
  await click(page, 'Confirm assignment');
  await expect(page.locator('article .state-tag')).toHaveText(/assigned/i);
  await page.goto('/admin/assignments');
  await expect(page).toHaveURL(/access-denied/);
});
test('mobile editing and keyboard navigation respect reduced motion and editor permissions', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 760 });
  await enter(page, 'ops-editor');
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    await page.goto('/admin');
    await expect(
      page.locator('.admin-tools a[href="/admin/billing"], .admin-summary'),
    ).toHaveCount(0);
    await page.locator('.admin-tools a[href="/admin/routing"]').press('Enter');
    const menu = page.locator('.admin-mobile');
    await menu.locator(':scope > summary').press('Enter');
    await expect(menu.locator('[aria-current]')).toHaveAttribute(
      'href',
      '/admin/routing',
    );
    await expect(menu.locator('a[href="/admin/billing"]')).toHaveCount(0);
    await menu.locator('a[href="/admin/templates"]').press('Enter');
    await expect(page).toHaveURL(app + '/admin/templates');
    await expect(menu).not.toHaveAttribute('open', '');
    await expect(page.locator('.admin-body')).toHaveCSS(
      'animation-name',
      'none',
    );
    await expect(page.locator('.admin-buttons button')).toHaveCount(0);
    const panel = page
      .locator('article .admin-panel')
      .filter({ has: page.locator('[data-format=pairs]') });
    await panel.locator('summary').press('Enter');
    await panel.locator('textarea').fill('name=Amal');
    await panel.locator('button').press('Enter');
    await expect(panel.locator('.admin-preview [lang=en]')).toContainText(
      'Welcome Amal',
    );
    await expect(panel.locator('.admin-preview [lang=ar]')).toContainText(
      'مرحبًا Amal',
    );
    await expect(panel.locator('.admin-preview [lang=ar]')).toHaveCSS(
      'direction',
      'rtl',
    );
    await expect(panel.locator('.admin-preview [lang=en]')).toHaveCSS(
      'direction',
      'ltr',
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
test('administration English and Arabic layout, accessibility and projections', async ({
  page,
}) => {
  test.setTimeout(180000);
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    for (const [i, section] of [
      '',
      ...sections,
      'tiers?tier=7',
      'billing?type=transactions',
      'requests?type=call',
      'analytics?metric=requests.created&from=2026-03-01&to=2026-03-31',
    ].entries()) {
      const path = '/admin/' + section;
      const response = await page.goto(path);
      expect(response!.headers()['cache-control']).toContain('no-store');
      expect(await response!.text()).not.toMatch(
        /PRIVATE_RECORD|unsafe-storage|Bearer |eyJhbGci/,
      );
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(page.locator('.admin-body'), path).toBeVisible();
      await expect(page.locator('main [role=alert]'), path).toHaveCount(0);
      if (section.startsWith('analytics?'))
        await expect(page.locator('.admin-point')).toHaveCount(1);
      if ([1, 2, 5, 16].includes(i))
        await page.locator('.admin-body summary').first().click();
      if (!section) {
        await expect(page.locator('.admin-tools a')).toHaveCount(
          sections.length,
        );
        for (const key of sections)
          await expect(
            page.locator('.admin-tools a[href="/admin/' + key + '"]'),
          ).toHaveCount(1);
      }
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => document.fonts.ready);
        if (section && width > 960)
          await expect(
            page.locator('.admin-desktop [aria-current]'),
          ).toBeVisible();
        if (section && width <= 960)
          await expect(page.locator('.admin-mobile > summary')).toBeVisible();
        await expect
          .poll(
            async () =>
              page.evaluate(() =>
                document.documentElement.scrollWidth > innerWidth
                  ? [...document.querySelectorAll('*')]
                      .filter(
                        (e) => e.getBoundingClientRect().right > innerWidth + 1,
                      )
                      .map((e) => e.tagName + '.' + e.className)
                      .slice(0, 10)
                  : [],
              ),
            { message: lang + width + path },
          )
          .toEqual([]);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          lang + width + path,
        ).toBe(true);
        if (
          [1280, 360].includes(width) &&
          [0, 1, 2, 3, 4, 5, 12, 13, 15, 16, 21].includes(i)
        ) {
          await page.locator('.client-space').evaluate(async (frame) => {
            await Promise.all(
              frame
                .getAnimations({ subtree: true })
                .map((a) => a.finished.catch(() => {})),
            );
            window.scrollTo({ top: 0, behavior: 'instant' });
          });
          if (section === 'templates') {
            const editor = page.locator('.admin-body > .admin-panel[open]');
            await expect(editor.locator('[name=body]')).toHaveCSS(
              'direction',
              'ltr',
            );
            await expect(editor.locator('[name=bodyAr]')).toHaveCSS(
              'direction',
              'rtl',
            );
            expect(
              await editor.evaluate(
                (panel) =>
                  panel.querySelector('button')!.getBoundingClientRect()
                    .bottom <= panel.getBoundingClientRect().bottom,
              ),
            ).toBe(true);
          }
          await page.screenshot({
            path: 'test-results/' + lang + width + '-admin' + i + '.png',
            animations: 'disabled',
            fullPage: true,
          });
        }
      }
      if (i <= 17) {
        const audit = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(
          audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
          lang + path,
        ).toEqual([]);
      }
    }
  }
});
