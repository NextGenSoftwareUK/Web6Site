const { test, expect } = require('../fixtures.cjs');

test('calculates the direct and BRAID monthly costs from the entered values', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'Cost Comparison' }).click();
  await page.locator('#cq').fill('10000');
  await page.locator('#ctok').fill('1000');
  await page.locator('#cdr').fill('4');
  await page.locator('#cbr').fill('0.5');
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();

  await expect(page.locator('#c-dc')).toHaveText('$40.00');
  await expect(page.locator('#c-bc')).toHaveText('$5.01');
  await expect(page.locator('#s-mo')).toHaveText('$35');
  await expect(page.locator('#s-yr')).toHaveText('$420');
});
