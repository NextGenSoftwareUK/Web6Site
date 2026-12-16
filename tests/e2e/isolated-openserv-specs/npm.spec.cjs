'use strict';

const { spawnSync } = require('node:child_process');
const { stripVTControlCharacters } = require('node:util');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, readIsolatedMongo, web4 } = require('../isolated-fixtures.cjs');

test('executes the complete published OpenServ npm example and verifies its settled receipt', async ({ page }) => {
  test.setTimeout(180000);
  expect(process.env.TRACK10_OPENSERV_TEST_PROVISIONED === '1', 'The isolated WEB6 fixture has an approved OpenServ test account').toBe(true);
  const administrator = process.env.TRACK10_WEB4_SUBSCRIPTION_ADMIN_JWT;
  expect(Boolean(administrator), 'The isolated WEB4 subscription administrator is configured').toBe(true);

  const avatar = await createAvatar();
  const grant = await web4('/api/subscription/admin/plan-grant', {
    userId: avatar.id,
    planId: 'bronze',
    reason: 'Track 10 disposable OpenServ test account',
    expiresAtUtc: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  }, administrator);
  expect(grant.result).toMatchObject({ userId: avatar.id, planId: 'bronze', status: 'active' });
  expect(grant.result.stripeSubscriptionId ?? null).toBeNull();

  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const example = await page.locator('[data-npm-example="openserv"]').textContent();
  const isolated = example.replace('https://dev.api.web6.oasisomniverse.one', 'http://127.0.0.1:18081');
  expect(isolated).not.toContain('https://dev.api.web6.oasisomniverse.one');
  expect(isolated).toContain('web6.completion.complete');
  const execution = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: isolated,
    env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
    encoding: 'utf8',
    timeout: 120000,
  });
  expect(execution.error?.code).toBeUndefined();
  expect(execution.status, 'The complete published OpenServ snippet exits successfully').toBe(0);
  const answer = stripVTControlCharacters(execution.stdout).trim().split(/\r?\n/).at(-1);
  expect(Boolean(answer && answer !== ']' && answer !== 'undefined')).toBe(true);

  const filter = { UserId: avatar.id, ConsumingService: 'WEB6', MeterCategory: 'ai.tokens' };
  const query = 'const rows=fixture.getCollection("subscription_usage_events").find(' + JSON.stringify(filter) + ').toArray();'
    + 'print(JSON.stringify(rows.map(row => ({provider: String(row.Provider).toLowerCase(),'
    + 'settled: String(row.Status).toLowerCase() === "settled", receipt: Boolean(row.ProviderRequestId), units: Number(row.Units)}))));';
  const usage = JSON.parse(readIsolatedMongo(query));
  expect(usage).toHaveLength(1);
  expect(usage[0]).toMatchObject({ provider: 'openserv', settled: true, receipt: true });
  expect(usage[0].units).toBeGreaterThan(0);
});
