const { test, expect } = require('../fixtures.cjs');
const fs = require('node:fs');
const path = require('node:path');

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

async function checkApprovedScreenshot(target, testInfo, name, options) {
  const baseline = path.join(__dirname, '..', '__screenshots__', testInfo.project.name, name);
  if (fs.existsSync(baseline)) {
    await expect.soft(target).toHaveScreenshot(name, options);
    return;
  }

  const candidate = path.join(testInfo.project.outputDir, 'visual-candidates', testInfo.project.name, name);
  await target.screenshot({ ...options, path: candidate });
  expect.soft(false, `Approved screenshot missing for ${testInfo.project.name}/${name}`).toBe(true);
}

test('each tab opens and matches its approved screenshot', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/web6-sandbox.html');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.locator('#jwt')).toHaveValue('');
  const icon = await page.locator('link[rel=icon]').getAttribute('href');
  expect(icon).toBeTruthy();
  const response = await page.request.get(icon);
  expect(response.ok()).toBe(true);
  await expect(page.getByRole('tab')).toHaveCount(tabs.length);

  await checkApprovedScreenshot(page.locator('.auth-card'), testInfo, 'header.png', { animations: 'disabled' });

  for (const [name, panel] of tabs) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panel-' + panel)).toBeVisible();
    await expect(page.locator('.panel:visible')).toHaveCount(1);
    await checkApprovedScreenshot(page, testInfo, panel + '.png', { fullPage: true, animations: 'disabled' });
  }
});
