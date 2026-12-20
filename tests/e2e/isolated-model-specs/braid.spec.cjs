'use strict';

const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Web6Client } = require('@oasisomniverse/web6-api');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

const taskType = 'mathematics';
const graphPath = '/v1/holonic-braid/graph/' + taskType;

async function saveGraph(token, diagram, type = taskType) {
  const response = await fetch('http://127.0.0.1:18081/v1/holonic-braid/graph/' + type, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({ mermaidDiagram: diagram, generatedByModel: 'Track 10 reasoning fixture' }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const receipt = await response.json();
  expect(response.status, receipt.message).toBe(200);
  expect(receipt.isError).toBe(false);
  return receipt.result;
}

test('solves with the exact published BRAID graph on the offline model', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  const initialDiagram = 'graph TD\n  A[Read numbers] --> B[Multiply]';
  const existing = await fetch('http://127.0.0.1:18081' + graphPath, {
    headers: { Authorization: 'Bearer ' + avatar.jwt },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  expect([200, 404]).toContain(existing.status);
  const first = existing.status === 404
    ? await saveGraph(avatar.jwt, initialDiagram)
    : (await existing.json()).result;
  const sdk = new Web6Client({ baseUrl: 'http://127.0.0.1:18081', persistSession: false });
  sdk.setToken(avatar.jwt);
  const stored = await sdk.holonicBraid.getGraph({ taskType });
  expect(stored.isError).toBe(false);
  expect(stored.result).toMatchObject({
    id: first.id,
    version: first.version,
    mermaidDiagram: initialDiagram,
  });

  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'BRAID', exact: true }).click();
  const panel = page.locator('#panel-braid');
  const stage = panel.locator('#b-sbt');
  await panel.getByLabel('Task Type').selectOption(taskType);
  await observePendingAction(page, '/web6' + graphPath, panel.getByRole('button', { name: /Fetch Graph/ }),
    () => expect(stage).toHaveText('Fetching the mathematics reasoning graph…'));
  await expect(stage).toHaveText('Graph loaded for mathematics.');
  await expect(panel.locator('#bm-v')).toHaveText(String(first.version));
  await expect(panel.locator('#b-mmd')).toContainText('Multiply');

  const completionPath = '/web6/v1/complete';
  const completion = page.waitForResponse(result => new URL(result.url()).pathname === completionPath, { timeout: 180000 });
  await panel.getByRole('button', { name: /Solve with BRAID/ }).click();
  const receipt = await completion;
  const payload = await receipt.json();
  const detail = String(payload.message ?? payload.error ?? '').slice(0, 180);
  expect(receipt.status(), detail).toBe(200);
  expect(payload.isError).toBe(false);
  expect(payload.result.provider.toLowerCase()).toBe('ollama');
  expect(payload.result.fromCache).toBe(false);
  expect(payload.result.appliedBraidGraph).toEqual({
    graphId: first.id, version: first.version, taskType,
  });
  expect(payload.result.content).toMatch(/126/);
  await expect(panel.locator('#b-out')).toContainText('126');
  await expectResultLayout(panel.locator('#b-mmd'));
  await expectResultLayout(panel.locator('#b-out'));

  await panel.getByLabel('Task Type').selectOption('writing');
  await expect(panel.locator('#b-mmd')).toBeHidden();
  await expect(panel.locator('#b-met')).toBeHidden();
  let solveRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/web6/v1/complete') solveRequests++;
  });
  await panel.getByRole('button', { name: /Solve with BRAID/ }).click();
  await expect(stage).toContainText('Fetch a reasoning graph for this task type before solving.');
  expect(solveRequests).toBe(0);
  await expect(panel.locator('#b-out')).toBeHidden();
  await expect(panel.locator('#b-solve-metrics')).toBeHidden();
  expect(hostedAttempts).toEqual([]);
});

test('executes the published BRAID completion example against the offline model', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  await saveGraph(avatar.jwt, 'graph TD\n  A[List backup requirements] --> B[Explain the impact of quiet hours]', 'general');
  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const source = await page.locator('[data-npm-example="completion"]').textContent();
  const isolated = source.replace("baseUrl: 'https://dev.api.web6.oasisomniverse.one'",
    "baseUrl: 'http://127.0.0.1:18081'");
  expect(isolated).not.toContain('https://dev.api.web6.oasisomniverse.one');
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: isolated,
    env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
    encoding: 'utf8',
    timeout: 170000,
  });
  expect(result.error?.code).toBeUndefined();
  expect(result.status, 'Published npm example exits successfully').toBe(0);
  expect(result.stdout).toMatch(/via ollama\/llama3\.2/i);
});
