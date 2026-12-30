import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { simulation, paceNavigation, site } from './session-edge.mjs';

export async function submissionJourney({ a, b, open, step }) {
  simulation.person = 'pilot';
  const main = a.locator('main'),
    form = (op) => main.locator('form[data-change="' + op + '"]');
  const page = (path) => open(a, '/session/' + path);
  const fill = async (op, fields) => {
    for (const [name, value] of Object.entries(fields))
      await form(op)
        .locator('[name=' + name + ']')
        .fill(value);
  };
  const capture = (op) =>
    form(op).evaluate((f) => new URLSearchParams(new FormData(f)).toString());
  const send = (body) =>
    a.evaluate(async (body) => {
      const r = await fetch('/session/change', {
        method: 'POST',
        body: new URLSearchParams(body),
      });
      return new URL(r.url).searchParams.get('error');
    }, body);
  const click = async (op, verify = false) => {
    await paceNavigation();
    await form(op).locator('button').click();
    await expect(a).toHaveURL(/\/session\/recovery\//);
    await expect(main).toContainText(
      verify ? 'Identity verified' : 'Your change was saved.',
    );
  };
  const description =
    'The synthetic client wants the following agreement reviewed. '.repeat(2);
  step('7I-E eligibility and last consultation');
  await open(b, '/session/consultations/new');
  await expect(b.locator('main form')).toHaveCount(0);
  await a.context().addCookies([{ name: 'locale', value: 'ar', url: site }]);
  await page('services');
  await expect(main).toContainText('طلب استشارة');
  await a.context().addCookies([{ name: 'locale', value: 'en', url: site }]);
  const prepare = async () => {
    await page('consultations/new');
    await fill('consult', {
      subject: 'Private pilot consultation',
      description,
    });
    await form('consult').locator('[name=confirm]').check();
    return capture('consult');
  };
  const first = await prepare(),
    second = await prepare();
  assert.notEqual(first, second);
  const attempts = await Promise.all([send(first), send(second)]);
  assert.equal(attempts.filter((v) => v === null).length, 1);
  assert.ok(attempts.includes('409'));
  const winner = attempts[0] === null ? first : second;
  assert.equal(await send(winner), null);
  assert.equal(await send(winner.replace('Private', 'Changed')), '409');
  await page('consultations/new');
  await expect(form('consult')).toHaveCount(0);
  step('7I-E opinion draft revision and approval');
  await page('opinions/new');
  await fill('draft', {
    subject: 'Private pilot opinion',
    country: 'Egypt',
    legalQuestion: description,
    relevantFacts: description,
    backgroundContext: description,
  });
  await click('draft');
  const detail = await main
    .locator('a[href^="/session/opinions/"]')
    .getAttribute('href');
  await open(a, detail);
  await expect(main).toContainText('Private pilot opinion');
  await open(a, detail + '/edit');
  await fill('revise', { subject: 'Updated pilot opinion' });
  await click('revise');
  await open(a, detail + '/submit');
  await expect(main).toContainText('Updated pilot opinion');
  await click('submit', true);
  await click('submit');
  await open(a, detail + '/edit');
  await expect(form('revise')).toHaveCount(0);
  step('7I-E litigation and lost call receipt');
  await page('cases/new');
  await fill('litigation', { title: 'Private pilot case', description });
  await click('litigation', true);
  await expect(main).toContainText('Private pilot case');
  await click('litigation');
  await page('calls/new');
  await fill('call', { purpose: 'Please discuss the new agreement by phone.' });
  await form('call').locator('[name=confirm]').check();
  simulation.drop = 'POST /customer/calls';
  await click('call');
  assert.equal(simulation.drop, null);
}
