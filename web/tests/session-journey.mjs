import { submissionJourney } from './submission-journey.mjs';
import { mutationJourney, verifyReceipt } from './mutation-journey.mjs';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { onboardingJourney } from './onboarding-journey.mjs';
import {
  site,
  issuer,
  simulation,
  change,
  calls,
  failures,
  counters,
  startEdge,
  paceNavigation,
} from './session-edge.mjs';

let phase = 'boot';
const step = (name) => {
  phase = name;
  console.log('7F checking ' + phase);
};
const appCookie = '__Host-tf-app';
const cookie = async (page, name = appCookie) =>
  (await page.context().cookies(site)).find((c) => c.name === name);
const action = (page, path) =>
  page.locator('form[action="/session/' + path + '"] button');
async function open(page, path = '/session') {
  await paceNavigation();
  const r = await page.goto(site + path);
  assert.equal(r.status(), 200);
  assert.match(r.headers()['cache-control'], /no-store/);
}
async function login(page, person = 'pilot', error) {
  step('login ' + person);
  simulation.person = person;
  await open(page);
  const statuses = [];
  const record = (r) => {
    if (
      r.url().startsWith(issuer + '/authorize?') ||
      r.url().startsWith(site + '/session/callback?')
    )
      statuses.push(r.status());
  };
  page.on('response', record);
  await action(page, 'start').click();
  page.off('response', record);
  assert.deepEqual(statuses, [303, 303]);
  await page.waitForURL(site + '/session' + (error ? '?error=' + error : ''));
  assert.ok(!(await cookie(page, '__Host-tf-login')));
  const credential = await cookie(page);
  if (error) {
    assert.ok(!credential);
    await expect(page.locator('main [role=alert]')).toBeVisible();
    return;
  }
  assert.ok(
    credential?.secure &&
      credential.httpOnly &&
      credential.sameSite === 'Lax' &&
      credential.path === '/' &&
      credential.domain === new URL(site).hostname,
  );
  assert.ok(
    !(await page.evaluate(() => document.cookie.includes('__Host-tf-'))),
  );
  await expect(action(page, 'current')).toBeVisible();
}
async function tickets(page, own, foreign) {
  await open(page, '/session/tickets');
  await expect(page.locator('main')).toContainText(own);
  await expect(page.locator('main')).not.toContainText(foreign);
}
async function journey(browser) {
  const create = async () => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    context.setDefaultTimeout(25000);
    await context.route('**/*', (route) => {
      if ([site, issuer].includes(new URL(route.request().url()).origin))
        return route.continue();
      failures.add('external');
      return route.abort();
    });
    return context.newPage();
  };
  if (process.env.TARGET_RELEASE_PROFILE === 'accounts') {
    const { accountJourney } = await import('./account-journey.mjs');
    await accountJourney({ page: await create(), open, login, action, step });
    assert.deepEqual([...failures], []);
    return;
  }
  if (process.env.TARGET_ONBOARDING_MODE === 'local') {
    await onboardingJourney({ create, login, cookie, action, open });
    calls.clear();
    for (const key of Object.keys(counters)) delete counters[key];
  }
  const a = await create();
  const submissions = process.env.TARGET_CUSTOMER_SUBMISSIONS === 'local';
  const mutations = process.env.TARGET_CUSTOMER_MUTATIONS === 'local';
  const workspace = process.env.TARGET_CUSTOMER_MODE === 'read-only';
  if (workspace) {
    await open(a, '/session/profile');
    await expect(a).toHaveURL(site + '/session');
    await login(a, 'mixed', 'retry');
  }
  step('anonymous and private workspaces');
  await open(a, '/session/tickets');
  await expect(a).toHaveURL(site + '/session');
  const blocked = async () => {
    for (const path of [
      '/account',
      '/onboarding',
      '/portal',
      '/admin',
      '/work',
      '/support',
      '/auth/login',
    ]) {
      // A top-level navigation to an empty 404 becomes an Edge error page.
      const status = await a.evaluate(
        async (path) => (await fetch(path, { redirect: 'error' })).status,
        path,
      );
      assert.equal(status, 404);
    }
  };
  await blocked();
  await login(a);
  await blocked();
  await tickets(a, 'pilot-101', 'second-101');
  const b = await create();
  await b.context().addCookies([{ name: 'locale', value: 'ar', url: site }]);
  await login(b, 'second');
  await tickets(b, 'second-101', 'pilot-101');
  await expect(b.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(b.locator('main')).toContainText('تذاكر الدعم الخاصة بي');
  if (workspace) {
    console.log('7I checking workspace isolation and mobile RTL');
    await b.setViewportSize({ width: 390, height: 844 });
    for (const [page, owner, foreign, city, profession] of [
      [a, 'Pilot Reader', 'Second Reader', 'Alexandria', 'Engineer'],
      [b, 'Second Reader', 'Pilot Reader', 'Mansoura', 'Journalist'],
    ]) {
      await open(page);
      await expect(
        page.locator('main a[href="/session/dashboard"]'),
      ).toBeVisible();
      await open(page, '/session/dashboard');
      const main = page.locator('main');
      await expect(main).toContainText(owner);
      await expect(main).not.toContainText(foreign);
      await expect(main).not.toContainText(city);
      await expect(main.locator('a[href="/session/profile"]')).toBeVisible();
      await open(page, '/session/profile?userId=another');
      await expect(main).toContainText(owner);
      await expect(main).toContainText(city);
      await expect(main).toContainText(profession);
      await expect(main).not.toContainText(foreign);
      if (!mutations) await expect(main.locator('form')).toHaveCount(0);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      );
    }
    await expect(b.locator('main')).toContainText('ملفي الشخصي');
    step('7I-B plans, quota and private records');
    await open(a, '/session/membership');
    await expect(a.locator('main')).toContainText('Pilot plan');
    await open(a, '/session/quotas');
    await expect(a.locator('main')).toContainText('Remaining · 1');
    await expect(a.locator('main')).toContainText('Unlimited');
    await expect(a.locator('main')).toContainText('Not included');
    await open(b, '/session/membership');
    await expect(b.locator('main')).toContainText('لا توجد عضوية');
    for (const [area, ref] of [
      ['consultations', 'CONS-1'],
      ['opinions', 'OPN'],
      ['cases', 'CASE'],
      ['calls', 'CALL'],
    ]) {
      const base = '/session/' + area;
      const own = 'pilot-' + ref;
      await open(a, base);
      const link = a.locator('main a').filter({ hasText: own }).first();
      await expect(link).toBeVisible();
      await expect(a.locator('main')).not.toContainText('second-');
      const href = await link.getAttribute('href');
      await open(a, href);
      await expect(a.locator('main')).toContainText(own);
      await open(b, href);
      await expect(b.locator('main [role=alert]')).toBeVisible();
      await expect(b.locator('main')).not.toContainText(own);
      if (area !== 'opinions') {
        await open(b, base);
        await expect(b.locator('main')).toContainText('second-' + ref);
        assert.ok(
          await b.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth + 1,
          ),
        );
      }
    }
    await open(a, '/session/consultations?page=2');
    await expect(a.locator('main')).toContainText('pilot-CONS-11');
    step('7I-C private records');
    const main = a.locator('main');
    await open(a, '/session/dashboard');
    for (const link of ['documents', 'billing', 'notifications', 'tickets'])
      await expect(
        main.locator('a[href="/session/' + link + '"]'),
      ).toBeVisible();
    await expect(main).not.toContainText('INV-PT-01');
    await open(a, '/session/billing');
    for (const value of ['1,250.75', 'SAR', 'EGP'])
      await expect(main).toContainText(value);
    for (const [section, ref] of [
      ['documents', 'pilot-file.pdf'],
      ['billing/invoices', 'INV-PT-01'],
      ['billing/transactions', 'Service payment'],
      ['billing/refunds', 'Refund'],
      ['billing/disputes', 'Dispute'],
      ['notifications', 'Litigation case'],
      ['tickets', 'pilot-101'],
    ]) {
      const base = '/session/' + section;
      step('7I-C ' + section);
      await open(a, base);
      const link = main
        .locator('a[href^="' + base + '/"]')
        .filter({ hasText: ref })
        .first();
      await expect(link).toBeVisible();
      if (section === 'notifications')
        await expect(main).toContainText('Unread · 3');
      if (section === 'documents') {
        await expect(main).toContainText('released.txt');
        await expect(main).toContainText('evidence.txt');
      }
      const href = await link.getAttribute('href');
      await open(a, href);
      await expect(main.locator('h2').first()).toBeVisible();
      if (!mutations) await expect(main.locator('form')).toHaveCount(0);
      if (section === 'notifications') {
        await expect(main.locator('a[href^="/session/cases/"]')).toBeVisible();
        await open(a, base);
        await expect(main).toContainText('Unread · 3');
      }
      if (section === 'billing/refunds') {
        await expect(main).toContainText('25.00');
        await expect(main).toContainText('100.00');
      }
      if (section === 'tickets') {
        await expect(main).toContainText('Please check my plan.');
        await expect(main).toContainText('released.txt');
      }
      await open(b, href);
      await expect(b.locator('main [role=alert]')).toBeVisible();
      await expect(b.locator('main')).not.toContainText(ref);
      await open(b, base);
      await expect(b.locator('main [role=alert]')).toHaveCount(0);
      assert.ok(
        await b.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      );
    }
    await open(a, '/session/notifications');
    const supportNotice = await main
      .locator('a[href^="/session/notifications/"]')
      .filter({ hasText: 'My support tickets' })
      .getAttribute('href');
    await open(a, supportNotice);
    await expect(main).toContainText('Your support request is open.');
    await expect(main.locator('a[href^="/session/tickets/"]')).toBeVisible();
    if (mutations) {
      const key = await mutationJourney({ a, b, open, step });
      await verifyReceipt({ b, key, open, login, action });
    }
    if (submissions) await submissionJourney({ a, b, open, step });
    await change('removeOpinion');
    await open(a, '/session/documents');
    await expect(main).not.toContainText('evidence.txt');
    await open(a, '/session/dashboard');
    await expect(a.locator('main a[href="/session/opinions"]')).toHaveCount(0);
    await expect(a.locator('main a[href="/session/calls"]')).toBeVisible();
    await open(a, '/session/opinions');
    await expect(a.locator('main [role=alert]')).toBeVisible();
    await change('restoreOpinion');
    await change('addStaffGrant');
    await open(a, '/session/profile');
    await expect(a.locator('main [role=alert]')).toBeVisible();
    await expect(a.locator('main')).not.toContainText('Pilot Reader');
    await change('dropStaffGrant');
  }
  step('ownership and grant changes');
  await change('move');
  await open(a, '/session/tickets');
  await expect(a.locator('main')).not.toContainText('pilot-101');
  await open(b, '/session/tickets');
  await expect(b.locator('main')).toContainText('pilot-101');
  await change('restore');
  await change('removeGrant');
  if (workspace) {
    await open(a, '/session/dashboard');
    await expect(a.locator('main')).toContainText('Pilot Reader');
    await expect(a.locator('main a[href="/session/tickets"]')).toHaveCount(0);
    await open(a, '/session/documents');
    await expect(a.locator('main')).not.toContainText('released.txt');
    await open(a, '/session/notifications');
    await expect(
      a
        .locator('main a[href^="/session/notifications/"]')
        .filter({ hasText: 'My support tickets' }),
    ).toHaveCount(0);
  }
  await open(a, '/session/tickets');
  await expect(a.locator('main [role=alert]')).toContainText('Access denied');
  await expect(a.locator('main')).not.toContainText('pilot-101');
  await change('restoreGrant');
  await tickets(a, 'pilot-101', 'second-101');
  await change('removeRole');
  if (workspace) {
    await open(b, '/session/profile');
    await expect(b.locator('main [role=alert]')).toBeVisible();
    await expect(b.locator('main')).not.toContainText('Second Reader');
  }
  await open(b, '/session/tickets');
  await expect(b.locator('main [role=alert]')).toBeVisible();
  await expect(b.locator('main')).not.toContainText('second-101');
  await change('suspend');
  await ended(b);
  const negative = await create();
  for (const user of [
    'unknown',
    'same-email',
    'pending',
    'suspended',
    'no-mfa',
  ])
    await login(negative, user, 'denied');
  for (const user of ['cancel', 'bad-nonce', 'expired-grant', 'revoked'])
    await login(negative, user, 'retry');
  await login(negative, 'linked');
  await change('revoke');
  await ended(negative);
  step('competing tabs and replay');
  await open(a);
  const old = await cookie(a);
  const tab = await a.context().newPage();
  await open(tab);
  await tab.evaluate(
    () =>
      new Promise((resolve) => {
        void navigator.locks.request(
          'tf-session-rotation',
          () => new Promise(() => resolve()),
        );
      }),
  );
  const rotate = a.getByRole('button', { name: 'Replace session credential' });
  await rotate.click();
  await expect(a.getByText(/Rotation unavailable/)).toBeVisible();
  assert.ok(!counters['POST /sessions/rotate']);
  await tab.close();
  // Edge may resolve close before releasing locks held by the old document.
  await a.waitForFunction(
    async () =>
      !(await navigator.locks.query()).held.some(
        (lock) => lock.name === 'tf-session-rotation',
      ),
  );
  const [rotation] = await Promise.all([
    a.waitForResponse((r) => r.url() === site + '/session/rotate'),
    rotate.click(),
  ]);
  assert.equal(rotation.status(), 204);
  await expect
    .poll(async () => {
      const current = await cookie(a);
      return !!current && current.value !== old.value;
    })
    .toBe(true);
  assert.equal(counters['POST /sessions/rotate'], 1);
  await expect(
    a.getByRole('button', { name: 'Replace session credential' }),
  ).toBeEnabled();
  await tickets(a, 'pilot-101', 'second-101');
  const replay = await create();
  await replay.context().addCookies([old]);
  await ended(replay);
  await ended(a);
  for (const expiry of ['idle', 'absolute']) {
    await login(a);
    await change(expiry);
    await ended(a);
  }
  const remote = await create();
  await login(remote);
  await login(a);
  step('device logout');
  await a.getByRole('button', { name: 'End this session' }).click();
  await expect(a.getByRole('button', { name: 'End this session' })).toHaveCount(
    0,
  );
  await ended(remote);
  await action(a, 'current').click();
  await expect(action(a, 'current')).toHaveCount(0);
  assert.ok(!(await cookie(a)));
  await login(remote);
  await login(a);
  step('certificate and service outages');
  for (const service of ['certificate', 'gateway', 'database']) {
    step(service + ' outage and recovery');
    if (service === 'certificate') simulation.invalidCertificate = true;
    else await change(service + 'Down');
    await open(a, '/session/tickets');
    await expect(a.locator('main [role=alert]')).toContainText('unavailable');
    await expect(a.locator('main')).not.toContainText('pilot-101');
    assert.ok(await cookie(a));
    if (service === 'certificate') simulation.invalidCertificate = false;
    else await change(service + 'Up');
    await tickets(a, 'pilot-101', 'second-101');
  }
  await open(a);
  await action(a, 'all').click();
  await expect(action(a, 'current')).toHaveCount(0);
  assert.ok(!(await cookie(a)));
  await ended(remote);
  simulation.stopIssuer = true;
  await login(a, 'pilot', 'retry');
  simulation.stopIssuer = false;
  await change('issuerUp');
  await login(a);
  await action(a, 'current').click();
  await expect(action(a, 'current')).toHaveCount(0);
  assert.deepEqual(
    calls,
    new Set([
      ...(workspace
        ? [
            'GET /customer/dashboard',
            'GET /customer/profile',
            'GET /customer/membership',
            'GET /customer/quotas',
            ...[
              'consultations',
              'opinions',
              'cases',
              'calls',
              ...[
                'documents',
                'invoices',
                'transactions',
                'refunds',
                'disputes',
                'notifications',
                'tickets',
              ],
            ].flatMap((k) => [
              'GET /customer/' + k,
              'GET /customer/' + k + '/:id',
            ]),
          ]
        : []),
      ...(submissions
        ? [
            'GET /customer/submissions/eligibility',
            'POST /customer/consultations',
            'POST /customer/opinions',
            'PATCH /customer/opinions/:id',
            'POST /customer/opinions/:id/submit',
            'POST /customer/cases',
            'POST /customer/calls',
          ]
        : []),
      ...(mutations
        ? [
            'PATCH /customer/profile',
            'POST /customer/tickets',
            'PATCH /customer/tickets/:id',
            'POST /customer/tickets/:id/reopen',
            'PATCH /customer/notifications/:id/read',
            'PATCH /customer/notifications/:id/unread',
            'POST /customer/notifications/read-all',
            'POST /customer/changes/start',
            'POST /customer/changes/verify',
            'POST /customer/changes/cancel',
            'GET /customer/changes/:id',
          ]
        : []),
      'POST /sessions/start',
      'POST /sessions/callback',
      'GET /sessions',
      'GET /sessions/current',
      ...(workspace ? [] : ['GET /sessions/current/tickets']),
      'POST /sessions/rotate',
      'DELETE /sessions/:id',
      'DELETE /sessions/current',
      'DELETE /sessions/all',
    ]),
  );
  assert.deepEqual([...failures], []);
}
async function ended(page) {
  await open(page);
  await expect(page).toHaveURL(site + '/session?error=expired');
  assert.ok(!(await cookie(page)));
  await expect(action(page, 'current')).toHaveCount(0);
}
async function main() {
  const edge = await startEdge();
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    args: edge.args,
    headless: true,
  });
  try {
    await journey(browser);
  } finally {
    await browser.close();
    await edge.close();
  }
}
main()
  .then(() => {
    console.log('7F browser journey passed');
    process.exit(0);
  })
  .catch((error) => {
    const line =
      error.stack?.match(
        /(?:session|onboarding|mutation|submission|account)-journey\.mjs:(\d+)/,
      )?.[1] ?? 0;
    console.log('7F failure ' + phase + ' ' + error.name + ' line ' + line);
    console.log(
      '7F completed ' +
        calls.size +
        ' routes. Checks ' +
        [...failures].join(' '),
    );
    if (error.message?.includes('strict mode violation'))
      console.log('7F ambiguous locator');
    if (error.message?.includes('element not found'))
      console.log('7F missing element');
    const reason = error.message?.match(
      /(net::[A-Z_]+|Timeout [0-9]+ms|[0-9]+ !== [0-9]+|ECONNREFUSED|EADDRINUSE|Cannot find module)/,
    )?.[1];
    if (reason) console.log('7F ' + reason.replaceAll('!==', 'expected'));
    const file = error.stack?.match(/session-edge\.mjs:(\d+)/)?.[1];
    if (file) console.log('7F adapter line ' + file);
    process.exit(1);
  });
