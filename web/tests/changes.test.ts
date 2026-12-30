import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csrf, parseSubmission, status } from '../lib/auth/changes';
const key = 'abcd1234-1234-4123-8123-123456789abc',
  target = 'abcd1234-1234-4123-8123-123456789ab1';
const secret = 'application key',
  token = 'tf1_' + 'a'.repeat(43);
const proof = csrf(secret, token, key, 'edit', target, '0');
const form = {
  proof,
  key,
  op: 'edit',
  stage: 'submit',
  target,
  rev: '0',
  subject: 'Billing question',
  description: 'Please check my invoice amount.',
};
test('service requests reject billing and timing fields, bind revisions and separate confirmation', () => {
  for (const stage of ['start', 'confirm']) {
    const params = new URLSearchParams({
      key,
      op: 'submit',
      target,
      rev: '2',
      stage,
      proof: csrf(secret, token, key, 'submit', target, '2', stage),
    });
    const command = parseSubmission(params, secret, token);
    assert.equal(command.method, 'POST');
    assert.equal(
      command.path,
      stage === 'start' ? 'changes/start' : 'opinions/' + target + '/submit',
    );
    params.set('rev', '3');
    assert.throws(() => parseSubmission(params, secret, token));
  }
  const params = new URLSearchParams({
    key,
    op: 'call',
    stage: 'submit',
    proof: csrf(secret, token, key, 'call'),
    purpose: 'Please call me back',
    confirm: 'yes',
  });
  assert.equal(parseSubmission(params, secret, token).path, 'calls');
  for (const field of [
    'actualDuration',
    'units',
    'owner',
    'charge',
    'serviceId',
    'scheduledAt',
  ]) {
    params.append(field, '1');
    assert.throws(() => parseSubmission(params, secret, token));
    params.delete(field);
  }
  params.delete('confirm');
  assert.throws(() => parseSubmission(params, secret, token));
});
test('session, resource, version, stage and key are bound to the form', () => {
  const params = new URLSearchParams(form);
  const result = parseSubmission(params, secret, token);
  assert.equal(result.path, 'tickets/' + target);
  assert.equal(result.method, 'PATCH');
  assert.throws(() => parseSubmission(params, secret, token + 'x'));
  for (const change of [
    { op: 'create' },
    { target: key },
    { key: target },
    { rev: '2' },
    { owner: key },
    { proof: '' },
    { stage: 'confirm' },
  ])
    assert.throws(() =>
      parseSubmission(
        new URLSearchParams({ ...form, ...change } as Record<string, string>),
        secret,
        token,
      ),
    );
  params.append('subject', 'Another subject');
  assert.throws(() => parseSubmission(params, secret, token));
});
test('a name change starts verification and only a separate confirmation writes', () => {
  for (const stage of ['start', 'confirm']) {
    const result = parseSubmission(
      new URLSearchParams({
        key,
        op: 'name',
        rev: '2',
        stage,
        proof: csrf(secret, token, key, 'name', '', '2', stage),
        fullName: 'A Customer',
      }),
      secret,
      token,
    );
    assert.equal(result.path, stage === 'start' ? 'changes/start' : 'profile');
    assert.equal(result.method, stage === 'start' ? 'POST' : 'PATCH');
  }
});
test('recovery refuses arbitrary paths, untrusted result fields and disabled requests', async () => {
  let count = 0;
  const cfg = {
    key: secret,
    client: 'a',
    workspace: true,
    mutations: true,
    binding: {
      fetch: async () => {
        count++;
        return Response.json({
          state: 'done',
          action: 'edit',
          id: target,
          private: 'private',
        });
      },
    },
  };
  assert.equal(await status({ cfg, token }, '../profile'), 404);
  assert.equal(
    await status({ cfg: { ...cfg, mutations: false }, token }, key),
    503,
  );
  assert.equal(await status({ cfg, token }, key), 503);
  assert.equal(count, 1);
});
