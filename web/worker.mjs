import app from './.open-next/worker.js';
export * from './.open-next/worker.js';
export { BlogLibrary } from './blog-worker.mjs';

const worker = {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname !== 'target-firm-web.khaledesam384.workers.dev') {
      return app.fetch(request, env, ctx);
    }

    // Transactions and sessions belong to the browser host that set the cookie.
    // Restart login instead of forwarding an old authorization code or POST body.
    if (
      !['GET', 'HEAD'].includes(request.method) ||
      url.pathname === '/auth/callback'
    ) {
      return Response.redirect('https://target-firm.rwaq.app/sign-in', 303);
    }
    url.hostname = 'target-firm.rwaq.app';
    url.protocol = 'https:';
    url.port = '';
    return Response.redirect(url.href, 308);
  },
};

export default worker;
