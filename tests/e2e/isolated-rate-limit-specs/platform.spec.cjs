'use strict';

const { test, expect } = require('../fixtures.cjs');
const { observePendingAction } = require('../isolated-fixtures.cjs');

test('shows a real WEB6 rate limit and recovers through Retry', async ({ page, expectedNetworkFailures }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Platform', exact: true }).click();
  const endpoint = '/web6/v1/health';
  expectedNetworkFailures.add('http://127.0.0.1:4176' + endpoint);
  const runReadiness = page.getByRole('button', { name: 'Run Readiness Check' });
  await observePendingAction(page, endpoint, runReadiness,
    async () => {
      await expect(page.locator('#p-sbt')).toHaveText('Checking WEB6 availability…');
      // Saturate the real loopback limiter immediately before releasing the browser request.
      // APIRequestContext bypasses the page route that is holding that single request.
      const responses = await Promise.all(Array.from({ length: 12 }, () =>
        page.request.get('http://127.0.0.1:4176' + endpoint)));
      expect(responses.map(response => response.status())).toContain(429);
    }, 429);
  await expect(runReadiness).toBeEnabled();
  await expect(page.locator('#sandbox-wait-message')).toContainText('Readiness check failed for: health');
  const report = JSON.parse(await page.locator('#p-out').textContent());
  expect(report.checks[0]).toEqual(expect.objectContaining({
    name: 'health',
    error: 'The WEB6 API is limiting requests right now. Wait a moment before retrying.',
  }));

  await expect.poll(() => page.evaluate(async path => (await fetch(path)).status, endpoint),
    { timeout: 16000, intervals: [1000] }).toBe(200);
  const recovered = page.waitForResponse(response => new URL(response.url()).pathname === endpoint);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect((await recovered).status()).toBe(200);
  await expect(page.locator('#p-sbt')).toContainText('Public WEB6 health check passed');
});
