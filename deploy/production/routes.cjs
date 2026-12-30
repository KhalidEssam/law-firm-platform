// Discover actual handlers with the repository's isolated Nest test harness.
const assert = require('node:assert/strict');
const { RequestMethod } = require('@nestjs/common');
const { METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');
const { MetadataScanner, ModulesContainer } = require('@nestjs/core');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
exports.verifyClosed = async (base, config) => {
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.database, 'target_production');
  process.env.DATABASE_URL =
    'postgresql://postgres:' +
    config.password +
    '@127.0.0.1:' +
    config.port +
    '/target_production';
  const { startApp } = require('../../test/support/authenticated-test-app');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  const inventory = new Set();
  let fixture;
  try {
    fixture = await startApp(db);
    const scanner = new MetadataScanner();
    for (const mod of fixture.app.get(ModulesContainer).values()) {
      for (const { metatype: C } of mod.controllers.values()) {
        if (!C) continue;
        for (const name of scanner.getAllMethodNames(C.prototype)) {
          const fn = C.prototype[name];
          const method =
            RequestMethod[Reflect.getMetadata(METHOD_METADATA, fn)];
          if (!method) continue;
          const path =
            '/' +
            [C, fn]
              .map((t) =>
                Reflect.getMetadata(PATH_METADATA, t).replace(/^\/+|\/+$/g, ''),
              )
              .filter(Boolean)
              .join('/');
          inventory.add(method + ' ' + path);
        }
      }
    }
  } finally {
    await fixture?.close();
    await db.$disconnect();
  }
  assert.equal(inventory.size, 407);
  assert.ok(inventory.has('GET /metrics'));
  for (const item of inventory) {
    const [method, path] = item.split(' ');
    const response = await fetch(
      base + path.replace(/:[^/]+/g, '11111111-1111-4111-8111-111111111111'),
      {
        method,
        redirect: 'manual',
        headers: { 'X-Feature-Account-Login': 'true' },
      },
    );
    assert.equal(response.status, 404, item);
  }
  console.log(
    'All 406 application routes and metrics denied on the independent health listener',
  );
};
