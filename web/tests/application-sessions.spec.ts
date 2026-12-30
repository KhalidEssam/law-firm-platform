import { test, expect } from '@playwright/test';

const local = 'http://127.0.0.1:3125';
const host = 'target-firm-staging.rwaq.app';
const session = (value: string, lang = 'en') => ({
  host,
  'x-session-client': 'd'.repeat(64),
  cookie: 'locale=' + lang + '; __Host-tf-app=tf1_' + value.repeat(43),
});

test('private views use current capabilities, isolate tickets and preserve Arabic RTL', async ({
  request,
  page,
}) => {
  for (const lang of ['en', 'ar']) {
    const headers = session('a', lang);
    for (const path of ['/session', '/session/tickets']) {
      const res = await request.get(local + path, { headers });
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toContain('no-store');
      const html = await res.text();
      expect(html).not.toMatch(
        /tf1_|s{43}|read:support-tickets|x-session-bff|target_identity/,
      );
      expect(html).toContain(lang === 'ar' ? 'dir="rtl"' : 'dir="ltr"');
      expect(html).toContain(
        lang === 'ar' ? 'تذاكر الدعم الخاصة بي' : 'My support tickets',
      );
      if (path === '/session') {
        expect(html).toContain(lang === 'ar' ? 'هذا المتصفح' : 'This browser');
        expect(html).toContain('href="/session/tickets"');
      } else {
        expect(html).toContain('TKT-101');
        expect(html).toContain(lang === 'ar' ? 'قيد المعالجة' : 'In progress');
      }
    }
  }
  // Serve the rendered document on loopback to exercise the hydrated rotation control.
  await page.route(local + '/session', async (route) => {
    const response = await request.get(local + '/session', {
      headers: session('a'),
    });
    await route.fulfill({ response });
  });
  await page.goto(local + '/session');
  const rotate = page.getByRole('button', {
    name: 'Replace session credential',
  });
  await expect(rotate).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(local);
  await other.evaluate(
    () =>
      new Promise<void>((resolve) => {
        void navigator.locks.request(
          'tf-session-rotation',
          () => new Promise<void>(() => resolve()),
        );
      }),
  );
  await rotate.click();
  await expect(page.locator('main').getByRole('alert')).toContainText(
    'Rotation unavailable',
  );
  await other.close();
});

test('missing grant, service outage, anonymous and disabled sessions never show private data', async ({
  request,
}) => {
  for (const [key, message] of [
    ['b', 'Access denied'],
    ['e', 'Service temporarily unavailable'],
  ]) {
    const res = await request.get(local + '/session/tickets', {
      headers: session(key),
    });
    const html = await res.text();
    expect(html).toContain(message);
    expect(html).not.toContain('TKT-101');
    expect(res.headers()['set-cookie']).toBeUndefined();
  }
  const hidden = await request.get(local + '/session', {
    headers: session('b'),
  });
  expect(await hidden.text()).not.toContain('href="/session/tickets"');
  const anonymous = await request.get(local + '/session/tickets', {
    headers: { host, 'x-session-client': 'd'.repeat(64) },
    maxRedirects: 0,
  });
  expect(anonymous.status()).toBe(307);
  expect(anonymous.headers().location).toBe('/session');
  const stale = await request.get(local + '/session/tickets', {
    headers: session('x'),
    maxRedirects: 0,
  });
  expect(stale.status()).toBe(307);
  expect(stale.headers().location).toBe('/session/expired');
  for (const path of [
    '/account/profile',
    '/onboarding',
    '/portal',
    '/support',
    '/work',
    '/admin',
  ]) {
    const legacy = await request.get(local + path, {
      headers: session('a'),
      maxRedirects: 0,
    });
    expect(legacy.status(), path).toBe(307);
    expect(legacy.headers().location, path).toBe('/sign-in');
  }
  for (const port of [3122, 3124, 3125]) {
    const blocked = await request.get(
      'http://127.0.0.1:' + port + '/session/tickets',
    );
    expect(blocked.status()).toBe(404);
  }
});
