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
