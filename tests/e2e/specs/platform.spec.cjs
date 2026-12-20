const { test, expect, expectWaitLayout, expectResultLayout } = require('../fixtures.cjs');

test('runs the public readiness check against the deployed WEB6 health endpoint', async ({ page }) => {
  const healthURL = 'https://dev.api.web6.oasisomniverse.one/v1/health';
  const devRequests = [];
  page.on('request', request => {
    const hostname = new URL(request.url()).hostname;
    if (hostname === 'dev.api.web6.oasisomniverse.one' || hostname === 'dev.api.web4.oasisomniverse.one') {
      devRequests.push(request);
    }
  });

  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Platform' }).click();
  let releaseRequest;
  const requestMayContinue = new Promise(resolve => { releaseRequest = resolve; });
  await page.route(healthURL, async route => {
    // Hold the real request until the transient UI is observed, then forward it unchanged.
    await requestMayContinue;
    await route.continue();
  });
  const button = page.getByRole('button', { name: 'Run Readiness Check' });
  let result;
  try {
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#sandbox-wait-time')).toHaveText(/^\d+ s$/);
    await button.evaluate(element => element.click());
    await expect(page.getByLabel('Request in progress')).toBeVisible();
    await expectWaitLayout(page.getByRole('complementary', { name: 'Request activity' }));
    await expect(page.locator('#p-sbt')).toHaveText('Checking WEB6 availability…');
    result = page.waitForResponse(response => response.url() === healthURL && response.request().method() === 'GET');
  } finally {
    releaseRequest();
  }
  const response = await result;
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByLabel('Request in progress')).toBeHidden();
  expect(response.ok()).toBe(true);
  const health = await response.json();
  expect(health.status).toBe('ok');
  expect(health.version).toMatch(/\S/);

  await expect(page.locator('#pm-version')).toHaveText(health.version);
  await expect(page.locator('#p-sbt')).toContainText('Public WEB6 health check passed');
  const diagnostics = JSON.parse(await page.locator('#p-out').textContent());
  expect(diagnostics).toEqual({
    scope: 'public',
    checks: [{ name: 'health', path: '/v1/health', value: health.version }],
  });
  await expectResultLayout(page.locator('#p-out'));
  expect(devRequests.map(request => request.url())).toEqual([healthURL]);
  expect(await devRequests[0].headerValue('authorization')).toBeNull();
});
