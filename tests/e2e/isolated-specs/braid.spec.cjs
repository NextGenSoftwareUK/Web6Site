'use strict';

const { randomUUID } = require('node:crypto');
const { Web6Client } = require('@oasisomniverse/web6-api');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

const taskType = 'mathematics';
const graphPath = '/v1/holonic-braid/graph/' + taskType;

async function saveGraph(token, diagram) {
  const response = await fetch('http://127.0.0.1:18081' + graphPath, {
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

test('reads the shared published BRAID graph and clears it when the task changes', async ({ page, expectedNetworkFailures }) => {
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
  expectedNetworkFailures.add('http://127.0.0.1:4176' + completionPath);
  const rejected = await observePendingAction(page, completionPath,
    panel.getByRole('button', { name: /Solve with BRAID/ }),
    () => expect(stage).toContainText('Requesting a WEB6 completion with the BRAID graph enabled'), 400);
  expect(rejected.request().postDataJSON().RequiredBraidGraph).toEqual({
    graphId: first.id, version: first.version, taskType,
  });
  const failure = await rejected.json();
  expect(failure.isError).toBe(true);
  expect(failure.message).toContain('No OpenAI model in the catalogue is admitted by your plan.');
  await expect(stage).toContainText('No OpenAI model in the catalogue is admitted by your plan.');
  await expect(panel.locator('#b-out')).toBeHidden();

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
