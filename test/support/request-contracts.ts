import { validateHandler } from '../../src/authorization/catalog/validate';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { SlaBatchPipe } from '../../src/interface/http/sla.requests';
import { RequestMethod, type Type } from '@nestjs/common';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import {
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { getMetadataStorage } from 'class-validator';
import assert from 'node:assert/strict';
import type { Harness } from './authenticated-test-app';

export function verifySchemas({ app }: Harness) {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('Contract checks').setVersion('1').build(),
  );
  const schemas = document.components!.schemas!;
  for (const [schema, field] of [
    ['CreatePolicyRequestDto', 'responseTime'],
    ['RecordMetricBatchDto', 'metrics'],
    ['UploadRequest', 'reviewRequested'],
    ['ToggleAutoRenewDto', 'autoRenew'],
  ]) {
    const entry = schemas[schema];
    assert.ok(
      entry && 'properties' in entry && entry.properties?.[field],
      schema + '.' + field,
    );
  }
}
export function verifyHttpContracts({ app, matches }: Harness) {
  const inventory = new Set<string>();
  const scanner = new MetadataScanner();
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype: C } of module.controllers.values()) {
      if (!C || C.name === 'PrometheusController') continue;
      for (const name of scanner.getAllMethodNames(C.prototype)) {
        const fn = C.prototype[name];
        const method = Reflect.getMetadata(METHOD_METADATA, fn) as
          | number
          | undefined;
        if (method === undefined) continue;
        const route =
          RequestMethod[method] +
          ' /' +
          [C, fn]
            .map((t) => Reflect.getMetadata(PATH_METADATA, t) as string)
            .map((s) => s.replace(/^\/+|\/+$/g, ''))
            .filter(Boolean)
            .join('/');
        assert.ok(!inventory.has(route), route);
        inventory.add(route);
        validateHandler(
          route,
          Reflect.getMetadata('roles', fn) ??
            Reflect.getMetadata('roles', C) ??
            [],
          Reflect.getMetadata('permissions', fn) ??
            Reflect.getMetadata('permissions', C) ??
            [],
        );
        const args: Record<
          string,
          {
            index: number;
            data?: string;
            pipes: (Type | { expectedType?: Type })[];
          }
        > = Reflect.getMetadata(ROUTE_ARGS_METADATA, C, name) ?? {};
        const types =
          Reflect.getMetadata('design:paramtypes', C.prototype, name) ?? [];
        for (const [k, a] of Object.entries(args)) {
          const kind = Number(k.split(':')[0]) as RouteParamtypes;
          if (kind !== RouteParamtypes.BODY && kind !== RouteParamtypes.QUERY)
            continue;
          const dto =
            a.pipes
              .map((p) =>
                typeof p === 'function' ? undefined : p.expectedType,
              )
              .find(Boolean) ?? types[a.index];
          const validators = getMetadataStorage().getTargetValidationMetadatas(
            dto,
            '',
            false,
            false,
          );
          if (
            C.name === 'PaymentsController' &&
            name === 'webhook' &&
            a.data === 'hmac'
          )
            continue; // signed raw request
          if (
            dto === Array &&
            C.name === 'SLAController' &&
            name === 'batchCheck'
          ) {
            assert.ok(a.pipes.includes(SlaBatchPipe), route);
            continue;
          }
          assert.ok(
            !a.data && validators.length,
            route + ' must have a validated request class',
          );
        }
      }
    }
  }
  const successful = new Set(
    matches
      .filter((m) => m.status >= 200 && m.status < 300)
      .map((m) => m.route),
  );
  const missing = [...inventory].filter((r) => !successful.has(r)).sort();
  console.log('NEST-02 HTTP contracts', {
    registered: inventory.size,
    successful: inventory.size - missing.length,
    requests: matches.length,
    missing,
  });
  assert.equal(inventory.size, 406);
  assert.deepEqual(missing, []);
  assert.ok(successful.has('GET /metrics'));
}
