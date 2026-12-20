'use strict';

const { randomUUID } = require('node:crypto');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn, web4 } = require('../isolated-fixtures.cjs');

test('creates and reads back a Channels grant, reports an unavailable adapter, and lists linked chats', async ({ page, expectedNetworkFailures }) => {
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Channels', exact: true }).click();

  const stage = page.locator('#ch-sbt');
  await page.getByLabel('Channel monthly USD budget').fill('0.25');
  await observePendingAction(page, '/web4/api/subscription/usage/grants',
    page.getByRole('button', { name: 'Create grant', exact: true }),
    () => expect(stage).toHaveText('Creating a revocable WEB4 grant…'));
  await expect(stage).toContainText('Grant created with a $0.25 monthly budget.');
  await expectResultLayout(page.locator('#ch-sb'));
  const grantId = await page.getByLabel('Channel grant ID').inputValue();
  expect(Boolean(grantId)).toBe(true);
  const response = await web4('/api/subscription/usage/grants', undefined, avatar.jwt);
  const grants = response.result ?? response;
  const grant = grants.find(item => item.grantId === grantId);
  expect(grant?.monthlyBudgetUsd).toBe(0.25);
  expect(grant?.endpoints).toEqual(['CHANNEL /v1/channels message']);

  const channel = page.locator('#ch-channel');
  await channel.selectOption('telegram');
  const codePath = '/web6/v1/channels/link-codes';
  expectedNetworkFailures.add('http://127.0.0.1:4176' + codePath);
  await observePendingAction(page, codePath,
    page.getByRole('button', { name: 'Generate link code', exact: true }),
    () => expect(stage).toHaveText('Creating a one-time link code…'), 400);
  await expect(stage).toContainText('Telegram requires');
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  const retried = page.waitForResponse(result => new URL(result.url()).pathname === codePath);
  const confirmed = page.waitForEvent('dialog').then(async dialog => {
    expect(dialog.type()).toBe('confirm');
    await dialog.accept();
  });
  await Promise.all([retry.click(), confirmed]);
  expect((await retried).status()).toBe(400);
  await expect(stage).toContainText('Telegram requires');
  const grantField = page.getByLabel('Channel grant ID');
  const generate = page.getByRole('button', { name: 'Generate link code', exact: true });
  for (const [id, label] of [
    ['whatsapp', 'WhatsApp'], ['slack', 'Slack'], ['discord', 'Discord'], ['signal', 'Signal'], ['email', 'Email'],
  ]) {
    await channel.selectOption(id);
    const unavailable = await observePendingAction(page, codePath, generate,
      () => expect(stage).toHaveText('Creating a one-time link code…'), 400);
    expect(unavailable.request().postDataJSON()).toEqual({ channel: id, grantId });
    expect((await unavailable.json()).isError).toBe(true);
    await expect(stage).toContainText(label + ' requires');
    await expect(page.locator('#ch-code-row')).toBeHidden();
    await expect(retry).toBeVisible();
  }
  await channel.selectOption('discord');
  await grantField.fill(randomUUID());
  const missingGrant = await observePendingAction(page, codePath, generate,
    () => expect(stage).toHaveText('Creating a one-time link code…'), 403);
  expect((await missingGrant.json()).errorCode).toBe('GRANT_NOT_FOUND');
  await expect(stage).toContainText('The channel grant was not found for this avatar.');

  const revokedGrant = await web4('/api/subscription/usage/grants/' + grantId + '/revoke', {}, avatar.jwt);
  expect(revokedGrant.revokedAtUtc ?? revokedGrant.result?.revokedAtUtc).toBeTruthy();
  await grantField.fill(grantId);
  const denied = await observePendingAction(page, codePath, generate,
    () => expect(stage).toHaveText('Creating a one-time link code…'), 403);
  expect((await denied.json()).errorCode).toBe('GRANT_REVOKED');
  await expect(stage).toContainText('The channel grant was revoked.');
  await expect(page.locator('#ch-code-row')).toBeHidden();

  await observePendingAction(page, '/web6/v1/channels/bindings',
    page.getByRole('button', { name: 'My linked chats', exact: true }),
    () => expect(stage).toHaveText('Loading linked chats…'));
  const list = page.locator('#ch-list');
  await expect(list).toContainText('No linked chats yet.');

  const token = page.getByLabel('WEB4 session token');
  const bindingsPath = '/web6/v1/channels/bindings';
  const showBindings = page.getByRole('button', { name: 'My linked chats', exact: true });
  const grantPath = '/web4/api/subscription/usage/grants';
  for (const path of [grantPath, bindingsPath, '/web6/v1/models', '/web6/v1/reasoning-network/agents']) {
    expectedNetworkFailures.add('http://127.0.0.1:4176' + path);
  }
  async function switchWhilePending(endpoint, button, progress) {
    await token.fill('invalid-session-token');
    await token.press('Tab');
    await observePendingAction(page, endpoint, button, async () => {
      await expect(stage).toHaveText(progress);
      await token.fill(avatar.jwt);
      await token.press('Tab');
    }, 401);
    await expect(page.locator('#ch-sb')).toBeHidden();
    await expect(retry).toBeHidden();
  }
  await switchWhilePending(grantPath, page.getByRole('button', { name: 'Create grant', exact: true }),
    'Creating a revocable WEB4 grant…');
  await expect(grantField).toHaveValue('');
  const afterDenied = await web4('/api/subscription/usage/grants', undefined, avatar.jwt);
  expect((afterDenied.result ?? afterDenied).map(item => item.grantId)).toEqual([grantId]);

  await switchWhilePending(bindingsPath, showBindings, 'Loading linked chats…');
  await expect(list).toBeEmpty();
  await observePendingAction(page, bindingsPath, showBindings,
    () => expect(stage).toHaveText('Loading linked chats…'));
  await expect(list).toContainText('No linked chats yet.');
  expect(hostedAttempts).toEqual([]);
});
