// Offline drift checks only. Never load deployment secrets or contact a control plane.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const live = 'origin/web/target-firm';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
function parse(text) {
  const result = ts.parseConfigFileTextToJson('wrangler.jsonc', text);
  if (result.error) throw new Error('Invalid Worker manifest');
  return result.config;
}

export function inspect(prod, stage) {
  const issues = [];
  function check(worker, name, host, entry, expected) {
    const variables = worker.vars ?? {};
    if (
      worker.name !== name ||
      worker.main !== entry ||
      worker.routes?.length !== 1 ||
      worker.routes[0].pattern !== host ||
      worker.routes[0].custom_domain !== true ||
      worker.preview_urls !== false ||
      worker.services?.length !== 1 ||
      worker.services[0].binding !== 'WORKER_SELF_REFERENCE' ||
      worker.services[0].service !== name ||
      worker.assets?.binding !== 'ASSETS'
    )
      issues.push(name + ' routing or bindings changed');
    if (
      Object.keys(variables).length !== Object.keys(expected).length ||
      Object.entries(expected).some(
        ([key, value]) => variables[key] !== value,
      ) ||
      worker.mtls_certificates?.length ||
      worker.env
    )
      issues.push(name + ' environment changed');
  }
  check(prod, 'target-firm-web', 'target-firm.rwaq.app', 'worker.mjs', {
    DISABLE_LOCAL_API_FALLBACK: 'true',
  });
  check(
    stage,
    'target-firm-web-staging',
    'target-firm-staging.rwaq.app',
    'worker.staging.mjs',
    {
      APP_BASE_URL: 'https://target-firm-staging.rwaq.app',
      API_ORIGIN: 'https://api-staging.rwaq.app',
      DISABLE_LOCAL_API_FALLBACK: 'true',
      PUBLIC_CATALOG_PREVIEW: 'true',
      AUTH0_MODE: 'disabled',
      LOGIN_METHODS_ENABLED: 'false',
      MOBILE_VERIFICATION_ENABLED: 'false',
    },
  );
  if (
    prod.keep_vars !== true ||
    prod.workers_dev !== true ||
    prod.durable_objects?.bindings?.length !== 1 ||
    prod.durable_objects.bindings[0].name !== 'BLOG' ||
    prod.durable_objects.bindings[0].class_name !== 'BlogLibrary' ||
    !prod.migrations?.some(
      (m) =>
        m.tag === 'blog-v1' && m.new_sqlite_classes?.includes('BlogLibrary'),
    )
  )
    issues.push(
      'Review production variable retention, alternate host and blog persistence',
    );
  if (stage.workers_dev !== false || stage.durable_objects?.bindings?.length)
    issues.push('Review preview isolation');
  return issues;
}

export function manifests(web) {
  return [
    parse(git('show', live + ':web/wrangler.jsonc')),
    parse(readFileSync(join(web, 'wrangler.staging.jsonc'), 'utf8')),
  ];
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  if (process.argv.length !== 3)
    throw new Error('Expected the path to the phase-7ab web directory');
  const web = resolve(process.argv[2]);
  const issues = inspect(...manifests(web));
  const head = git('-C', web, 'rev-parse', 'HEAD');
  const [productionOnly, integrationOnly] = git(
    'rev-list',
    '--left-right',
    '--count',
    live + '...' + head,
  )
    .split(/\s+/)
    .map(Number);
  console.log(
    JSON.stringify(
      {
        scope: 'Offline manifests and local Git refs only',
        production: git('rev-parse', '--short', live),
        integration: head.slice(0, 7),
        productionOnly,
        integrationOnly,
        issues,
        hostedVerification: 'pending',
        releaseApproved: false,
      },
      null,
      2,
    ),
  );
  if (issues.length) process.exitCode = 1;
}
