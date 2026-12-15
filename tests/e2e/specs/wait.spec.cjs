const { createServer } = require('node:http');
const { test, expect } = require('../fixtures.cjs');

test('offers Retry when the deadline expires after genuine HTTP headers arrive', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Platform' }).click();
  const origin = new URL(page.url()).origin;
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    response.writeHead(200, {
      'Access-Control-Allow-Origin': origin,
      'Content-Type': 'application/json',
    });
    if (requests === 1) {
      response.write('{"ready":');
      return;
    }
    response.end('{"ready":true}');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/body-deadline';
    await page.evaluate(url => {
      // Control only when the sandbox deadline expires. The body comes from a real HTTP connection.
      const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = duration => {
        if (duration !== 300000) return nativeTimeout(duration);
        window.testResponseDeadline = new AbortController();
        return window.testResponseDeadline.signal;
      };

      const button = document.getElementById('p-run');
      void sandboxWait.run('Waiting for the response body…', button, async () => {
        const response = await sandboxWait.request(url);
        button.dataset.headersReceived = String(response.status);
        const result = await sandboxWait.readJson(response, () => 'The server sent invalid JSON.');
        button.dataset.bodyComplete = String(result.ready);
      });
    }, url);

    const button = page.getByRole('button', { name: 'Run Readiness Check' });
    const wait = page.getByRole('complementary', { name: 'Request activity' });
    await expect(button).toHaveAttribute('data-headers-received', '200');
    await expect(button).toBeDisabled();
    await expect(wait.getByLabel('Request in progress')).toBeVisible();
    await page.evaluate(() => window.testResponseDeadline.abort(new DOMException('Deadline expired', 'TimeoutError')));

    await expect(wait.getByRole('status')).toHaveText('The response timed out. Check the service and try again.');
    await expect(button).toBeEnabled();
    await expect(wait.getByLabel('Request in progress')).toBeHidden();
    await wait.getByRole('button', { name: 'Retry' }).click();
    await expect(button).toHaveAttribute('data-body-complete', 'true');
    await expect(wait).toBeHidden();
    expect(requests).toBe(2);
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
});
