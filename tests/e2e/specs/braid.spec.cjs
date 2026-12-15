const { test, expect } = require('../fixtures.cjs');

test('requires authentication for graph lookup and solve and clears results on task change', async ({ page }) => {
  const requests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      requests.push(request.url());
    }
  });
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'BRAID', exact: true }).click();
  const panel = page.locator('#panel-braid');
  const task = panel.getByLabel('Task Type');
  const status = panel.getByRole('status');
  await task.selectOption('mathematics');
  await panel.getByRole('button', { name: /Fetch Graph/ }).click();
  await expect(status).toContainText('Sign in with your OASIS avatar first');
  await expect(panel.locator('#b-met')).toBeHidden();
  await expect(panel.locator('#b-mmd')).toBeHidden();

  await task.selectOption('writing');
  await expect(status).toBeHidden();
  await panel.getByRole('button', { name: /Solve with BRAID/ }).click();
  await expect(status).toContainText('Sign in with your OASIS avatar first');
  await expect(panel.locator('#b-out')).toBeHidden();
  await expect(panel.locator('#b-solve-metrics')).toBeHidden();
  expect(requests).toEqual([]);
});
