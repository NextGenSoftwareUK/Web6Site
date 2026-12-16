'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const { stripVTControlCharacters } = require('node:util');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, grantIsolatedPlan, readIsolatedMongo, web4 } = require('../isolated-fixtures.cjs');

test('executes the complete published OpenServ npm example and verifies its settled receipt', async ({ page }) => {
  test.setTimeout(180000);
  expect(process.env.TRACK10_OPENSERV_TEST_PROVISIONED === '1', 'The isolated WEB6 fixture has an approved OpenServ test account').toBe(true);
  const avatar = await createAvatar();
  const expiry = grantIsolatedPlan(avatar.id, 'openserv-bronze');
  expect(Date.parse(expiry)).toBeGreaterThan(Date.now());
  const subscriptions = await web4('/api/subscription/subscriptions/me', undefined, avatar.jwt);
  const bronze = (subscriptions.result ?? subscriptions).find(s => s.planId === 'bronze');
  expect(bronze).toMatchObject({ status: 'active' });
  expect(bronze.stripeSubscriptionId ?? null).toBeNull();

  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const example = await page.locator('[data-npm-example="openserv"]').textContent();
  const isolated = example.replace('https://dev.api.web6.oasisomniverse.one', 'http://127.0.0.1:18081');
  expect(isolated).not.toContain('https://dev.api.web6.oasisomniverse.one');
  expect(isolated).toContain('web6.completion.complete');
  expect(isolated).toContain("Role: 'system'");
  expect(isolated).toContain("Model: 'gpt-5.4-nano'");
  expect(isolated).toContain('MaxTokens: 128');
  const network = process.env.TRACK10_OPENSERV_EGRESS_NETWORK;
  expect(network).toBe('web6-track10-openserv-egress');
  const docker = args => execFileSync('docker', args, { encoding: 'utf8', timeout: 15000 });
  docker(['network', 'connect', network, 'web6-track10-mongo']);
  let execution;
  try {
    execution = spawnSync(process.execPath, ['--input-type=module', '-'], {
      input: isolated,
      env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
      encoding: 'utf8',
      timeout: 120000,
    });
  } finally {
    docker(['network', 'disconnect', network, 'web6-track10-mongo']);
  }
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
