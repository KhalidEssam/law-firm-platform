const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium } = require('playwright-core');
const origin = 'https://api.invalid';
const domain = 'https://tenant.invalid';
const path = '/account/login-methods';
const methods = '/users/me/identities';
const challenge = '/users/me/identity-challenges/request';
const cookie =
  '__Host-identity-verification=fixture; Secure; HttpOnly; SameSite=Lax; Path=/';
const assets = join(__dirname, '../src/interface/http/login-methods');
let browser;
before(async () => {
  browser = await chromium.launch({
    channel: process.env.AUTH_TEST_BROWSER || 'chrome',
    headless: true,
    chromiumSandbox: true,
  });
});
after(async () => browser?.close());

async function fixture(t, operation, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 380, height: 800 },
    serviceWorkers: 'block',
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const issues = [],
    calls = [];
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 120));
  });
  const owner = {
    id: 'first',
    isPrimary: true,
    isCurrent: true,
    provider: 'auth0',
    email: 'owner@example.org',
  };
  const second = {
    id: 'second',
    isPrimary: false,
    isCurrent: false,
    provider: 'apple',
    displayName: '<img src=x>',
    requiresSignIn: !!options.restricted,
  };
  const state = {
    id: 'request',
    operation,
    proofIdentityId: operation === 'unlink' ? 'second' : 'first',
    targetIdentityId: {
      link: null,
      relink: 'removed',
      unlink: 'first',
      set_primary: 'second',
    }[operation],
    requestedProvider: ['link', 'relink'].includes(operation) ? 'apple' : null,
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    status: 'pending',
  };
  const settings = {
    domain,
    origin,
    clientId: 'settings',
    audience: 'test-api',
    providers: [
      { id: 'apple', label: 'Apple' },
      { id: 'auth0', label: 'Password' },
    ],
    relink: true,
    sessionScope: options.sessionScope,
  };
  let nonce;
  // Intercept every page, popup and API request. No network or real accounts.
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname;
    const json = (value, status = 200, headers = {}) =>
      route.fulfill({ json: value, status, headers });
    if (url.origin === domain && p === '/authorize') {
      const args = url.searchParams;
      if (args.get('client_id') === 'settings') {
        nonce = args.get('nonce');
        if (
          args.get('prompt') !== 'login' ||
          args.get('code_challenge_method') !== 'S256' ||
          args.get('redirect_uri') !== origin + path
        )
          issues.push('Bad login parameters');
        const message = {
          type: 'authorization_response',
          response: { code: 'test-code', state: args.get('state') },
        };
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<script>window.opener.postMessage(' +
            JSON.stringify(message) +
            ',"' +
            origin +
            '")</script>',
        });
      }
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<script>location.replace("' +
          origin +
          '/auth/identity/callback?state=fixture")</script>',
      });
    }
    if (url.origin === domain && p === '/oauth/token') {
      const cors = {
        'access-control-allow-origin': origin,
        'access-control-allow-headers': 'content-type,auth0-client',
        'access-control-allow-methods': 'POST, OPTIONS',
      };
      if (req.method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors });
      const seconds = Math.floor(Date.now() / 1000);
      const encode = (o) =>
        Buffer.from(JSON.stringify(o)).toString('base64url');
      const claims = {
        iss: domain + '/',
        aud: 'settings',
        iat: seconds,
        exp: seconds + 3600,
        auth_time: seconds,
        sub: 'auth0|owner',
        nonce,
      };
      const id_token =
        encode({ alg: 'RS256', typ: 'JWT' }) +
        '.' +
        encode(claims) +
        '.fixture';
      return json(
        {
          id_token,
          access_token: 'fixed-session',
          token_type: 'Bearer',
          expires_in: 3600,
        },
        200,
        cors,
      );
    }
    if (url.origin !== origin) {
      issues.push('unexpected origin');
      return route.abort();
    }
    if (p === path)
      return route.fulfill({
        path: join(assets, 'index.html'),
        headers: {
          'Content-Security-Policy':
            "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'; connect-src 'self' " +
            domain +
            "; form-action 'none'",
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        },
      });
    if (p === path + '/config') return json(settings);
    if (p === path + '/auth0.js')
      return route.fulfill({
        path: require.resolve(
          '@auth0/auth0-spa-js/dist/auth0-spa-js.production.esm.js',
        ),
      });
    if ([path + '/client.js', path + '/styles.css'].includes(p))
      return route.fulfill({ path: join(assets, p.split('/').pop()) });
    const headers = await req.allHeaders();
    if (p === '/auth/identity/callback') {
      if (
        !headers.cookie?.includes('verification=fixture') ||
        headers.authorization
      )
        issues.push('callback binding');
      state.status = 'verified';
      if (state.requestedProvider) {
        state.nextAction = state.candidateStartedAt
          ? 'confirm'
          : 'verify_provider';
        if (state.candidateStartedAt) state.candidateHint = 'a***@example.org';
      }
      return route.fulfill({
        contentType: 'text/plain',
        body: 'Return to settings',
      });
    }
    if (!p.startsWith('/users/me/')) return route.abort();
    if (headers.authorization !== 'Bearer fixed-session')
      issues.push('session changed');
    calls.push({
      path: p,
      method: req.method(),
      proof: headers['x-identity-challenge'],
      body: req.postDataJSON(),
    });
    if (p === methods && req.method() === 'GET')
      return json({ identities: options.single ? [owner] : [owner, second] });
    if (p === methods + '/revoked')
      return json([
        {
          id: 'removed',
          provider: 'apple',
          hint: '***1234',
          revokedAt: new Date(),
        },
      ]);
    if (p === challenge && req.method() === 'GET')
      return json({ ...state, ...options.override }, options.error || 200);
    if (p === challenge && req.method() === 'DELETE')
      return route.fulfill({ status: 204 });
    if (
      p.endsWith('/verify-provider') ||
      p.endsWith('/link') ||
      p.endsWith('/relink') ||
      p.endsWith('-challenge')
    ) {
      if (p.endsWith('/verify-provider'))
        Object.assign(state, {
          candidateStartedAt: new Date(),
          status: 'pending',
          nextAction: null,
        });
      const authorizationUrl =
        (options.badOrigin ? 'https://other.invalid' : domain) +
        '/authorize?prompt=login&code_challenge_method=S256&redirect_uri=' +
        encodeURIComponent(origin + '/auth/identity/callback');
      return json({ ...state, authorizationUrl }, 201, {
        'Set-Cookie': cookie,
      });
    }
    state.status = 'consumed';
    return options.lost ? route.abort() : json({ success: true });
  });
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click();
  const wait = async (text) => {
    try {
      await page.getByText(text).first().waitFor({ state: 'visible' });
    } catch {
      assert.fail(
        'Expected ' +
          text +
          ' on ' +
          (await page.locator('body').innerText()).slice(0, 200) +
          ' ' +
          issues.join(' '),
      );
    }
  };
  const verify = async () => {
    const opened = context.waitForEvent('page');
    await page.getByRole('link', { name: 'Open verification' }).click();
    const tab = await opened;
    await tab.waitForURL(origin + '/auth/identity/callback?state=fixture', {
      timeout: 4000,
    });
    await tab.close();
    await click('Check status');
  };
  await page.goto(origin + path);
  await click('Sign in');
  await wait('Connected logins');
  assert.equal(await page.locator('img').count(), 0);
  assert.ok(
    await page.evaluate(
      () =>
        document.body.scrollWidth <= innerWidth &&
        !JSON.stringify([localStorage, sessionStorage]).includes(
          'fixed-session',
        ),
    ),
  );
  const start = async (name) => {
    await click(name);
    await click('Start verification');
  };
  return { click, wait, verify, page, calls, issues, start };
}

