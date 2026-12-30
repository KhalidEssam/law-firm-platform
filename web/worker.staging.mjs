import app from './.open-next/worker.js';
export * from './.open-next/worker.js';

const staging = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const sessions =
      env.TARGET_SESSION_MODE === 'isolated' &&
      env.PUBLIC_CATALOG_PREVIEW === 'false' &&
      /^[A-Za-z0-9_-]{43,128}$/.test(env.SESSION_BFF_KEY ?? '');
    if (
      url.origin !== env.APP_BASE_URL ||
      env.APP_BASE_URL !== 'https://target-firm-staging.rwaq.app' ||
      env.API_ORIGIN !== 'https://api-staging.rwaq.app' ||
      env.AUTH0_MODE !== 'disabled' ||
      (env.PUBLIC_CATALOG_PREVIEW !== 'true' && !sessions)
    ) {
      return new Response(null, { status: 503 });
    }
    if (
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
    const response = await app.fetch(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Cache-Control', 'private, no-store');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};

export default staging;
