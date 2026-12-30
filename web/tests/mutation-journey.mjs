import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { site, simulation, change, paceNavigation } from './session-edge.mjs';
export async function mutationJourney({ a, b, open, step }) {
  const main = b.locator('main'),
    form = (op) => main.locator('form[data-change="' + op + '"]');
  const click = async (op) => {
    await paceNavigation();
    await form(op).locator('button').click();
    await expect(b).toHaveURL(/\/session\/recovery\//);
  };
  const saved = async (op) => {
    await click(op);
    await expect(main).toContainText('Your change was saved.');
  };
  const page = (path) => open(b, '/session/' + path);
  step('7I-D Arabic form and stale writes');
  await page('profile');
  await expect(form('profile')).toContainText('حفظ البيانات');
  await b.context().addCookies([{ name: 'locale', value: 'en', url: site }]);
  await page('profile');
  const capture = (op) =>
    form(op).evaluate((f) => new URLSearchParams(new FormData(f)).toString());
  const send = async (body) =>
    b.evaluate(async (body) => {
      const r = await fetch('/session/change', {
        method: 'POST',
        body: new URLSearchParams(body),
      });
      return new URL(r.url).searchParams.get('error');
    }, body);
  const stale = await capture('profile');
  await form('profile').locator('[name=city]').fill('Giza');
  await saved('profile');
  assert.equal(await send(stale), '409');
  await page('profile');
  await expect(main).toContainText('Giza');
  await change('pauseWrites');
  assert.equal(await send(await capture('profile')), '403');
  await page('profile');
  await expect(form('profile')).toHaveCount(0);
  await change('allowWrites');
  step('7I-D step up and recovery');
  const start = async (person = 'second') => {
    simulation.person = person;
    await page('profile');
    await form('name').locator('[name=fullName]').fill('Reviewed Customer');
    await click('name');
  };
  await start('pilot');
  await expect(form('name')).toHaveCount(0);
  await expect(main).toContainText('Access denied');
  await start();
  await click('cancel');
  await expect(main).toContainText('cancelled');
  await start();
  await change('expireApproval');
  await click('name');
  await expect(form('name')).toHaveCount(0);
  await start();
  await expect(main).toContainText('Reviewed Customer');
  const changed = (await capture('name')).replace(
    'Reviewed+Customer',
    'Different+Customer',
  );
  assert.equal(await send(changed), '409');
  await saved('name');
  const receipt = new URL(b.url()).pathname;
  await open(a, receipt);
  await expect(a.locator('main')).not.toContainText('Your change was saved.');
  await page('profile');
  await expect(main).toContainText('Reviewed Customer');
  step('7I-D recipient updates');
  await page('notifications');
  const link = await main
    .locator('a[href^="/session/notifications/"]')
    .first()
    .getAttribute('href');
  await open(b, link);
  await saved('read');
  await open(b, link);
  await saved('unread');
  await page('notifications');
  await saved('readAll');
  await page('notifications');
  await expect(main).toContainText('Unread · 0');
  step('7I-D concurrent creation and lost response');
  await page('tickets');
  await form('create')
    .locator('[name=subject]')
    .fill('Initial customer question');
  await form('create')
    .locator('[name=description]')
    .fill('Please review the details of my account.');
  const create = await capture('create');
  simulation.drop = 'POST /customer/tickets';
  const errors = await Promise.all([send(create), send(create)]);
  assert.deepEqual(errors, [null, null]);
  const key = new URLSearchParams(create).get('key');
  await page('recovery/' + key);
  await expect(main).toContainText('Your change was saved.');
  const ticket = await main
    .locator('a[href^="/session/tickets/"]')
    .first()
    .getAttribute('href');
  await open(b, ticket);
  await form('edit').locator('[name=subject]').fill('Edited customer question');
  await saved('edit');
  await change('resolveSecond');
  await open(b, ticket);
  await click('reopen');
  await saved('reopen');
  await open(b, ticket);
  await expect(form('edit')).toBeVisible();
  await b.context().addCookies([{ name: 'locale', value: 'ar', url: site }]);
  return key;
}
// A committed receipt remains visible to its owner after a fresh session.
export async function verifyReceipt({ b, key, open, login, action }) {
  await open(b);
  await action(b, 'current').click();
  await login(b, 'second');
  await open(b, '/session/recovery/' + key);
  await expect(b.locator('main')).toContainText('تم حفظ التغيير');
  console.log('7I seven mutations and recovery passed');
}
