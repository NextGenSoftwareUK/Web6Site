const { test, expect, expectWaitLayout } = require('../fixtures.cjs');

test('requires authentication for graph lookup and solve and clears results on task change', async ({ page }) => {
  const requests = [];
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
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
  const wait = page.getByRole('complementary', { name: 'Request activity' });
  const retry = wait.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  await expectWaitLayout(wait);
  await status.evaluate(element => {
    element.retryStages = [];
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) element.retryStages.push(node.textContent);
      }
    }).observe(element, { childList: true, subtree: true });
  });
  await retry.click();
  await expect.poll(() => status.evaluate(element => element.retryStages)).toContain('Fetching the mathematics reasoning graph…');
  await expect(wait.getByRole('status')).toContainText('Sign in with your OASIS avatar first');
  expect(dialogs).toEqual([]);

  await task.selectOption('writing');
  await expect(status).toBeHidden();
  await panel.getByRole('button', { name: /Solve with BRAID/ }).click();
  await expect(status).toContainText('Sign in with your OASIS avatar first');
  await expect(panel.locator('#b-out')).toBeHidden();
  await expect(panel.locator('#b-solve-metrics')).toBeHidden();
  expect(requests).toEqual([]);
});
