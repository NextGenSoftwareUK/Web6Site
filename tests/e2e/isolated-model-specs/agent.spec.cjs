'use strict';

const { test, expect, expectWaitLayout } = require('../fixtures.cjs');
const { createAvatar, describeHttpFailure, signIn } = require('../isolated-fixtures.cjs');

test('runs the real memory tool and reads the saved item back from WEB6', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Agent Chat', exact: true }).click();

  const mode = page.getByLabel('Chat mode');
  await mode.selectOption('agent');
  await expect(page.getByLabel('Holonic Memory', { exact: false })).toBeChecked();
  await expect(page.getByLabel('Code sandbox tool', { exact: false })).not.toBeChecked();
  const input = page.getByRole('textbox', { name: 'Message your WEB6 agent' });
  const send = page.getByRole('button', { name: 'Send', exact: true });
  const reset = page.getByRole('button', { name: 'New conversation' });
  const stage = page.locator('#c-sbt');
  const endpoint = '/web6/v1/agent/run';
  const release = Promise.withResolvers();
  await page.route(url => url.pathname === endpoint, async route => {
    await release.promise;
    await route.fallback();
  });

  const memoryKey = 'fixture-favorite-fruit';
  const memoryValue = 'indigo-pineapple';
  await input.fill('Use the oasis_agent_memory_record tool now with name "' + memoryKey +
    '" and value "' + memoryValue + '". Once it succeeds, confirm that you saved it.');
  const result = page.waitForResponse(response => new URL(response.url()).pathname === endpoint, { timeout: 180000 });
  try {
    await send.click();
    await expect(stage).toContainText('Agent is working');
    await expect(send).toBeDisabled();
    await expect(send).toHaveAttribute('aria-busy', 'true');
    await expect(reset).toBeDisabled();
    await expect(mode).toBeDisabled();
    await expect(page.getByLabel('Request in progress')).toBeVisible();
    await expectWaitLayout(page.getByRole('complementary', { name: 'Request activity' }));
  } finally {
    release.resolve();
  }

  const receipt = await result;
  if (!receipt.ok()) expect(receipt.status(), await describeHttpFailure(receipt)).toBe(200);
  const json = await receipt.json();
  expect(json.isError).toBe(false);
  expect(json.result.status).toBe('completed');
  expect(json.result.availableTools).toContain('oasis_agent_memory_record');
  const toolResults = json.result.steps.flatMap(step => step.toolCalls ?? []);
  const memoryCalls = toolResults.filter(tool => tool.name === 'oasis_agent_memory_record');
  expect(memoryCalls.length, 'The real agent invoked the memory tool').toBeGreaterThan(0);
  expect(memoryCalls.some(tool => !tool.isError), 'At least one recorded memory-tool receipt succeeded').toBe(true);
  await expect(page.locator('#c-log .tool-detail')).toContainText('oasis_agent_memory_record');
  await expect(page.locator('#c-turns')).toHaveText('1');
  if (json.isWarning) await expect(stage).toHaveText('The answer is ready. Automatic memory or skill updates did not finish.');
  await expect(send).toBeEnabled();
  await expect(reset).toBeEnabled();
  await expect(mode).toBeEnabled();

  const memoryId = receipt.request().postDataJSON().memoryHolonId;
  expect(memoryId).toMatch(/^[a-f0-9-]{36}$/i);
  const readback = await fetch('http://127.0.0.1:18081/v1/holonic-memory/holons/' +
    memoryId + '/memory/search?q=' + encodeURIComponent(memoryValue), {
    headers: { Authorization: 'Bearer ' + avatar.jwt },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  expect(readback.status).toBe(200);
  const data = await readback.json();
  expect(data.result.some(({ item }) => item.fieldName === memoryKey && item.value === memoryValue)).toBe(true);
  expect(hostedAttempts).toEqual([]);
});
