'use strict';

const { execFileSync } = require('node:child_process');
const { test, expect, expectWaitLayout, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, describeHttpFailure, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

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
  await expectResultLayout(page.locator('#c-log'));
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

test('runs a read-only tool from the real public Microsoft Learn MCP service', async ({ page }) => {
  test.setTimeout(350000);
  const network = process.env.TRACK10_MCP_EGRESS_NETWORK;
  expect(network).toBe('web6-track10-mcp-egress');
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Agent Chat', exact: true }).click();
  await page.getByLabel('Chat mode').selectOption('agent');
  await page.getByLabel('Model', { exact: true }).selectOption({ label: 'llama3.2 (Ollama)' });
  await page.getByRole('checkbox', { name: /Holonic Memory/ }).uncheck();
  const url = 'https://learn.microsoft.com/api/mcp';
  const toolName = 'mcp__learn__microsoft_docs_search';
  await page.getByLabel('Remote MCP server (optional)').fill('learn=' + url);
  await page.getByRole('textbox', { name: 'Message your WEB6 agent' }).fill(
    'Call ' + toolName + ' now with the search query "C# string interpolation language reference". Then give one link returned by that tool.');
  // Use the sandbox's full five-minute request deadline for a real public MCP tool.
  page.setDefaultTimeout(310000);

  const container = 'web6-track10-mongo';
  execFileSync('docker', ['network', 'connect', network, container], { timeout: 15000 });
  try {
    // Check the same WEB6 network namespace independently before the browser action.
    const probe = `
      const started = Date.now();
      fetch(process.argv[1], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
          protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'OASIS browser qualification', version: '1.0' }
        }}),
        signal: AbortSignal.timeout(20000)
      }).then(async response => {
        const body = await response.text();
        console.log(JSON.stringify({ status: response.status, protocolNegotiated: body.includes('protocolVersion'), elapsedMs: Date.now() - started }));
      }).catch(() => process.exitCode = 1);`;
    const provider = JSON.parse(execFileSync('docker', ['exec', 'web6-track10-web6', 'node', '-e', probe, url], {
      encoding: 'utf8', timeout: 25000,
    }));
    expect(provider).toMatchObject({ status: 200, protocolNegotiated: true });
    console.log('Real Microsoft Learn MCP initialized from WEB6 network in ' + provider.elapsedMs + ' ms.');
    const response = await observePendingAction(page, '/web6/v1/agent/run',
      page.getByRole('button', { name: 'Send', exact: true }),
      () => expect(page.locator('#c-sbt')).toContainText('Agent is working'));
    expect(response.request().postDataJSON().mcpServers).toEqual([{ name: 'learn', url }]);
    const { result, isError } = await response.json();
    expect(isError).toBe(false);
    expect(result.status).toBe('completed');
    expect(result.availableTools).toContain(toolName);
    const call = result.steps.flatMap(step => step.toolCalls ?? []).find(entry => entry.name === toolName);
    expect(call).toMatchObject({ executedBy: 'mcp', isError: false });
    expect(call.result).toMatch(/https:\/\/learn\.microsoft\.com\//i);
    await expect(page.locator('#c-log .tool-detail').filter({ hasText: toolName })).toContainText(call.result.slice(0, 100));
    expect(hostedAttempts).toEqual([]);
  } finally {
    execFileSync('docker', ['network', 'disconnect', network, container], { timeout: 15000 });
  }
});
