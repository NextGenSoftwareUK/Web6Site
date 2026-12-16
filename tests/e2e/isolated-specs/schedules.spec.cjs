'use strict';

const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn, web4 } = require('../isolated-fixtures.cjs');

const { readSchedule } = require('../schedule-fixture.cjs');

test('creates a budgeted schedule and independently reads back its configuration and run history', async ({ page, expectedNetworkFailures }) => {
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Schedules', exact: true }).click();

  const stage = page.locator('#s-sbt[role=status]');
  const list = page.locator('#s-list');
  const historyStage = page.locator('#s-list-note');
  const showSchedules = page.getByRole('button', { name: 'My schedules' });
  await observePendingAction(page, '/web6/v1/schedules', showSchedules,
    () => expect(historyStage).toHaveText('Loading schedules…'));
  await expect(list).toContainText('No schedules yet.');

  await page.getByLabel('Schedule monthly USD budget').fill('0.5');
  await observePendingAction(page, '/web4/api/subscription/usage/grants',
    page.getByRole('button', { name: 'Create schedule grant' }),
    () => expect(stage).toHaveText('Creating a revocable WEB4 grant…'));
  await expect(stage).toContainText('Grant created with a $0.5 monthly budget.');
  const grantId = await page.locator('#s-grant').inputValue();
  expect(Boolean(grantId)).toBe(true);
  const grantResponse = await web4('/api/subscription/usage/grants', undefined, avatar.jwt);
  const grant = (grantResponse.result ?? grantResponse).find(item => item.grantId === grantId);
  expect(grant?.monthlyBudgetUsd).toBe(0.5);
  expect(grant?.endpoints).toEqual(['SCHEDULE /v1/schedules run']);

  const name = 'Track 10 disposable schedule';
  const cronExpression = '0 0 1 1 *';
  const timeZone = 'UTC';
  const prompt = 'Verify this schedule reads back without running.';
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Cron expression').fill(cronExpression);
  await page.getByLabel('Time zone').fill(timeZone);
  await page.getByLabel('Prompt', { exact: true }).fill(prompt);
  const receipt = await observePendingAction(page, '/web6/v1/schedules',
    page.getByRole('button', { name: 'Create schedule', exact: true }),
    () => expect(stage).toHaveText('Creating schedule…'), 201);
  const saved = (await receipt.json()).result;
  expect(saved.id).toMatch(/^[a-f0-9-]{36}$/i);
  expect(Date.parse(saved.nextRunAtUtc)).toBeGreaterThan(Date.now() + 60000);
  await expect(stage).toContainText('Scheduled "' + name + '"');
  await expect(list).toContainText(name);
  await expect(list).toContainText('No runs yet.');

  const path = '/v1/schedules/' + saved.id;
  const persisted = await readSchedule(path, avatar.jwt);
  expect(persisted).toMatchObject({ id: saved.id, name, cronExpression, timeZone, prompt, grantId });
  expect(await readSchedule(path + '/runs?limit=3', avatar.jwt)).toEqual([]);
  await observePendingAction(page, '/web6/v1/schedules', showSchedules,
    () => expect(historyStage).toHaveText('Loading schedules…'));
  await expect(historyStage).toHaveText('Schedules and recent runs loaded.');

  await readSchedule(path, avatar.jwt, 'DELETE');
  const remaining = await readSchedule('/v1/schedules', avatar.jwt);
  expect(remaining.some(schedule => schedule.id === saved.id)).toBe(false);

  const tokenInput = page.getByLabel('WEB4 session token');
  for (const path of ['/v1/schedules', '/v1/reasoning-network/agents', '/v1/models']) {
    expectedNetworkFailures.add('http://127.0.0.1:4176/web6' + path);
  }
  await tokenInput.fill('invalid-session-token');
  await tokenInput.press('Tab');
  await observePendingAction(page, '/web6/v1/schedules', showSchedules,
    () => expect(historyStage).toHaveText('Loading schedules…'), 401);
  await expect(page.locator('#sandbox-wait-message')).toContainText('Sign in with your OASIS avatar again');
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  await tokenInput.fill(avatar.jwt);
  await expect(retry).toBeHidden();
  await tokenInput.press('Tab');
  await observePendingAction(page, '/web6/v1/schedules', showSchedules,
    () => expect(historyStage).toHaveText('Loading schedules…'));
  await expect(list).toContainText('No schedules yet.');
  expect(hostedAttempts).toEqual([]);
});
