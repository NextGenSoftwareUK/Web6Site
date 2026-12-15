const { test, expect } = require('../fixtures.cjs');

test('accepts FAHRN mode and task choices and checks inputs before API calls', async ({ page }) => {
  const devRequests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      devRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  const panel = page.locator('#panel-fahrn');
  await panel.getByLabel('Dispatch Mode').selectOption('parallel');
  await panel.getByLabel('Task Type').selectOption('architecture');
  await expect(panel.getByLabel('Dispatch Mode')).toHaveValue('parallel');
  await expect(panel.getByLabel('Task Type')).toHaveValue('architecture');

  await panel.getByLabel('Problem').fill('');
  await panel.getByRole('button', { name: 'Solve Now' }).click();
  await expect(panel.locator('#f-sbt')).toContainText('Enter a problem first.');
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();

  await panel.getByLabel('Problem').fill('Outline a safe schema migration.');
  await panel.getByRole('button', { name: 'Solve Now' }).click();
  await expect(panel.locator('#f-sbt')).toContainText('Sign in with your OASIS avatar first');
  await panel.getByRole('button', { name: 'Estimate Cost' }).click();
  await expect(panel.locator('#f-sbt')).toContainText('Sign in with your OASIS avatar first');

  for (const action of ['Load OpenServ Catalog', 'List Agents']) {
    await panel.getByRole('button', { name: action }).click();
    await expect(panel.locator('#f-ssbt')).toContainText('Sign in with your OASIS avatar first');
  }
  expect(devRequests).toEqual([]);
});
