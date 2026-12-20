'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn, web4 } = require('../isolated-fixtures.cjs');

test('links a chat through the real Telegram test server and displays the binding', async ({ page }) => {
  test.setTimeout(160000);
  const botToken = process.env.TRACK10_TELEGRAM_TEST_BOT_TOKEN;
  const webhookSecret = process.env.TRACK10_TELEGRAM_TEST_WEBHOOK_SECRET;
  const network = process.env.TRACK10_TELEGRAM_EGRESS_NETWORK;
  const expectedUser = Number(process.env.TRACK10_TELEGRAM_TEST_USER_ID);
  expect(Boolean(botToken && webhookSecret && process.env.TRACK10_TELEGRAM_TEST_SESSION)).toBe(true);
  expect(Number.isSafeInteger(expectedUser) && expectedUser > 0).toBe(true);
  expect(network).toBe('web6-track10-telegram-egress');

  async function botApi(method, fields = {}) {
    try {
      const response = await fetch('https://api.telegram.org/bot' + botToken + '/test/' + method, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error();
      const payload = await response.json();
      if (!payload.ok) throw new Error();
      return payload.result;
    } catch {
      throw new Error('Telegram test Bot API call failed: ' + method);
    }
  }

  const bot = await botApi('getMe');
  expect(bot.is_bot).toBe(true);
  const webhook = await botApi('getWebhookInfo');
  expect(webhook.url, 'Use a dedicated Telegram test bot for polling').toBe('');

  function testUser(action) {
    const result = spawnSync(process.env.TRACK10_TELEGRAM_PYTHON || 'python3',
      ['-B', path.join(__dirname, '..', 'telegram-test-client.py')], {
        input: JSON.stringify({ botId: bot.id, botUsername: bot.username, ...action }),
        encoding: 'utf8',
        timeout: 20000,
      });
    expect(result.status, 'Telegram Test DC2 user action ' + action.action).toBe(0);
    return JSON.parse(result.stdout);
  }

  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Channels', exact: true }).click();
  const stage = page.locator('#ch-sbt');
  const grantResponse = await observePendingAction(page, '/web4/api/subscription/usage/grants',
    page.getByRole('button', { name: 'Create grant', exact: true }),
    () => expect(stage).toHaveText('Creating a revocable WEB4 grant…'));
  const grant = await grantResponse.json();
  const grantId = grant.grantId ?? grant.result?.grantId;
  expect(grantId).toMatch(/^[0-9a-f-]{36}$/i);
  let sent;
  let command;
  let bindingId;
  try {
    await page.locator('#ch-channel').selectOption('telegram');
    const codeResponse = await observePendingAction(page, '/web6/v1/channels/link-codes',
      page.getByRole('button', { name: 'Generate link code', exact: true }),
      () => expect(stage).toHaveText('Creating a one-time link code…'));
    const { result: link } = await codeResponse.json();
    expect(link.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(link.channel).toBe('telegram');
    expect(Date.parse(link.expiresUtc)).toBeGreaterThan(Date.now());
    const commandText = page.locator('#ch-code');
    await expect(commandText).toHaveText('link ' + link.code);
    command = await commandText.textContent();

    const previous = await botApi('getUpdates', { allowed_updates: ['message'] });
    let offset = previous.length ? previous.at(-1).update_id + 1 : 0;
    sent = testUser({ action: 'send', message: command });
    let update;
    await expect.poll(async () => {
      const updates = await botApi('getUpdates', { offset, timeout: 7, allowed_updates: ['message'] });
      if (updates.length) offset = updates.at(-1).update_id + 1;
      update = updates.find(item => item.message?.from?.id === expectedUser && item.message.text === command);
      return Boolean(update);
    }, { timeout: 30000 }).toBe(true);

    const container = 'web6-track10-mongo';
    execFileSync('docker', ['network', 'connect', network, container], { timeout: 15000 });
    try {
      // Forward the exact event returned by Telegram to the isolated ingress.
      const delivered = await fetch('http://127.0.0.1:18081/v1/channels/webhooks/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': webhookSecret },
        body: JSON.stringify(update),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      expect(delivered.status).toBe(200);
      expect(await delivered.json()).toEqual([expect.objectContaining({ status: 'linked' })]);
    } finally {
      execFileSync('docker', ['network', 'disconnect', network, container], { timeout: 15000 });
    }

    // The webhook result proves server-side dispatch. Read the actual reply at the test user.
    await expect.poll(() => testUser({ action: 'confirm', messageId: sent.id, message: command }).received,
      { timeout: 25000 }).toBe(true);
    await botApi('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });

    const listed = await observePendingAction(page, '/web6/v1/channels/bindings',
      page.getByRole('button', { name: 'My linked chats', exact: true }),
      () => expect(stage).toHaveText('Loading linked chats…'));
    const { result } = await listed.json();
    const binding = result.find(item => item.externalUserId === String(expectedUser));
    expect(binding).toMatchObject({ channel: 'telegram', avatarId: avatar.id, grantId });
    bindingId = binding.bindingId;
    await expect(page.locator('#ch-list')).toContainText(bindingId);
    await expect(page.locator('#ch-list')).toContainText(String(expectedUser));
    await expectResultLayout(page.locator('#ch-list'));
    expect(hostedAttempts).toEqual([]);
  } finally {
    try {
      if (bindingId) {
        const removed = await fetch('http://127.0.0.1:18081/v1/channels/bindings/' + bindingId, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer ' + avatar.jwt },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
        expect(removed.ok).toBe(true);
        expect((await removed.json()).result).toBe(true);
      }
    } finally {
      try {
        await web4('/api/subscription/usage/grants/' + grantId + '/revoke', {}, avatar.jwt);
      } finally {
        if (sent?.id) expect(testUser({ action: 'cleanup', messageId: sent.id, message: command }).cleaned).toBe(true);
      }
    }
  }
});
