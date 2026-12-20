'use strict';

const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');
const { readSchedule } = require('../schedule-fixture.cjs');

test('executes a due schedule through the worker and shows its settled run', async ({ page }) => {
  test.setTimeout(180000);
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Schedules', exact: true }).click();

  const stage = page.locator('#s-sbt[role=status]');
  const name = 'Track 10 due schedule';
  await page.getByLabel('Schedule monthly USD budget').fill('0.5');
  await observePendingAction(page, '/web4/api/subscription/usage/grants',
    page.getByRole('button', { name: 'Create schedule grant' }),
    () => expect(stage).toHaveText('Creating a revocable WEB4 grant…'));

  // Allow time for the form to submit and keep the next occurrence a year away.
  const due = new Date(Math.ceil((Date.now() + 15000) / 60000) * 60000);
  const cron = [due.getUTCMinutes(), due.getUTCHours(), due.getUTCDate(), due.getUTCMonth() + 1, '*'].join(' ');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Cron expression').fill(cron);
  await page.getByLabel('Time zone').fill('UTC');
  await page.getByLabel('Prompt', { exact: true }).fill('Reply with only the word amber. Use lowercase and no punctuation.');
  const receipt = await observePendingAction(page, '/web6/v1/schedules',
    page.getByRole('button', { name: 'Create schedule', exact: true }),
    () => expect(stage).toHaveText('Creating schedule…'), 201);
  const saved = (await receipt.json()).result;
  const path = '/v1/schedules/' + saved.id;

  try {
    expect(Date.parse(saved.nextRunAtUtc)).toBe(due.getTime());
    let history;
    await expect.poll(async () => {
      history = await readSchedule(path + '/runs?limit=3', avatar.jwt);
      return history.length;
    }, { timeout: 140000, intervals: [1000, 2000, 4000] }).toBe(1);

    const [run] = history;
    expect(run).toMatchObject({ status: 'succeeded', deliveryStatus: 'none', output: 'amber' });
    expect(run.providerCalls).toBeGreaterThan(0);
    expect(Date.parse(run.dueAtUtc)).toBe(due.getTime());
    expect(Date.parse(run.completedAtUtc)).toBeGreaterThanOrEqual(due.getTime());
    expect(run.operationId).toBeTruthy();
    expect(run.settlement).toBe('settled');
    const persisted = await readSchedule(path, avatar.jwt);
    expect(persisted.status).toBe('active');
    expect(Date.parse(persisted.nextRunAtUtc)).toBeGreaterThan(due.getTime());

    await observePendingAction(page, '/web6/v1/schedules', page.getByRole('button', { name: 'My schedules' }),
      () => expect(page.locator('#s-list-note')).toHaveText('Loading schedules…'));
    const row = page.locator('#s-list .row-item').filter({ hasText: name });
    await expect(row).toContainText('Recent runs:');
    const entry = row.getByRole('listitem');
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText('succeeded');
    await expectResultLayout(row);
    await expect(entry.getByText('amber', { exact: true })).toBeVisible();
    expect(hostedAttempts).toEqual([]);
  } finally {
    await readSchedule(path, avatar.jwt, 'DELETE');
  }
});