for (const [op, scope] of [['link'], ['relink'], ['relink', 'target_firm']]) {
  test(
    op +
      (scope ? ' within Target Firm' : '') +
      ' verifies both logins and reconciles a lost confirmation without replay',
    async (t) => {
      const { start, click, verify, wait, issues, calls, page } = await fixture(
        t,
        op,
        { lost: true, sessionScope: scope },
      );
      await start(op === 'link' ? 'Connect' : 'Restore');
      await verify();
      await click('Continue');
      await verify();
      await wait('a***@example.org');
      const final = op === 'link' ? 'Confirm connect' : 'Confirm restore';
      if (op === 'relink') {
        await wait(
          scope
            ? 'End all Target Firm sessions'
            : 'all apps in this Auth0 tenant',
        );
        assert.ok(await page.getByRole('button', { name: final }).isDisabled());
        await page.getByRole('checkbox').check();
      }
      const writes = () => calls.filter((c) => c.path.includes('/confirm'));
      assert.equal(writes().length, 0);
      await click(final);
      await wait(op === 'link' ? 'Login connected' : 'Login restored');
      assert.equal(writes().length, 1);
      assert.deepEqual(
        writes()[0].body,
        op === 'link'
          ? { intent: 'link' }
          : { intent: 'relink', sessionScope: scope ?? 'all_apps' },
      );
      assert.deepEqual(
        issues.filter((m) => !m.includes('ERR_FAILED')),
        [],
      );
    },
  );
}
test('primary and unlink send the exact challenge and current removal requires sign-in', async (t) => {
  for (const op of ['set_primary', 'unlink']) {
    const { start, verify, click, calls, issues, wait } = await fixture(t, op);
    await start(op === 'unlink' ? 'Remove' : 'Make primary');
    await verify();
    await click(op === 'unlink' ? 'Confirm remove' : 'Confirm make primary');
    await wait(
      op === 'unlink' ? 'Current login removed' : 'Primary login updated',
    );
    const write = calls.find((c) => c.proof);
    assert.equal(write.proof, 'request');
    assert.equal(write.method, op === 'unlink' ? 'DELETE' : 'PATCH');
    assert.equal(
      write.path,
      methods + (op === 'unlink' ? '/first' : '/second/set-primary'),
    );
    if (op === 'unlink')
      assert.equal(
        calls.find((c) => c.method === 'POST').body.proofIdentityId,
        'second',
      );
    assert.deepEqual(issues, []);
  }
});
test('prevents last-login removal and offers cancellation', async (t) => {
  const { start, page, click, wait, calls } = await fixture(t, 'link', {
    single: true,
  });
  assert.equal(await page.getByRole('button', { name: 'Remove' }).count(), 0);
  await start('Connect');
  await click('Cancel change');
  await wait('Change cancelled.');
  assert.equal(
    calls.filter((c) => c.method === 'DELETE' && c.path === challenge).length,
    1,
  );
});
test('restricts untested logins and rejects foreign authorization destinations', async (t) => {
  const { start, page, wait } = await fixture(t, 'link', {
    restricted: true,
    badOrigin: true,
  });
  assert.equal(
    await page.getByRole('button', { name: 'Make primary' }).count(),
    0,
  );
  await start('Connect');
  await wait('could not be verified');
  assert.equal(await page.getByRole('link').count(), 0);
});
for (const [options, message] of [
  [{ error: 401 }, 'Sign in again'],
  [{ error: 429 }, 'Too many attempts'],
  [{ override: { status: 'expired' } }, 'Verification expired'],
  [{ override: { status: 'failed' } }, 'Verification failed'],
  [{ override: { proofIdentityId: 'different' } }, 'could not be verified'],
]) {
  test('recovery without mutation for ' + message, async (t) => {
    const { start, click, wait, calls } = await fixture(t, 'link', options);
    await start('Connect');
    await click('Check status');
    await wait(message);
    assert.equal(calls.filter((c) => c.method !== 'GET').length, 1);
  });
}
