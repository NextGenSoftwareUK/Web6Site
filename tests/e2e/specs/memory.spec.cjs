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
  const retention = page.getByLabel('Retention');
  for (const policy of ['Session', 'Ephemeral', 'Persistent']) {
    await retention.selectOption(policy);
    await expect(retention).toHaveValue(policy);
  }
  await page.getByLabel('Memory Value').fill('');
  await page.getByRole('button', { name: 'Write Memory' }).click();
  await expect(message).toContainText('Enter a memory value.');

  await page.getByLabel('Memory Value').fill('The stored value has its own field.');
  await page.getByRole('button', { name: 'Semantic Search' }).click();
  await expect(message).toContainText('Enter a search query.');

  await page.getByLabel('Search query').fill('A separate query');
  await expect(page.getByLabel('Memory Value')).toHaveValue('The stored value has its own field.');
  await page.getByRole('button', { name: 'Semantic Search' }).click();
  await expect(message).toContainText('Sign in with your OASIS avatar first');

  for (const action of ['Load Earth Holon', 'Create User Holon']) {
    await page.getByRole('button', { name: action }).click();
    await expect(page.locator('#m-sbt')).toContainText('Sign in with your OASIS avatar first');
  }
  expect(apiRequests).toEqual([]);
});

test('resets avatar-owned memory inputs and feedback when the token changes', async ({ page }) => {
  const devRequests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      devRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Memory Hierarchy' }).click();
  const holon = page.getByLabel('Holon ID (from tree above)');
  const field = page.getByLabel('Field Name');
  const value = page.getByLabel('Memory Value');
  const query = page.getByLabel('Search query');
  const retention = page.getByLabel('Retention');
  const defaultValue = await value.inputValue();
  await holon.fill('fdf6057f-0371-42ab-9ff0-9cc118ca651b');
  await field.fill('prior-topic');
  await value.fill('Prior private memory draft.');
  await query.fill('Prior private query.');
  await retention.selectOption('Ephemeral');
  await page.getByRole('button', { name: 'Semantic Search' }).click();
  await expect(page.locator('#mw-sbt')).toContainText('Sign in with your OASIS avatar first');

  const jwt = page.locator('#jwt');
  await jwt.fill('local-input-validation-only');
  await expect(holon).toHaveValue('');
  await expect(field).toHaveValue('topic');
  await expect(value).toHaveValue(defaultValue);
  await expect(query).toHaveValue('');
  await expect(retention).toHaveValue('Persistent');
  await expect(page.locator('#m-out')).toBeHidden();
  await expect(page.locator('#mw-sb')).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Request activity' })).toBeHidden();
  await jwt.fill('');
  expect(devRequests).toEqual([]);
});
