import { accessPermissions } from '../../prisma/access-permissions';
import {
  publicRoute,
  approvedPublicRoutes,
} from '../../src/auth/public-routes';
import { MetadataScanner } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import request from 'supertest';
import { type PrismaClient } from '@prisma/client';
import { IS_PUBLIC_KEY } from '../../src/auth/decorators/public.decorator';
import { LocalGrants } from '../../src/auth/decorators/local-grants.decorator';
import { ROLES_KEY } from '../../src/auth/roles.decorator';
import { PERMISSIONS_KEY } from '../../src/auth/permissions.decorator';
import { contracts } from './authorization-matrix';
import {
  fingerprint,
  missingMembershipGrants,
  type Actors,
} from './ownership-fixtures';
import type { Harness } from './authenticated-test-app';

type Verb = 'get' | 'post' | 'patch' | 'put' | 'delete';
export function verifyRegistration({ app }: Harness) {
  const publicHandlers: string[] = [];
  const scanner = new MetadataScanner();
  for (const module of app.get(ModulesContainer).values())
    for (const { metatype: controller } of module.controllers.values()) {
      if (!controller) continue;
      for (const key of scanner.getAllMethodNames(controller.prototype)) {
        const handler = controller.prototype[key];
        if (!Reflect.hasMetadata(METHOD_METADATA, handler)) continue;
        if (
          !(
            Reflect.getMetadata(IS_PUBLIC_KEY, handler) ??
            Reflect.getMetadata(IS_PUBLIC_KEY, controller)
          )
        )
          continue;
        const route = publicRoute(controller, handler);
        assert.ok(
          route,
          'Unapproved or conflicting public handler ' +
            controller.name +
            '.' +
            key,
        );
        publicHandlers.push(route);
      }
    }
  assert.deepEqual(publicHandlers.sort(), [...approvedPublicRoutes].sort());
  assert.equal(new Set(publicHandlers).size, 37);
  const prefixes = new Set(contracts.map((c) => c.route.split('/')[1]));
  assert.equal(prefixes.size, 7);
  const actual: string[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype: controller } of module.controllers.values()) {
      if (!controller) continue;
      const prefix = Reflect.getMetadata(PATH_METADATA, controller) as string;
      if (!prefixes.has(prefix)) continue;
      assert.equal(
        Reflect.getMetadata(LocalGrants.KEY, controller),
        true,
        prefix,
      );
      assert.ok(!Reflect.getMetadata(IS_PUBLIC_KEY, controller));
      for (const prop of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[prop];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as
          | number
          | undefined;
        if (method === undefined) continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string;
        const route =
          RequestMethod[method] +
          ' /' +
          prefix +
          (path === '/' ? '' : '/' + path);
        const contract = contracts.find((c) => c.route === route);
        assert.ok(contract, 'Unclassified route ' + route);
        assert.deepEqual(
          Reflect.getMetadata(ROLES_KEY, handler) ?? [],
          contract.roles,
          route,
        );
        assert.deepEqual(
          Reflect.getMetadata(PERMISSIONS_KEY, handler) ?? [],
          contract.permissions,
          route,
        );
        assert.equal(
          !!Reflect.getMetadata(IS_PUBLIC_KEY, handler),
          contract.scope === 'public',
          route,
        );
        actual.push(route);
      }
    }
  }
  assert.deepEqual(actual.sort(), contracts.map((c) => c.route).sort());
  assert.equal(new Set(actual).size, 185);
  const published = readFileSync(
    join(__dirname, '../../docs/AUTH_04_OWNERSHIP_MATRIX.md'),
    'utf8',
  )
    .split(/\r?\n/)
    .filter((line) => /^\| .(GET|POST|PUT|PATCH|DELETE) /.test(line));
  const expected = contracts.map(
    ({ route, scope, roles, permissions }) =>
      `| \`${route}\` | ${scope} | ${roles.join(', ') || '—'} | ${permissions.join(', ') || '—'} |`,
  );
  assert.deepEqual(
    published,
    expected,
    'Update the published ownership matrix with the reviewed contract',
  );
  assert.equal(contracts.filter((c) => c.scope === 'public').length, 4);
}

