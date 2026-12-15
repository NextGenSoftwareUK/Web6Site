const { test, expect } = require('../fixtures.cjs');

test('requires a holon UUID, a memory value and an independent semantic query', async ({ page }) => {
  const apiRequests = [];
  page.on('request', request => {
    const { hostname } = new URL(request.url());
    if (hostname === 'dev.api.web4.oasisomniverse.one' || hostname === 'dev.api.web6.oasisomniverse.one') {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Memory Hierarchy' }).click();
  const holon = page.getByLabel('Holon ID (from tree above)');
  const message = page.locator('#mw-sbt');
  await holon.fill('not-a-holon');
  await page.getByRole('button', { name: 'Propagate Up' }).click();
  await expect(message).toContainText('Enter a valid holon UUID.');

  await holon.fill('fdf6057f-0371-42ab-9ff0-9cc118ca651b');
  await page.getByLabel('Retention').selectOption('Ephemeral');
  await expect(page.getByLabel('Retention')).toHaveValue('Ephemeral');
  await page.getByLabel('Memory Value').fill('');
  await page.getByRole('button', { name: 'Write Memory' }).click();
  await expect(message).toContainText('Enter a memory value.');

  await page.getByLabel('Memory Value').fill('The stored value has its own field.');
  await page.getByRole('button', { name: 'Semantic Search' }).click();
  await expect(message).toContainText('Enter a search query.');

  await page.getByLabel('Search query').fill('A separate query');
  await page.getByRole('button', { name: 'Semantic Search' }).click();
  await expect(message).toContainText('Sign in with your OASIS avatar first');

  for (const action of ['Load Earth Holon', 'Create User Holon']) {
    await page.getByRole('button', { name: action }).click();
    await expect(page.locator('#m-sbt')).toContainText('Sign in with your OASIS avatar first');
  }
  expect(apiRequests).toEqual([]);
});
