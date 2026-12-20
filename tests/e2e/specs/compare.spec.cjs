const { test, expect } = require('../fixtures.cjs');
const { comparison, header } = require('../public-links.cjs');

async function activatePublicLink(scope, label, url) {
  const link = scope.getByRole('link', { name: label, exact: true });
  await expect(link).toHaveAttribute('href', url);
  // Observe the real click before leaving the sandbox. The CI HEAD check verifies the destination separately.
  await link.evaluate(anchor => {
    document.addEventListener('click', event => {
      if (!anchor.contains(event.target)) return;
      anchor.dataset.activatedHref = anchor.href;
      anchor.dataset.wasPrevented = String(event.defaultPrevented);
      event.preventDefault();
    }, { once: true });
  });
  await link.click();
  await expect(link).toHaveAttribute('data-activated-href', new URL(url).href);
  await expect(link).toHaveAttribute('data-was-prevented', 'false');
}

test('shows the sourced comparison and keeps the WEB6 column reachable', async ({ page }, testInfo) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'vs Router & Hermes' }).click();
  const panel = page.locator('#panel-compare');
  const table = panel.getByRole('table');
  if (testInfo.project.metadata.size === 'phone') {
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(11);
    await expect(table.getByRole('row')).toHaveCount(11);
    await expect(table.locator('.cmp-mobile-label:visible')).toHaveText(
      Array.from({ length: 11 }, () => ['OpenRouter', 'Hermes Agent', 'WEB6']).flat(),
    );
  } else {
    await expect(table.getByRole('columnheader')).toHaveText([
      'Capability', 'OpenRouter', 'Hermes Agent', 'WEB6',
    ]);
  }
  await expect(table.getByRole('row', { name: /Agent execution/ })).toContainText('Server-side tool execution');
  await expect(table.getByRole('row', { name: /Identity and spend/ })).toContainText('Organizations, workspaces');
  await expect(table.getByRole('row', { name: /Scheduled runs/ })).toContainText('Built-in scheduler');

  for (const [label, url] of Object.entries(comparison)) {
    await activatePublicLink(panel, label, url);
  }

  if (testInfo.project.metadata.size === 'phone') {
    const region = panel.getByRole('region', { name: 'Platform feature comparison' });
    await expect(region).toHaveAttribute('tabindex', '0');
    expect(await region.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
      await region.evaluate(element => element.clientWidth),
    );
    const web6 = table.locator('tbody tr').first().getByText('WEB6', { exact: true });
    const widths = await table.locator('.cmp-cell-value').evaluateAll(cells =>
      cells.map(cell => cell.getBoundingClientRect().width));
    expect(Math.min(...widths), 'Phone comparison values have readable space').toBeGreaterThanOrEqual(120);
    await web6.scrollIntoViewIfNeeded();
    await expect(web6).toBeInViewport();
    const { left, right, viewportWidth } = await web6.evaluate(cell => {
      const { left, right } = cell.getBoundingClientRect();
      return { left, right, viewportWidth: document.documentElement.clientWidth };
    });
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(viewportWidth);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
  }
});

test('links the header to WEB6 and directly to account signup', async ({ page }) => {
  await page.goto('/web6-sandbox.html');
  for (const [label, url] of Object.entries(header)) {
    await activatePublicLink(page, label, url);
  }
});
