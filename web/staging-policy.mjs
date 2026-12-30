import { releasePolicy, accountPage } from './account-policy.mjs';
// Keep the generated OpenNext entry out of the policy tests.
export function stagingWorker(app) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      let accounts;
      try {
        accounts = releasePolicy(env);
      } catch {
        return new Response(null, { status: 503 });
      }
      const mode = env.TARGET_DEPLOYMENT_MODE ?? 'public-preview';
      const onboarding = env.TARGET_ONBOARDING_MODE ?? 'disabled';
      const workspace = env.TARGET_CUSTOMER_MODE ?? 'disabled';
      const submissions = env.TARGET_CUSTOMER_SUBMISSIONS ?? 'disabled';
      const legalPage =
        submissions === 'local' &&
        request.method === 'GET' &&
        !url.search &&
        /^\/session\/(services|(opinions|calls|cases|consultations)\/new|opinions\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/(edit|submit))$/.test(
          url.pathname,
        );
      const mutations = env.TARGET_CUSTOMER_MUTATIONS ?? 'disabled';
      const sessions =
        mode === 'local-isolated' &&
        env.TARGET_SESSION_MODE === 'isolated' &&
        env.PUBLIC_CATALOG_PREVIEW === 'false' &&
        env.SESSION_API_ORIGIN === 'https://sessions-staging.rwaq.app' &&
        typeof env.SESSION_MTLS?.fetch === 'function' &&
        /^[A-Za-z0-9_-]{43,128}$/.test(env.SESSION_BFF_KEY ?? '');
      if (
        !['disabled', 'local'].includes(submissions) ||
        (submissions === 'local' && mutations !== 'local') ||
        !['disabled', 'local'].includes(mutations) ||
        (mutations === 'local' && workspace !== 'read-only') ||
        (!sessions && mode !== 'public-preview') ||
        !['disabled', 'read-only'].includes(workspace) ||
        (workspace === 'read-only' && (!sessions || onboarding !== 'local')) ||
        !['disabled', 'local'].includes(onboarding) ||
        (!sessions &&
          (onboarding !== 'disabled' ||
            env.SESSION_BFF_KEY ||
            env.SESSION_MTLS)) ||
        url.origin !== env.APP_BASE_URL ||
        env.APP_BASE_URL !== 'https://target-firm-staging.rwaq.app' ||
        env.API_ORIGIN !== 'https://api-staging.rwaq.app' ||
        env.AUTH0_MODE !== 'disabled' ||
        (env.PUBLIC_CATALOG_PREVIEW !== 'true' && !sessions) ||
        (env.PUBLIC_CATALOG_PREVIEW === 'true' &&
          !!env.TARGET_SESSION_MODE &&
          env.TARGET_SESSION_MODE !== 'disabled')
      ) {
        return new Response(null, { status: 503 });
      }
      if (accounts) {
        if (
          url.pathname === '/session/language' &&
          request.method === 'POST' &&
          !url.search &&
          request.headers.get('origin') === url.origin
        ) {
          const locale = /(?:^|;\s*)locale=ar(?:;|$)/.test(
            request.headers.get('cookie') ?? '',
          )
            ? 'en'
            : 'ar';
          return new Response(null, {
            status: 303,
            headers: {
              location: url.origin + '/',
              'cache-control': 'private, no-store',
              'set-cookie':
                'locale=' +
                locale +
                '; Secure; SameSite=Lax; HttpOnly; Path=/; Max-Age=31536000',
            },
          });
        }
        if (
          request.headers.has('next-action') ||
          !accountPage(accounts, request.method, url)
        )
          return new Response(null, {
            status: 404,
            headers: { 'cache-control': 'private, no-store' },
          });
      }
      if (
        (/^\/session\/(change|recovery)(\/|$)/i.test(url.pathname) &&
          (mutations !== 'local' ||
            !(
              (request.method === 'POST' &&
                url.pathname === '/session/change' &&
                !url.search) ||
              (request.method === 'GET' &&
                /^\/session\/recovery\/[a-f0-9-]{36}$/.test(url.pathname))
            ))) ||
        /^\/customer(\/|$)/i.test(url.pathname) ||
        (/^\/session\/(billing|notifications|documents|tickets)(\/|$)/i.test(
          url.pathname,
        ) &&
          !(
            url.pathname === '/session/tickets' &&
            sessions &&
            workspace !== 'read-only'
          ) &&
          (workspace !== 'read-only' ||
            request.method !== 'GET' ||
            !/^\/session\/(billing|(documents|notifications|tickets|billing\/(invoices|refunds|transactions|disputes))(\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?)$/.test(
              url.pathname,
            ))) ||
        (/^\/session\/(services|dashboard|profile|membership|quotas|consultations|opinions|calls|cases)(\/|$)/i.test(
          url.pathname,
        ) &&
          (workspace !== 'read-only' ||
            request.method !== 'GET' ||
            (!legalPage &&
              !/^\/session\/(dashboard|profile|membership|quotas|(consultations|opinions|calls|cases)(\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?)$/.test(
                url.pathname,
              )))) ||
        (!sessions && /^\/session(\/|$)/i.test(url.pathname)) ||
        /^\/(auth|account|onboarding|portal|admin|work|support|sign-out)(\/|$)/i.test(
          url.pathname,
        )
      ) {
        return new Response(null, {
          status: 404,
          headers: { 'X-Robots-Tag': 'noindex, nofollow' },
        });
      }
      if (sessions) {
        const ip = request.headers.get('cf-connecting-ip');
        if (!ip || !/^[a-fA-F0-9.:]{2,45}$/.test(ip))
          return new Response(null, { status: 503 });
        const encoder = new TextEncoder();
        const secret = await crypto.subtle.importKey(
          'raw',
          encoder.encode(env.SESSION_BFF_KEY),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign'],
        );
        const signature = await crypto.subtle.sign(
          'HMAC',
          secret,
          encoder.encode('session-rate:' + ip),
        );
        const clean = new Headers(request.headers);
        for (const h of [
          'authorization',
          'x-session-bff',
          'x-onboarding-binding',
          'x-forwarded-for',
          'x-real-ip',
          'forwarded',
          'x-request-id',
          'x-correlation-id',
          'referer',
        ])
          clean.delete(h);
        clean.set(
          'x-session-client',
          Array.from(new Uint8Array(signature), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join(''),
        );
        request = new Request(request, { headers: clean });
      }
      const response = await app.fetch(request, env, ctx);
      const headers = new Headers(response.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      headers.set('Cache-Control', 'private, no-store');
      // A no-referrer document makes browsers send Origin: null on form
      // POSTs. Keep the exact Origin check and suppress cross-site referrers.
      // Any HTML entry page can navigate to the controls via Next.js links.
      if (
        sessions &&
        request.method === 'GET' &&
        response.status === 200 &&
        headers.get('content-type')?.startsWith('text/html') &&
        url.pathname !== '/session/callback'
      )
        headers.set('Referrer-Policy', 'same-origin');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    },
  };
}
