const { test, expect } = require('../fixtures.cjs');

test('schedule history explains missing authentication and offers a read retry', async ({ page }) => {
  const apiRequests = [];
  page.on('request', request => {
    const host = new URL(request.url()).hostname;
    if (host === 'dev.api.web4.oasisomniverse.one' || host === 'dev.api.web6.oasisomniverse.one') {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Schedules' }).click();
  await page.getByRole('button', { name: 'My schedules' }).click();

  const note = page.locator('#s-list-note');
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(note).toContainText('Sign in with your OASIS avatar first');
  await expect(page.locator('#s-list')).toBeEmpty();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(note).toContainText('Sign in with your OASIS avatar first');
  await expect(retry).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test('invalid schedule fields stop submission and explain what to fix', async ({ page }) => {
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/schedules') {
      writes.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Schedules' }).click();
  const create = page.getByRole('button', { name: 'Create schedule', exact: true });
  const status = page.locator('#s-sbt');

  for (const invalid of [
    { field: '#s-name', value: '   ', valid: 'Morning check-in', message: 'Enter a schedule name' },
    { field: '#s-cron', value: '0 8 * *', valid: '0 8 * * *', message: 'Enter a five-field cron expression' },
    { field: '#s-prompt', value: '   ', valid: 'Write a check-in', message: 'Enter a prompt' },
    { field: '#s-grant', value: 'wrong', valid: 'e7eb755d-a3e0-407a-9e3e-058fddbb81cf', message: 'Enter a valid grant ID' },
    { field: '#s-binding', value: 'wrong', valid: '', message: 'Enter a valid linked chat binding ID' }
  ]) {
    const field = page.locator(invalid.field);
    await field.fill(invalid.value);
    await create.click();
    await expect(status).toContainText(invalid.message);
    await expect(create).toBeEnabled();
    await field.fill(invalid.valid);
  }
  expect(writes).toEqual([]);
});
