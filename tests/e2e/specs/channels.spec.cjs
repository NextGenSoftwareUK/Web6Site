const { test, expect } = require('../fixtures.cjs');

test('keeps channel and schedule budgets independent', async ({ page }) => {
  const requests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      requests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Channels' }).click();
  const channelBudget = page.getByLabel('Channel monthly USD budget');
  await channelBudget.fill('0');
  await page.getByRole('button', { name: 'Create grant', exact: true }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Enter a positive monthly budget');

  await page.getByRole('tab', { name: 'Schedules' }).click();
  const scheduleBudget = page.getByLabel('Schedule monthly USD budget');
  await expect(scheduleBudget).toHaveValue('5');
  await page.getByRole('button', { name: 'Create schedule grant' }).click();
  await expect(page.locator('#s-sbt')).toContainText('Sign in with your OASIS avatar first');

  await scheduleBudget.fill('0');
  await page.getByRole('tab', { name: 'Channels' }).click();
  await channelBudget.fill('9.25');
  await page.getByRole('button', { name: 'Create grant', exact: true }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Sign in with your OASIS avatar first');
  expect(requests).toEqual([]);
});

test('requires a grant and authentication before showing channel results', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Channels' }).click();
  const channel = page.getByLabel('2 — Channel', { exact: true });
  await channel.selectOption('discord');

  await page.getByRole('button', { name: 'Generate link code' }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Create or paste a channel grant first');
  await expect(page.locator('#ch-code-row')).toBeHidden();
  const grant = page.getByLabel('Channel grant ID');
  await grant.fill('not-a-grant');
  await page.getByRole('button', { name: 'Generate link code' }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Enter the channel grant ID as a UUID');
  await expect(page.locator('#ch-code-row')).toBeHidden();
  await grant.fill('cd8b9511-4b1e-4886-a353-f3089d3196a4');
  await page.getByRole('button', { name: 'Generate link code' }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Sign in with your OASIS avatar first');
  await channel.selectOption('signal');
  await expect(page.locator('#ch-sbt')).toBeHidden();

  await page.getByRole('button', { name: 'My linked chats' }).click();
  await expect(page.locator('#ch-sbt')).toContainText('Sign in with your OASIS avatar first');
  await expect(page.locator('#ch-list')).toBeEmpty();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
});
