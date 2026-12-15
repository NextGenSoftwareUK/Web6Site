'use strict';

const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, registerAgent, signIn } = require('../isolated-fixtures.cjs');

test('reads the OpenServ catalogue and agent registry and estimates FAHRN cost', async ({ page }) => {
  const avatar = await createAvatar();
  const agentName = 'track10-fahrn-' + randomUUID();
  const taskType = 'mathematics';
  const agentId = await registerAgent(avatar, agentName, { [taskType]: 0.99 });
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();

  const status = page.locator('#f-ssbt');
  const catalogue = await observePendingAction(
    page, '/web6/v1/openserv/models', page.getByRole('button', { name: 'Load OpenServ Catalog' }),
    () => expect(status).toHaveText('Loading OpenServ model catalogue…'));
  const models = await catalogue.json();
  expect(models.length).toBeGreaterThan(0);
  await expect(status).toHaveText(models.length + ' OpenServ models available.');
  await expect(page.locator('#alist .am').first()).toHaveText(models[0].id);

  const registry = await observePendingAction(
    page, '/web6/v1/reasoning-network/agents', page.getByRole('button', { name: 'List Agents' }),
    () => expect(status).toHaveText('Loading agent registry…'));
  const { result: agents } = await registry.json();
  expect(agents).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: agentId, agentName, categoryScores: { [taskType]: 0.99 } }),
  ]));
  await expect(page.locator('#alist .ai')).toHaveCount(agents.length);
  const agentRow = page.locator('#alist .ai').filter({ hasText: agentName });
  await expect(agentRow.locator('.an')).toHaveText(agentName);
  await expect(agentRow.locator('.am')).toHaveText('llama3.2 · mathematics');

  await page.getByLabel('Dispatch Mode').selectOption('serial');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const dispatchStatus = page.locator('#f-sbt');
  const estimate = await observePendingAction(
    page, '/web6/v1/fahrn/budget-estimate', page.getByRole('button', { name: 'Estimate Cost' }),
    () => expect(dispatchStatus).toHaveText('Fetching budget estimate (dry-run, no agents called)…'));
  expect(await estimate.json()).toMatchObject({
    taskType, modeAssumed: 'serial', agentCount: 3, estimatedTotalTokens: 2000, estimatedCostUsd: 0.015,
  });
  await expect(dispatchStatus).toContainText('2000 tokens');
  await expect(page.locator('#f-estimate')).toBeVisible();

  expect(hostedAttempts).toEqual([]);
});

test('solves a serial FAHRN task and settles the actual provider tokens', async ({ page }) => {
  test.setTimeout(195000);
  page.setDefaultTimeout(150000);
  const avatar = await createAvatar();
  const taskType = 'mathematics';
  await registerAgent(avatar, 'track10-fahrn-' + randomUUID(), { [taskType]: 0.99 });
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  await page.getByLabel('Dispatch Mode').selectOption('serial');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const problem = 'What is 18 plus 7? Give the numeric answer and briefly explain the arithmetic.';
  await page.getByLabel('Problem').fill(problem);

  const solve = await observePendingAction(
    page, '/web6/v1/fahrn/solve', page.getByRole('button', { name: 'Solve Now' }),
    () => expect(page.locator('#f-sbt')).toContainText('mode=serial'));
  expect(solve.request().postDataJSON()).toMatchObject({ problem, taskType, mode: 'serial' });
  const { result } = await solve.json();
  expect(result.taskTypeClassified).toBe(taskType);
  expect(result.providers.map(provider => provider.toLowerCase())).toContain('ollama');
  expect(result.agentsUsed).toHaveLength(1);
  expect(result.totalTokensUsed).toBeGreaterThan(0);
  expect(result.answer).toMatch(/\b25\b/);
  await expect(page.locator('#f-out')).toHaveText(result.answer);
  await expect(page.locator('#f-trace')).toContainText(result.agentsUsed[0]);

  await expect.poll(() => {
    const filter = { UserId: avatar.id, Endpoint: '/v1/fahrn/solve', MeterCategory: 'ai.tokens' };
    const query = 'const rows=db.getSiblingDB("OASISAPI_DEV").getCollection("subscription_usage_events").find('
      + JSON.stringify(filter) + ').toArray();'
      + 'print(JSON.stringify(rows.map(row => ({ status: String(row.Status).toLowerCase(), '
      + 'units: Number(row.Units), hasReceipt: Boolean(row.ProviderRequestId) }))));';
    return JSON.parse(execFileSync('docker', ['exec', 'web6-track10-mongo', 'mongosh', '--quiet', '--eval', query], { encoding: 'utf8' }));
  }, { timeout: 20000 }).toEqual([{ status: 'settled', units: result.totalTokensUsed, hasReceipt: true }]);
  expect(hostedAttempts).toEqual([]);
});
