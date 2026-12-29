import 'server-only';
import { catalog } from './catalog';
// An unconfigured Worker serves the public fallback without a loopback request.
export function publicCatalog() {
  return catalog(
    process.env.API_ORIGIN ??
      (process.env.DISABLE_LOCAL_API_FALLBACK === 'true'
        ? ''
        : 'http://127.0.0.1:3000'),
    (input, init) => globalThis.fetch(input, init),
  );
}