export function assertions(db: PrismaClient, h: Harness, a: Actors) {
  const { app, effects, matches } = h;
  const compared = new Set<string>();
  const byRoute = new Map(contracts.map((c) => [c.route, c]));
  async function http(
    who: string,
    verb: Verb,
    path: string,
    body?: object,
    status?: number,
  ) {
    const req = request(app.getHttpServer())[verb](path);
    if (who !== 'anonymous') {
      assert.ok(a.tokens[who], who);
      req.set('Authorization', a.tokens[who]);
    }
    const response = await (body ? req.send(body) : req);
    const message = [
      who,
      verb,
      path,
      response.status,
      JSON.stringify(response.body).slice(0, 360),
    ].join(' ');
    if (status !== undefined) assert.equal(response.status, status, message);
    else assert.ok(response.status >= 200 && response.status < 300, message);
    // Repeat the actual valid payload with a different identity. Verify a role
    // denial for staff operations and a resource denial for scoped lookups.
    const contract = byRoute.get(matches.at(-1)!.route);
    if (status === undefined && contract && !compared.has(contract.route)) {
      const { scope, route } = contract;
      if (contract.replayDenial) {
        compared.add(route);
        const worker = ['work', 'assigned', 'workerStaff'].includes(scope);
        const alt = worker
          ? route.includes('/support-tickets')
            ? 'unassignedAgent'
            : 'unassigned'
          : who === 'other'
            ? 'owner'
            : 'other';
        const effectsBefore = effects.length;
        const before = await fingerprint(db);
        await http(alt, verb, path, body, contract.replayDenial);
        assert.equal(effects.length, effectsBefore);
        assert.deepEqual(await fingerprint(db), before, route);
      }
    }
    return response.body;
  }
  async function unchanged(work: () => Promise<void>) {
    const before = await fingerprint(db),
      count = effects.length;
    await work();
    assert.equal(
      effects.length,
      count,
      'Unexpected notification or storage operation',
    );
    assert.deepEqual(
      await fingerprint(db),
      before,
      'Unexpected persistent side effects',
    );
  }
  async function denials() {
    const missing = new Set<string>();
    const placeholder = randomUUID();
    await unchanged(async () => {
      for (const c of contracts) {
        if (!c.authenticated) continue;
        const [method, template] = c.route.split(' '),
          verb = method.toLowerCase() as Verb;
        const path = template.replace(/:[A-Za-z]+/g, placeholder);
        for (const [who, status] of [
          ['anonymous', 401],
          ['suspended', 403],
          ['legacyNoRole', 403],
        ] as const) {
          await http(who, verb, path, undefined, status);
          assert.equal(matches.at(-1)?.route, c.route);
        }
        if (c.permissions.length) {
          await http('noGrants', verb, path, undefined, 403);
          for (const p of c.permissions) {
            if (
              !a.catalog.some((r) =>
                r.permissions.some((g) => g.permission.name === p),
              )
            ) {
              missing.add(p);
              await http('staff', verb, path, undefined, 403);
            }
          }
        }
      }
    });
    console.log('Missing route permissions before fixtures:', [...missing]);
    for (const name of missing)
      assert.ok(
        (missingMembershipGrants.includes(name) ||
          accessPermissions.some((p) => p.name === name)) &&
          process.argv.includes('--local-rollback'),
        'Review missing grant ' + name,
      );
  }
  function summary() {
    const success = new Set(
      matches
        .filter((m) => m.status >= 200 && m.status < 300)
        .map((m) => m.route),
    );
    const missing = contracts
      .filter((c) => !success.has(c.route))
      .map((c) => c.route);
    console.log({
      requests: matches.length,
      successfulRoutes: 185 - missing.length,
      compared: compared.size,
      missing,
    });
    const required = contracts.filter((c) => c.replayDenial !== undefined);
    assert.equal(required.length, 163);
    assert.deepEqual([...compared].sort(), required.map((c) => c.route).sort());
    assert.deepEqual(missing, []);
  }
  return {
    db,
    h,
    ...a,
    http,
    unchanged,
    denials,
    summary,
    get: (who: string, path: string, status?: number) =>
      http(who, 'get', path, undefined, status),
    post: (who: string, path: string, body: object = {}, status?: number) =>
      http(who, 'post', path, body, status),
    put: (who: string, path: string, body: object = {}, status?: number) =>
      http(who, 'put', path, body, status),
    patch: (who: string, path: string, body: object = {}, status?: number) =>
      http(who, 'patch', path, body, status),
    remove: (who: string, path: string, status?: number) =>
      http(who, 'delete', path, undefined, status),
  };
}
export type Checks = ReturnType<typeof assertions>;
