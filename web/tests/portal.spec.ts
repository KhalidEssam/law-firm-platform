import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { app, login } from './login';
test.use({ baseURL: app });
const quote = '/portal/litigation/33333333-3333-4333-8333-333333333333';
const booked = '/portal/calls/44444444-4444-4444-8444-444444444444';
const completed = '/portal/consultations/11111111-1111-4111-8111-111111111111';
async function enter(page: Page, scenario = 'portal') {
  await login(page, scenario);
  await expect(page.locator('.account-grid')).toBeVisible();
}
async function apply(
  page: Page,
  name: string,
  values: Record<string, string> = {},
) {
  const panel = page.locator('details').filter({ hasText: name });
  await panel.locator('summary').click();
  for (const [key, value] of Object.entries(values)) {
    const field = panel.locator('[name="' + key + '"]');
    if (key === 'rating') await field.selectOption(value);
    else await field.fill(value);
  }
  const confirm = panel.getByRole('checkbox');
  if (await confirm.count()) await confirm.check();
  await panel.getByRole('button', { name: /./ }).first().click();
}
for (const kind of ['consultations', 'opinions', 'litigation', 'calls']) {
  test('create, review and cancel ' + kind, async ({ page }) => {
    await enter(page);
    await page.goto('/portal/' + kind);
    await page.getByText('New request').click();
    const form = page.locator('.request-form');
    await expect(form).toBeVisible();
    const subject = 'Renewal of the existing lease';
    const text =
      'Please review the proposed terms for the renewal of the existing office lease. '.repeat(
        2,
      );
    for (const field of await form.locator('select:required').all())
      await field.selectOption({ index: 1 });
    for (const field of await form
      .locator('input:required,textarea:required')
      .all())
      await field.fill(
        (await field.getAttribute('name')) === 'country'
          ? 'Egypt'
          : (await field.evaluate((el) => el.tagName)) === 'TEXTAREA'
            ? text
            : subject,
      );
    if (kind === 'litigation') {
      await form.locator('[name=plaintiff]').fill('Client');
      await form.locator('[name=plaintiffType]').selectOption('individual');
    }
    await form.getByRole('button').click();
    await expect(page.locator('.facts')).toContainText('NEW-712');
    await page.getByText('View timeline').click();
    await expect(page.locator('.events')).toContainText('Created');
    await page.getByText('Back to details').click();
    if (kind === 'consultations') {
      await apply(page, 'Send message', {
        message: 'Follow-up about the lease',
      });
      await expect(page.getByRole('status')).toHaveText('Message sent.');
    }
    if (kind === 'opinions' || kind === 'litigation') {
      await apply(
        page,
        'Edit details',
        kind === 'opinions'
          ? { subject: 'Revised office lease terms' }
          : { title: 'Revised office lease terms' },
      );
      await expect(page.locator('.portal-line')).toContainText(
        'Revised office lease terms',
      );
      const response = await page.reload();
      if (kind === 'opinions') {
        // Check the initial HTML separately from the hydrated action below.
        const initiallyDisabled = await page.evaluate(
          (html) => {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const panel = [...doc.querySelectorAll('details')].find((node) =>
              node
                .querySelector('summary')
                ?.textContent?.includes('Submit draft'),
            );
            return panel
              ?.querySelector('button[type=submit]')
              ?.hasAttribute('disabled');
          },
          await response!.text(),
        );
        expect(initiallyDisabled).toBe(true);
      }
      await expect(page.locator('.portal-line')).toContainText(
        'Revised office lease terms',
      );
    }
    if (kind === 'opinions') {
      await apply(page, 'Submit draft');
      await expect(page.locator('.state-tag')).toHaveText('Submitted');
      await expect(page.getByText('Edit details')).toHaveCount(0);
    }
    await apply(page, 'Cancel request', { reason: 'Plans have changed.' });
    await expect(page.locator('.state-tag')).toHaveText('Cancelled');
    await page.reload();
    await expect(page.locator('details')).toHaveCount(0);
    await page.goto(
      '/portal/' + kind + (kind === 'calls' ? '' : '?status=cancelled'),
    );
    await expect(page.locator('.queue')).toContainText('NEW-712');
  });
}
test('ratings and disputes', async ({ page }) => {
  await enter(page);
  await page.goto(completed);
  await apply(page, 'Rate consultation', { rating: '5' });
  await expect(page.getByText('Rating saved.')).toBeVisible();
  await apply(page, 'Open dispute', {
    reason: 'A material issue remains unresolved.',
  });
  await expect(page.locator('.state-tag')).toHaveText('Disputed');
});

