const { test, expect } = require('../fixtures.cjs');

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
  const result = page.waitForResponse(response => response.url() === healthURL && response.request().method() === 'GET');
  await page.getByRole('button', { name: 'Run Readiness Check' }).click();
  const response = await result;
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
  expect(devRequests.map(request => request.url())).toEqual([healthURL]);
  expect(await devRequests[0].headerValue('authorization')).toBeNull();
});
