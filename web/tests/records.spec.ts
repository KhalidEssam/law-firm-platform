import { test, expect, type Page, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, app } from './login';
test.use({ baseURL: app });
const tx = '/portal/transactions/66666666-6666-4666-8666-666666666666';
const ticket = '/portal/support/77777777-7777-4777-8777-777777777777';
const invoice = '/portal/invoices/88888888-8888-4888-8888-888888888888';
const files =
  '/portal/documents/22222222-2222-4222-8222-222222222222?filter=opinions';
async function enter(page: Page, scenario = 'portal-records') {
  await login(page, scenario);
  await expect(page.locator('.account-grid')).toBeVisible();
}
const button = (p: Page | Locator, name: string) =>
  p.getByRole('button', { name, exact: true });
async function confirm(p: Page | Locator, name: string) {
  await button(p, name).click();
  await p.getByRole('checkbox').check();
  await button(p, name).click();
}
test('membership, auto-renewal, usage, documents and invoices', async ({
  page,
}) => {
  await enter(page);
  await page.goto('/portal/membership');
  await expect(page.getByText('Fixture tier')).toBeVisible();
  await confirm(page, 'Turn off renewal');
  await expect(button(page, 'Turn on renewal')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Turn on renewal')).toBeVisible();
  await page.getByText('See usage').click();
  await expect(page.locator('progress')).toHaveCount(4);
  await expect(page.getByText('Limit unavailable')).toBeVisible();
  await page.locator('select#service').selectOption('consultation');
  await button(page, 'Filter').click();
  await expect(page.getByText(/Unlimited/)).toBeVisible();
  await page.goto('/portal/documents');
  await page.locator('.record-expand summary').first().click();
  await page.getByText('View attachments').click();
  await expect(page.getByText('Lease.pdf')).toBeVisible();
  await page.goto('/portal/billing');
  await page.getByText('INV-1038').click();
  await expect(page).toHaveURL(app + invoice);
  await expect(page.locator('.record-body')).toContainText('135.75');
  await page.goto('/portal/payment-methods');
  await expect(page.getByText(/9012/)).toBeVisible();
});
test('owned refund request, billing dispute and text evidence', async ({
  page,
}) => {
  test.setTimeout(60000);
  await enter(page);
  await page.goto(tx);
  await button(page, 'Request refund').click();
  await page.locator('[name=amount]').fill('12.50');
  await page.locator('[name=reason]').fill('Check this duplicate amount');
  await page.getByRole('checkbox').check();
  await button(page, 'Request refund').click();
  await expect(page).toHaveURL(/refunds\/[\da-f-]+$/);
  const refund = page.url();
  await expect(page.locator('.record-body')).toContainText('12.50');
  await page.goto(tx);
  await expect(button(page, 'Request refund')).toHaveCount(0);
  await page.goto('/portal/disputes');
  await page.getByText('New dispute').click();
  await page.locator('.record-expand summary').first().click();
  await button(page, 'Open billing dispute').click();
  await page.locator('[name=reason]').first().fill('Incorrect charge');
  await page
    .locator('[name=description]')
    .first()
    .fill('Please review the service linked to this charge.');
  await page.getByRole('checkbox').check();
  await button(page, 'Open billing dispute').click();
  await expect(page.getByText('Incorrect charge')).toBeVisible();
  await button(page, 'Add statement').click();
  await page.locator('[name=note]').fill('The first invoice was corrected.');
  await page.getByRole('checkbox').check();
  await button(page, 'Add statement').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const dispute = page.url();
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    for (const path of [refund, dispute]) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('.record-body')).toContainText(
        path === refund ? 'Check this duplicate amount' : 'Incorrect charge',
      );
      for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 820 });
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      }
    }
  }
});
test('complaints, ticket edits, files and reopening', async ({ page }) => {
  await enter(page);
  await page.goto('/portal/support');
  await page.getByText('New ticket').click();
  await page.locator('[name=category]').selectOption('complaint');
  await page.locator('[name=subject]').fill('Follow up on my ticket');
  await page
    .locator('[name=description]')
    .fill('My previous issue has not yet been resolved.');
  await button(page, 'Submit ticket').click();
  await expect(page.getByText('Memo.pdf')).toBeVisible();
  await page.getByText('Edit ticket').click();
  await page.locator('[name=subject]').fill('Revised complaint subject');
  await button(page, 'Save changes').click();
  await expect(
    page.getByRole('heading', { name: 'Revised complaint subject' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Revised complaint subject' }),
  ).toBeVisible();
  await page.goto(ticket);
  await confirm(page, 'Reopen ticket');
  await expect(page.getByText('Edit ticket')).toBeVisible();
});
test('self inbox, filters, deletion and channel preferences', async ({
  page,
}) => {
  await enter(page, 'portal-admin');
  await page.goto('/portal/notifications');
  const first = page.locator('.notice').first();
  await button(first, 'Mark read').click();
  await expect(page.getByText('Inbox · 0 unread')).toBeVisible();
  await button(first, 'Mark unread').click();
  await expect(page.getByText('Inbox · 1 unread')).toBeVisible();
  await page.getByRole('link', { name: 'Unread', exact: true }).click();
  await expect(page.locator('.notice')).toHaveCount(1);
  await confirm(page, 'Mark all read');
  await expect(page.locator('.notice')).toHaveCount(0);
  await page.getByRole('link', { name: 'All', exact: true }).click();
  await expect(page.locator('.notice')).toHaveCount(2);
  await confirm(first, 'Delete');
  await expect(page.locator('.notice')).toHaveCount(1);
  await confirm(page, 'Delete all');
  await expect(page.getByText('No records to display.')).toBeVisible();
  await page.getByText('Delivery preferences').click();
  const email = page.locator('details').filter({ hasText: 'Email' }).first();
  await email.locator('summary').click();
  await button(email, 'Turn off').click();
  await expect(button(email, 'Turn on')).toBeVisible();
  await confirm(email, 'Disable all');
  await expect(email.locator('summary')).toContainText('Default off');
  await confirm(page, 'Reset defaults');
  await expect(email.locator('summary')).not.toContainText('Default off');
  await confirm(page, 'Delete preferences');
  await expect(button(page, 'Set up preferences')).toBeVisible();
  await confirm(page, 'Set up preferences');
  await expect(button(page, 'Reset defaults')).toBeVisible();
});
for (const scenario of ['foreign', 'partner', 'read', 'revoked', 'empty']) {
  test('records boundaries ' + scenario, async ({ page }) => {
    await enter(page, 'portal-' + scenario);
    if (scenario === 'foreign') {
      for (const path of [
        ticket,
        tx,
        '/portal/membership',
        '/portal/notifications',
      ]) {
        await page.goto(path);
        await expect(page.locator('main [role=alert]')).toContainText(
          'unavailable',
        );
        await expect(page.locator('main .record-control')).toHaveCount(0);
      }
    } else if (scenario === 'partner') {
      await page.goto('/portal/membership');
      await expect(page.getByText('Fixture tier')).toBeVisible();
      await expect(button(page, 'Turn off renewal')).toHaveCount(0);
      await page.goto('/portal/support');
      await expect(page).toHaveURL(app + '/access-denied');
    } else if (scenario === 'read') {
      await page.goto(ticket);
      await expect(button(page, 'Reopen ticket')).toHaveCount(0);
      await page.goto('/portal/support/new');
      await expect(page).toHaveURL(app + '/access-denied');
    } else if (scenario === 'empty') {
      await page.goto('/portal/membership');
      await expect(page.getByText('No active membership')).toBeVisible();
      await page.goto(invoice);
      await expect(page.getByText('Request unavailable.')).toBeVisible();
    } else {
      await page.goto('/portal/notifications');
      await expect(page).toHaveURL(app + '/access-denied');
    }
  });
}
test('bilingual records, private projections and accessibility', async ({
  page,
}) => {
  test.setTimeout(150000);
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    for (const [i, path] of [
      '/portal/notifications',
      '/portal/membership',
      '/portal/usage',
      files,
      '/portal/billing',
      tx,
      '/portal/payment-methods',
      '/portal/support/new',
      ticket,
      '/account/preferences',
      '/portal/disputes/new',
      '/portal/refunds',
      invoice,
      '/portal/transactions',
      '/portal/support',
      '/portal/documents',
      '/portal/disputes',
    ].entries()) {
      const response = await page.goto(path);
      expect(response!.headers()['cache-control']).toContain('no-store');
      expect(await response!.text()).not.toMatch(
        /PRIVATE_STAFF|unsafe-storage|123456781234|8d77c2ce|Bearer |eyJhbGci/,
      );
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(page.locator('.record-body')).toBeVisible();
      await expect(page.locator('main [role=alert]')).toHaveCount(0);
      if (i === 9) await page.locator('.record-expand summary').first().click();
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          lang + width + path,
        ).toBe(true);
        if ([0, 2, 3, 7, 9].includes(i) && [1280, 360].includes(width))
          await page.screenshot({
            animations: 'disabled',
            path: 'test-results/' + lang + width + '-records' + i + '.png',
            fullPage: true,
          });
      }
      if (i === 0) {
        const menu = page.locator('.record-mobile');
        await menu.locator('summary').press('Enter');
        await expect(menu.locator('[aria-current]')).toHaveAttribute(
          'href',
          '/portal/notifications',
        );
        await expect(menu.locator('a').last()).toBeVisible();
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