async function submitQuote(page: Page) {
  const panel = page.locator('details').filter({ hasText: 'Accept quote' });
  await panel.locator('summary').click();
  const confirmation = panel.getByRole('checkbox');
  await confirmation.press('Space');
  await expect(confirmation).toBeChecked();
  const accept = panel.getByRole('button', {
    name: 'Accept quote',
    exact: true,
  });
  await expect(accept).toBeEnabled();
  // Wait for the server action in both the accepted and stale-version paths.
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === app + quote &&
        response.request().method() === 'POST' &&
        !!response.request().headers()['next-action'],
    ),
    accept.press('Enter'),
  ]);
  expect(saved.status()).toBe(200);
  await saved.finished();
}

test('quote acceptance persists the version presented to the customer', async ({
  page,
}) => {
  await enter(page);
  await page.goto(quote);
  await expect(page.locator('.state-tag')).toHaveText('Quote received');
  await expect(page.locator('input[name="quoteVersion"]')).toHaveValue('3');
  await submitQuote(page);
  await expect(page.locator('.state-tag')).toHaveText('Quote accepted');
  await page.reload();
  await expect(page.locator('.state-tag')).toHaveText('Quote accepted');
  await expect(
    page.getByRole('button', {
      name: 'Accept quote',
      exact: true,
      includeHidden: true,
    }),
  ).toHaveCount(0);
});

