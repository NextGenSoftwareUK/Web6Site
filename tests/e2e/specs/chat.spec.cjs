const { test, expect } = require('../fixtures.cjs');

test('offers streamed chat and preserves the agent-specific controls', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  const chat = page.locator('#panel-chat');
  const mode = chat.getByLabel('Chat mode');
  await expect(mode).toHaveValue('stream');
  await expect(chat.getByLabel('Holonic Memory (recall + auto-curate)')).toBeHidden();
  await expect(chat.getByLabel('Model', { exact: true })).toBeVisible();

  await mode.selectOption('agent');
  await expect(chat.getByLabel('Holonic Memory (recall + auto-curate)')).toBeChecked();
  await expect(chat.getByLabel('Code sandbox tool (metered)')).toBeVisible();
  await chat.getByLabel('Holonic Memory (recall + auto-curate)').uncheck();
  await mode.selectOption('stream');
  await mode.selectOption('agent');
  await expect(chat.getByLabel('Holonic Memory (recall + auto-curate)')).not.toBeChecked();
});

test('streamed chat keeps multiline drafts and restores failed anonymous sends', async ({ page }) => {
  const apiRequests = [];
  page.on('request', request => {
    const { hostname } = new URL(request.url());
    if (hostname === 'dev.api.web4.oasisomniverse.one' || hostname === 'dev.api.web6.oasisomniverse.one') {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  const input = page.locator('#c-in');
  await input.fill('First line');
  await input.press('End');
  await input.press('Shift+Enter');
  await expect(input).toHaveValue('First line\n');
  await page.keyboard.insertText('A');
  await expect(input).toHaveValue('First line\nA');
  await input.press('Enter');

  await expect(page.locator('#c-sbt')).toContainText('Sign in with your OASIS avatar first');
  await expect(input).toHaveValue('First line\nA');
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.locator('#c-turns')).toHaveText('0');

  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('#c-log')).toContainText('New conversation');
  expect(apiRequests).toEqual([]);
});

test('Retry preserves a newer draft and refuses a turn after conversation reset', async ({ page }) => {
  const requests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      requests.push(request.url());
    }
  });
  await page.goto('/web6-sandbox.html');
  const input = page.locator('#c-in');
  await input.fill('Original turn');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();

  await input.fill('Keep this newer draft');
  page.once('dialog', dialog => dialog.accept());
  await retry.click();
  await expect(page.locator('#c-sbt')).toContainText('Sign in with your OASIS avatar first');
  await expect(input).toHaveValue('Keep this newer draft');

  await page.getByRole('button', { name: 'New conversation' }).click();
  page.once('dialog', dialog => dialog.accept());
  await retry.click();
  await expect(page.locator('#sandbox-wait-message')).toContainText('The previous turn is no longer available to retry');
  await expect(input).toHaveValue('Keep this newer draft');
  expect(requests).toEqual([]);
});
test('rejects malformed remote MCP settings before starting an agent run', async ({ page }) => {
  const backendCalls = [];
  page.on('request', request => {
    if (new URL(request.url()).hostname === 'dev.api.web6.oasisomniverse.one') backendCalls.push(request.method());
  });
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Agent Chat' }).click();
  await page.getByLabel('Chat mode').selectOption('agent');
  const server = page.getByLabel('Remote MCP server (optional)');
  const input = page.getByRole('textbox', { name: 'Message your WEB6 agent' });
  const send = page.getByRole('button', { name: 'Send', exact: true });
  const status = page.locator('#sandbox-wait-message');
  for (const [value, guidance] of [
    ['example=', 'Enter a remote MCP server in the form'],
    ['example=http://example.invalid/mcp', 'Use an HTTPS MCP URL'],
  ]) {
    await server.fill(value);
    await input.fill('Check the configured tool.');
    await send.click();
    await expect(status).toContainText(guidance);
    await expect(send).toBeEnabled();
  }
  expect(backendCalls).toEqual([]);
});
