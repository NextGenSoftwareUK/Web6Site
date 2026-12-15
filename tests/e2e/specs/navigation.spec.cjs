const { test, expect } = require('../fixtures.cjs');

const tabs = [
  ['Agent Chat', 'chat'],
  ['Channels', 'channels'],
  ['Schedules', 'schedules'],
  ['vs Router & Hermes', 'compare'],
  ['Platform', 'platform'],
  ['BRAID', 'braid'],
  ['FAHRN + OpenServ', 'fahrn'],
  ['Memory Hierarchy', 'memory'],
  ['Cost Comparison', 'cost'],
  ['npm Usage', 'code'],
];

test('each tab opens and produces an anonymous review screenshot', async ({ page }, testInfo) => {
  await page.goto('/web6-sandbox.html');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.locator('#jwt')).toHaveValue('');
  const icon = await page.locator('link[rel=icon]').getAttribute('href');
  expect(icon).toBeTruthy();
  const response = await page.request.get(icon);
  expect(response.ok()).toBe(true);
  await expect(page.getByRole('tab')).toHaveCount(tabs.length);
  await page.locator('.auth-card').screenshot({
    path: testInfo.outputPath('review', 'header.png'), animations: 'disabled',
  });

  for (const [name, panel] of tabs) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panel-' + panel)).toBeVisible();
    await expect(page.locator('.panel:visible')).toHaveCount(1);
    await page.screenshot({
      path: testInfo.outputPath('review', panel + '.png'), fullPage: true, animations: 'disabled',
    });
  }
});