test('meeting access closes after rescheduling', async ({ page }) => {
  await enter(page);
  await page.goto('/portal/calls');
  await expect(page.locator('.minutes')).toContainText('22');
  await page.goto(booked);
  await expect(page.getByText('Join meeting')).toHaveAttribute(
    'href',
    booked + '/join',
  );
  const join = await page.request.get(booked + '/join', { maxRedirects: 0 });
  expect(join.headers().location).toBe('https://meet.google.com/abc-defg-hij');
  await apply(page, 'Reschedule call', { scheduledAt: '2099-10-20T09:30' });
  await expect(page.locator('.state-tag')).toHaveText('Rescheduled');
  await expect(page.getByText('Join meeting')).toHaveCount(0);
  expect(
    (await page.request.get(booked + '/join', { maxRedirects: 0 })).headers()
      .location,
  ).toContain('join=unavailable');
});
for (const scenario of [
  'staff',
  'client',
  'sub',
  'revoked',
  'read',
  'other',
  'stale',
]) {
  test('portal boundaries ' + scenario, async ({ page }) => {
    await enter(page, 'portal-' + scenario);
    if (scenario === 'stale') {
      await page.goto(quote);
      const version = page.locator('input[name="quoteVersion"]');
      const presented = Number(await version.inputValue());
      await submitQuote(page);
      await expect(
        page.locator('.request-form').getByRole('alert'),
      ).toContainText('request changed');
      await expect(page.locator('.state-tag')).toHaveText('Quote received');
      await page.reload();
      await expect(page.locator('.state-tag')).toHaveText('Quote received');
      expect(Number(await version.inputValue())).toBeGreaterThan(presented);
    } else if (scenario === 'other') {
      const response = await page.goto(quote);
      expect(await response!.text()).not.toContain('OTHER_ACCOUNT');
      await expect(page.getByText('Request unavailable.')).toBeVisible();
      await expect(page.locator('details')).toHaveCount(0);
    } else {
      await page.goto('/portal');
      if (['staff', 'revoked'].includes(scenario))
        return expect(page).toHaveURL(app + '/access-denied');
      await expect(page.locator('.service-tile')).toHaveCount(
        scenario === 'client' ? 1 : scenario === 'sub' ? 3 : 4,
      );
      if (scenario === 'read') {
        await expect(page.getByText('New request')).toHaveCount(0);
        await page.goto(quote);
        await expect(page.locator('details')).toHaveCount(0);
        await expect(page.locator('.files')).toHaveCount(0);
      }
      await page.goto(
        scenario === 'client'
          ? '/portal/calls'
          : scenario === 'sub'
            ? '/portal/opinions'
            : '/portal/litigation/new',
      );
      await expect(page).toHaveURL(app + '/access-denied');
    }
  });
}
test('the selected service opens the permitted queue without submitting, including in reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 800 });
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page.goto('/onboarding?service=legal-opinions');
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const handoff = page.locator('.intent a');
    await expect(handoff).toHaveAttribute('href', '/portal/opinions');
    await page.screenshot({
      path: 'test-results/' + lang + '360-handoff.png',
      fullPage: true,
    });
    await expect(page.locator('.panel')).toHaveCSS('animation-name', 'none');
    await handoff.press('Enter');
    await expect(page).toHaveURL(app + '/portal/opinions');
    await expect(page.locator('.queue')).toBeVisible();
    await page.locator('.client-trail a[href="/portal"]').click();
    await expect(page.locator('.service-tiles')).toHaveCSS(
      'animation-name',
      'none',
    );
    const shortcuts = page.locator('.record-shortcuts a');
    await expect(shortcuts).toHaveCount(6);
    expect(
      await shortcuts.evaluateAll(
        (links) =>
          new Set(links.map((link) => link.getBoundingClientRect().x)).size,
      ),
    ).toBe(3);
    await page
      .locator('.service-tile a[href="/portal/opinions/new"]')
      .press('Enter');
    await expect(page.locator('.request-form')).toBeVisible();
    await expect(page.locator('.river')).toHaveCSS('transform', 'none');
    await page.locator('.client-trail a[href="/portal/opinions"]').click();
    await expect(page).toHaveURL(app + '/portal/opinions');
  }
});
test('onboarding keeps a selected call out of an opinion-only account', async ({
  page,
}) => {
  await enter(page, 'portal-client');
  await expect(page.locator('.intent a')).toHaveAttribute('href', '/contact');
  await expect(page.locator('main a[href^="/portal/calls"]')).toHaveCount(0);
  await page.locator('main a[href="/portal"]').click();
  await expect(page.locator('.service-link')).toHaveCount(1);
  await expect(page.locator('.service-link')).toHaveAttribute(
    'href',
    '/portal/opinions',
  );
});
test('portal layouts and privacy in both languages', async ({ page }) => {
  test.setTimeout(120000);
  await enter(page);
  await page.getByText('Client portal').click();
  for (const lang of ['en', 'ar']) {
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const [i, path] of [
      '/portal',
      '/portal/requests',
      '/portal/opinions/new',
      quote,
      quote + '/timeline',
      '/portal/calls',
      booked,
      '/portal/consultations',
      '/portal/litigation/new',
      '/portal/consultations/new',
      '/portal/calls/new',
      '/portal/litigation',
      '/portal/opinions',
      '/portal/opinions/22222222-2222-4222-8222-222222222222',
      completed,
    ].entries()) {
      const res = await page.goto(path);
      expect(res!.headers()['cache-control']).toContain('no-store');
      expect(await res!.text()).not.toMatch(
        /private-provider|HIDDEN_STAFF_DATA|8d77c2ce|abc-defg-hij|Bearer |eyJhbGci|unsafe-storage/,
      );
      if (path === quote)
        await expect(page.getByText('Lease.pdf')).toBeVisible();
      await expect(page.locator('.portal')).toBeVisible();
      if (path === booked) {
        await page.locator('summary').first().click();
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: 'instant' }),
        );
      }
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 880 });
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          path + lang + width,
        ).toBe(true);
        if ([0, 2, 3, 6].includes(i) && [1280, 360].includes(width))
          await page.screenshot({
            animations: 'disabled',
            path: 'test-results/' + lang + width + '-portal' + i + '.png',
            fullPage: true,
          });
      }
      if (path === quote) {
        await page.locator('.steps-jump').press('Enter');
        await expect(page.locator('#next-steps')).toBeFocused();
        await expect(page.locator('#next-steps')).toBeInViewport();
      }
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        path,
      ).toEqual([]);
    }
  }
});
