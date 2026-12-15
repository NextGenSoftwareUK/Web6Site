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

test('shows specific recovery text for authentication, allowance, rate limiting and service errors', async ({ page, expectedNetworkFailures }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Platform' }).click();
  const origin = new URL(page.url()).origin;
  const cases = [
    { path: '/expired', status: 401, body: '', message: 'Sign in with your OASIS avatar again' },
    {
      path: '/grant', status: 402, body: JSON.stringify({ errorCode: 'GRANT_BUDGET_EXCEEDED' }),
      message: 'The grant\'s monthly budget is used up.',
    },
    { path: '/limited', status: 429, after: '12', body: '', message: 'Wait 12 seconds before retrying.' },
    {
      path: '/daily', status: 429, after: '12', body: JSON.stringify({ code: 'DAILY_CALL_LIMIT_EXCEEDED' }),
      message: 'The daily WEB6 call allowance has been used.',
    },
    { path: '/unavailable', status: 503, body: 'Maintenance', message: 'The WEB6 API is temporarily unavailable' },
    {
      path: '/pricing', status: 200,
      body: JSON.stringify({ isError: true, errorCode: {}, code: 'PRICING_UNAVAILABLE' }),
      message: 'Pricing for this model is not available right now',
    },
  ];

  const server = createServer((request, response) => {
    const result = cases.find(item => item.path === request.url);
    if (!result) { response.writeHead(404).end(); return; }
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Retry-After' };
    if (result.after) headers['Retry-After'] = result.after;
    response.writeHead(result.status, headers);
    response.end(result.body);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const wait = page.getByRole('complementary', { name: 'Request activity' });
    const retry = wait.getByRole('button', { name: 'Retry' });
    for (const trial of cases) {
      const url = 'http://127.0.0.1:' + server.address().port + trial.path;
      expectedNetworkFailures.add(url);
      await page.evaluate(url => {
        const button = document.getElementById('p-run');
        void sandboxWait.run('Awaiting an HTTP response…', button, async () => {
          await sandboxWait.readApiJson(await sandboxWait.request(url));
        });
      }, url);
      await expect(wait.getByRole('status')).toContainText(trial.message);
      await expect(retry).toBeVisible();
      if (trial.path === '/daily') await expect(wait.getByRole('status')).not.toContainText('Wait 12 seconds');
    }
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
});
