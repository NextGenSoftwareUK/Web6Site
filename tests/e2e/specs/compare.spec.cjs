const { test, expect } = require('../fixtures.cjs');

test('shows the sourced comparison and keeps the WEB6 column reachable', async ({ page }, testInfo) => {
  await page.goto('/web6-sandbox.html');
  await page.getByRole('tab', { name: 'vs Router & Hermes' }).click();
  const panel = page.locator('#panel-compare');
  const table = panel.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText([
    'Capability', 'OpenRouter', 'Hermes Agent', 'WEB6',
  ]);
  await expect(table.getByRole('row', { name: /Agent execution/ })).toContainText('Server-side tool execution');
  await expect(table.getByRole('row', { name: /Identity and spend/ })).toContainText('Organizations, workspaces');
  await expect(table.getByRole('row', { name: /Scheduled runs/ })).toContainText('Built-in scheduler');

  const sources = {
    'OpenRouter server tools': 'https://openrouter.ai/tools',
    'OpenRouter workspaces': 'https://openrouter.ai/docs/guides/features/workspaces',
    'OpenRouter retrieval': 'https://openrouter.ai/docs/cookbook/evaluate-and-optimize/rag',
    'Hermes Agent': 'https://github.com/NousResearch/hermes-agent',
    'Hermes scheduler': 'https://hermesagent.com/docs/user-guide/features/cron',
  };
  for (const [name, href] of Object.entries(sources)) {
    await expect(panel.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
  }

  if (testInfo.project.metadata.size === 'phone') {
    const region = panel.getByRole('region', { name: 'Platform feature comparison' });
    await expect(region).toHaveAttribute('tabindex', '0');
    expect(await region.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
      await region.evaluate(element => element.clientWidth),
    );
    const web6 = table.getByRole('columnheader', { name: 'WEB6' });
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
  await expect(page.getByRole('link', { name: 'OASIS WEB6' })).toHaveAttribute(
    'href', 'https://web6.oasisomniverse.one',
  );
  await expect(page.getByRole('link', { name: 'Create one free' })).toHaveAttribute(
    'href', 'https://oportal.oasisomniverse.one/signup',
  );
});
