import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { app, login } from './login';
test.use({ baseURL: app });
const queue = '/support/queue',
  stats = '/support/statistics',
  work = '/support/workload',
  other = '23456789-1111-4111-8111-111111111111';
const ticket = (i: number) =>
  '/support/tickets/56789012-1234-4123-8123-12345678901' + i;
async function enter(page: Page, scenario = 'desk') {
  await login(page, scenario);
  await expect(page.locator('.account-grid')).toBeVisible();
}
async function apply(page: Page, name: string, value?: string) {
  await page.locator('summary').filter({ hasText: name }).click();
  const form = page.locator('details[open] form');
  if (value && name === 'Change priority')
    await form.locator('select').selectOption(value);
  else if (value) await form.locator('input[name=assignedTo]').fill(value);
  await form.getByRole('checkbox').check();
  await form.getByRole('button').click();
}
test('agent works assigned tickets, resolves and cannot open another workload or staff reports', async ({
  page,
}) => {
  await enter(page, 'desk-agent');
  await page.locator('a[href="/support/queue"]').click();
  await expect(page.locator('.desk-row')).toHaveCount(3);
  await expect(page.locator('.work-nav a')).toHaveCount(2);
  await page.locator('.desk-row').first().click();
  await expect(page.getByText('Internal checklist.pdf')).toBeVisible();
  await expect(page.locator('summary')).toHaveCount(2);
  await apply(page, 'Start work');
  await expect(page.locator('.state-tag')).toHaveText('In progress');
  await apply(page, 'Resolve ticket');
  await expect(page.locator('.state-tag')).toHaveText('Resolved');
  await page.reload();
  await expect(page.locator('summary')).toHaveCount(0);
  await page.goto(work);
  await expect(page.locator('.desk-metrics strong')).toHaveText([
    '0',
    '0',
    '0',
  ]);
  await page.goto(ticket(1));
  await expect(page.locator('.desk-description')).toHaveCount(0);
  for (const url of [
    stats,
    queue + '?view=overdue',
    work + '?agent=' + other,
    queue + '?view=agent&agent=' + other,
  ]) {
    await page.goto(url);
    await expect(page).toHaveURL(/access-denied/);
  }
});
test('supervisor filters, lookup, assignment, workload and priority', async ({
  page,
}) => {
  await enter(page, 'desk-platform');
  await page.goto(queue);
  await expect(page.locator('.desk-row')).toHaveCount(5);
  await expect(page.locator('.desk-personal')).toContainText(
    'The total includes your personal tickets',
  );
  await page.locator('.desk-options summary').click();
  await page.selectOption('[name=category]', 'complaint');
  await page.selectOption('[name=isUnassigned]', 'true');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.locator('.desk-row')).toHaveCount(1);
  await page.locator('.desk-row').click();
  await apply(page, 'Assign ticket', other);
  await expect(
    page.locator('summary').filter({ hasText: 'Reassign ticket' }),
  ).toBeVisible();
  await apply(page, 'Change priority', 'urgent');
  await expect(page.locator('.facts')).toContainText('Urgent');
  await page.getByText('View agent workload').click();
  await expect(page.locator('.desk-metrics strong')).toHaveText([
    '1',
    '1',
    '2',
  ]);
  await page.getByText('View assigned tickets').click();
  await expect(page.locator('.desk-row')).toHaveCount(2);
  await page.fill('#ticket-number', 'tkt-2026-1200');
  await page.getByRole('button', { name: 'Find ticket' }).click();
  await expect(page).toHaveURL(app + ticket(0));
  await apply(page, 'Reassign ticket', other);
  await expect(page.locator('.facts a')).toHaveAttribute(
    'href',
    work + '?agent=' + other,
  );
  await expect(page.getByText('Resolve ticket')).toHaveCount(0);
});
test('supervisor closes and reopens resolved tickets, own tickets stay personal', async ({
  page,
}) => {
  await enter(page);
  await page.goto(ticket(2));
  await apply(page, 'Close ticket');
  await expect(page.locator('.state-tag')).toHaveText('Closed');
  await expect(page.locator('summary')).toHaveCount(1);
  await apply(page, 'Reopen ticket');
  await expect(page.locator('.state-tag')).toHaveText('Open');
  const response = await page.goto(ticket(5));
  expect(await response!.text()).not.toContain('PRIVATE_OWN');
  await expect(page.locator('.desk-description')).toHaveCount(0);
  await page.goto('/portal/support/' + ticket(5).split('/').at(-1));
  await expect(page.locator('main')).toContainText('PRIVATE_OWN');
  await expect(page.locator('main')).not.toContainText(
    'Internal checklist.pdf',
  );
});
test('only system administrators with deletion rights remove closed tickets', async ({
  page,
}) => {
  await enter(page, 'desk-system');
  await page.goto(ticket(3));
  await apply(page, 'Delete ticket');
  await expect(page).toHaveURL(app + queue);
  await expect(
    page.locator('.desk-row').filter({ hasText: 'TKT-2026-1203' }),
  ).toHaveCount(0);
  await page.goto(ticket(3));
  await expect(page.locator('.desk-description')).toHaveCount(0);
});
test('quick queues, overdue threshold and statistics periods', async ({
  page,
}) => {
  await enter(page, 'desk-report');
  for (const [view, n] of Object.entries({
    'requiring-attention': 3,
    overdue: 1,
    unassigned: 1,
    open: 2,
    active: 3,
    'high-priority': 3,
  })) {
    await page.goto(queue + '?view=' + view);
    await expect(page.locator('.desk-row')).toHaveCount(n);
  }
  await page.goto(queue + '?view=overdue&maxAgeDays=10');
  await expect(page.locator('.queue-empty')).toBeVisible();
  await page.goto(stats);
  await expect(page.locator('.desk-metrics strong')).toHaveText([
    '6',
    '2',
    '1',
  ]);
  await expect(page.locator('progress')).toHaveCount(12);
  await page.fill('[name=fromDate]', '2024-01-01');
  await page.fill('[name=toDate]', '2024-01-31');
  await page.getByText('Apply period').click();
  await expect(page.getByText(/No tickets created/)).toBeVisible();
  await page.goto(stats + '?fromDate=2022-01-01&toDate=2025-01-01');
  await expect(page.locator('main [role=alert]')).toContainText('366');
  await page.goto(ticket(0));
  await expect(page.locator('summary')).toHaveCount(0);
});
test('pagination preserves collection filters', async ({ page }) => {
  await enter(page, 'desk-page');
  await page.goto(queue + '?status=open');
  await expect(page.locator('.desk-row')).toHaveCount(10);
  await page.locator('.pager a').click();
  await expect(page.locator('.desk-row')).toHaveCount(1);
  await expect(page).toHaveURL(/status=open/);
});
test('supervisor with read and manage can use workload and direct lookup without reports', async ({
  page,
}) => {
  await enter(page, 'desk-noreport');
  await page.goto(queue);
  await expect(page.locator('.desk-row')).toHaveCount(0);
  await page.goto(work);
  await page.fill('[name=agent]', other);
  await page.getByText('View workload').click();
  await expect(page.locator('.desk-metrics strong')).toHaveText([
    '0',
    '1',
    '1',
  ]);
  await page.goto(ticket(2));
  await expect(
    page.locator('summary').filter({ hasText: 'Close ticket' }),
  ).toBeVisible();
  await page.goto(stats);
  await expect(page).toHaveURL(/access-denied/);
});
for (const scenario of [
  'desk-no-read',
  'portal-sub',
  'desk-denied',
  'desk-agent-lost',
  'desk-agent-revoked',
  'desk-agent-read',
  'desk-stale',
  'desk-throttle',
]) {
  test('support boundary ' + scenario, async ({ page }) => {
    await enter(page, scenario);
    await page.goto(ticket(0));
    if (scenario === 'desk-agent-lost') {
      await apply(page, 'Resolve ticket');
      await expect(page).toHaveURL(/notice=lost/);
      await expect(page.locator('main')).not.toContainText('FOREIGN_SUBJECT');
    } else if (scenario === 'desk-agent-revoked') {
      await apply(page, 'Start work');
      await expect(page).toHaveURL(/access-denied/);
    } else if (scenario === 'desk-agent-read') {
      await expect(page.locator('.desk-description')).toBeVisible();
      await expect(page.locator('summary')).toHaveCount(0);
    } else if (scenario === 'desk-stale') {
      await apply(page, 'Change priority', 'normal');
      await expect(page.locator('main [role=alert]')).toContainText('changed');
    } else if (scenario === 'desk-throttle') {
      await expect(page.locator('main [role=alert]')).toContainText('wait');
      await expect(page.locator('body')).not.toContainText('RAW_ERROR');
    } else await expect(page).toHaveURL(/access-denied/);
  });
}
test('mobile queues and ticket actions work with a keyboard and reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    await page.goto(queue);
    await expect(page.locator('.desk-heading')).toHaveCSS(
      'animation-name',
      'none',
    );
    const views = page.locator('.desk-views');
    await views.locator('summary').press('Enter');
    await expect(views.locator('a:visible')).toHaveCount(7);
    await views.locator('[href$="view=unassigned"]').press('Enter');
    await expect(page.locator('.desk-row')).toHaveCount(1);
    await page.locator('.desk-row').press('Enter');
    await page.locator('.desk-jump').press('Enter');
    await expect(page.locator('#ticket-actions')).toBeInViewport();
    await page.locator('#ticket-actions summary').first().press('Enter');
    await expect(page.locator('[name=assignedTo]')).toBeVisible();
    await expect(page.locator('[name=confirm]').first()).not.toBeChecked();
    await page
      .locator('.work-nav a[href="/support/statistics"]')
      .press('Enter');
    await expect(page.locator('progress').first()).toHaveCSS(
      'animation-name',
      'none',
    );
  }
});
test('mobile read-only agent sees only assigned work in both languages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await enter(page, 'desk-agent-read');
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    await page.goto(queue);
    await expect(page.locator('.work-nav a:visible')).toHaveCount(2);
    await expect(
      page.locator(
        '.desk-views, .desk-tabs, .desk-options, a[href="/support/statistics"]',
      ),
    ).toHaveCount(0);
    await page.locator('.desk-row').first().click();
    await expect(page.locator('.desk-description')).toBeVisible();
    await expect(page.locator('.desk-jump, .next-steps summary')).toHaveCount(
      0,
    );
    await page.locator('.work-nav a[href="/support/workload"]').click();
    await expect(page.locator('.desk-metrics')).toBeVisible();
    await expect(page.locator('.desk-agent')).toHaveCount(0);
  }
});
test('support bilingual layout, private projections and accessibility', async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  for (const lang of ['en', 'ar']) {
    await page
      .context()
      .addCookies([{ url: app, name: 'locale', value: lang }]);
    for (const [i, path] of [
      queue,
      stats,
      ticket(4),
      work + '?agent=' + other,
      queue + '?view=all&status=open',
    ].entries()) {
      const response = await page.goto(path);
      expect(response!.headers()['cache-control']).toContain('no-store');
      expect(await response!.text()).not.toMatch(
        /PRIVATE_NOTE|PRIVATE_OWN|unsafe-storage|34567890-1111|Bearer |eyJhbGci/,
      );
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(page.locator('.desk')).toBeVisible();
      await expect(page.locator('main [role=alert]')).toHaveCount(0);
      if (i === 2) await page.locator('summary').first().click();
      await expect(page.locator('.work-nav a[aria-current]')).toHaveAttribute(
        'href',
        i === 1 ? stats : i === 3 ? work : queue,
      );
      await page.locator('.client-space').evaluate(async (frame) => {
        await Promise.all(
          frame
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished.catch(() => {})),
        );
      });
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() =>
          window.scrollTo({ top: 0, behavior: 'instant' }),
        );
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
        if (i === 0 && width <= 360) {
          const first = page.locator('.desk-row').first();
          const subject = await first.locator('.desk-subject').boundingBox();
          const priority = await first.locator('.desk-priority').boundingBox();
          expect(subject!.y + subject!.height).toBeLessThanOrEqual(priority!.y);
        }
        if ([1280, 360].includes(width))
          await page.screenshot({
            path: 'test-results/' + lang + width + '-desk' + i + '.png',
            animations: 'disabled',
            fullPage: true,
          });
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
