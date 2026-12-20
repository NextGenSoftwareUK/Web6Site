'use strict';

const { spawnSync } = require('node:child_process');
const { test, expect, expectWaitLayout, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, describeHttpFailure, signIn } = require('../isolated-fixtures.cjs');

test('streams a real reply, restores the controls, and starts a fresh conversation', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Agent Chat', exact: true }).click();
  await page.getByLabel('Model', { exact: true }).selectOption({ label: 'llama3.2 (Ollama)' });

  const input = page.getByRole('textbox', { name: 'Message your WEB6 agent' });
  const send = page.getByRole('button', { name: 'Send', exact: true });
  const reset = page.getByRole('button', { name: 'New conversation' });
  const mode = page.getByLabel('Chat mode');
  const stage = page.locator('#c-sbt');
  const spinner = page.getByLabel('Request in progress');
  const streamPath = '/web6/v1/complete/stream';
  const release = Promise.withResolvers();
  await page.route(url => url.pathname === streamPath, async route => {
    await release.promise;
    await route.fallback();
  });
  await stage.evaluate(element => {
    element.observedStages = [];
    new MutationObserver(() => element.observedStages.push(element.textContent))
      .observe(element, { childList: true, characterData: true, subtree: true });
  });

  await input.fill('Say hello in one short sentence.');
  await input.press('End');
  await input.press('Shift+Enter');
  await expect(input).toHaveValue('Say hello in one short sentence.\n');
  await expect(stage).toBeHidden();
  await input.pressSequentially('Keep it brief.');
  const streamed = page.waitForResponse(response => new URL(response.url()).pathname === streamPath, { timeout: 180000 });
  try {
    await input.press('Enter');
    await expect(stage).toHaveText('Connecting to WEB6 for a streamed reply…');
    await expect(spinner).toBeVisible();
    await expectWaitLayout(page.getByRole('complementary', { name: 'Request activity' }));
    await expect(send).toBeDisabled();
    await expect(mode).toBeDisabled();
    await expect(reset).toBeDisabled();
    await expect(send).toHaveAttribute('aria-busy', 'true');
  } finally {
    release.resolve();
  }

  const response = await streamed;
  if (!response.ok()) {
    const reason = await describeHttpFailure(response);
    expect(response.status(), 'Streaming request returned ' + reason).toBe(200);
  }
  expect(await response.headerValue('content-type')).toContain('text/event-stream');
  expect(response.request().postDataJSON()).toMatchObject({
    Provider: 'Ollama', Model: 'llama3.2',
    Messages: [{ role: 'user', content: 'Say hello in one short sentence.\nKeep it brief.' }],
  });
  expect(response.request().postDataJSON().Tools).toEqual([]);
  await expect(stage).toHaveText(/^Done · Ollama\/llama3\.2 · \d+ output tokens$/i, { timeout: 175000 });
  expect(await stage.evaluate(element => element.observedStages)).toContain('Receiving the streamed reply…');
  const text = await response.text();
  const chunks = text.split('\n\n').filter(frame => frame.startsWith('data: ')).map(frame => JSON.parse(frame.slice(6)));
  const reply = chunks.map(chunk => chunk.Delta ?? '').join('');
  expect(reply.trim()).not.toBe('');
  expect(chunks.at(-1)).toMatchObject({ Done: true, Model: 'llama3.2' });
  await expect(page.locator('#c-log .msg.agent')).toHaveText(reply.trim());
  await expectResultLayout(page.locator('#c-log'));
  await expect(page.locator('#c-turns')).toHaveText('1');
  await expect(spinner).toBeHidden();
  await expect(send).toBeEnabled();
  await expect(mode).toBeEnabled();
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(page.locator('#c-log')).toContainText('New conversation.');
  await expect(page.locator('#c-log .msg.agent')).toHaveCount(0);
  await expect(page.locator('#c-turns')).toHaveText('0');
  expect(hostedAttempts).toEqual([]);
});

test('executes the published SSE example against the offline model', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const source = await page.locator('[data-npm-example="stream"]').textContent();
  const isolated = source.replace('https://dev.api.web6.oasisomniverse.one/v1/complete/stream',
    'http://127.0.0.1:18081/v1/complete/stream');
  expect(isolated).not.toContain('https://dev.api.web6.oasisomniverse.one');
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: isolated,
    env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
    encoding: 'utf8',
    timeout: 170000,
  });
  expect(result.error?.code).toBeUndefined();
  const httpFailure = /WEB6 streaming completion: HTTP (\d{3})/.exec(result.stderr ?? '');
  const streamEndedEarly = (result.stderr ?? '').includes('WEB6 closed the stream before the final event.');
  const reason = httpFailure ? 'HTTP ' + httpFailure[1] : streamEndedEarly ? 'final event missing' : 'no recognized protocol error';
  expect(result.status, 'Published SSE example exits successfully (' + reason + ')').toBe(0);
  expect(result.stdout.trim().length).toBeGreaterThan(0);
});
