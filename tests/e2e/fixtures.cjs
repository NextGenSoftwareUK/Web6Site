const { test: base, expect } = require('@playwright/test');
const axe = require('axe-core');

const test = base.extend({
  expectedNetworkFailures: async ({}, use) => {
    await use(new Set());
  },
  browserErrors: [async ({ page, expectedNetworkFailures }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      const nativeResponseError = /^Failed to load resource:.*(?:status code|status of) \d{3}/i.test(message.text());
      if (nativeResponseError && expectedNetworkFailures.has(message.location().url)) return;
      errors.push(message.text());
    });
    await use();
    expect(errors, 'Browser console errors and uncaught exceptions').toEqual([]);
  }, { auto: true }],
});

async function expectWaitLayout(wait) {
  await expect(wait).toBeInViewport({ ratio: 1 });
  const layout = await wait.evaluate(panel => {
    const message = panel.querySelector('[role=status]');
    const retry = panel.querySelector('button');
    const textStyle = getComputedStyle(message);
    const range = document.createRange();
    range.selectNodeContents(message);
    const bounds = message.getBoundingClientRect();
    const textFits = [...range.getClientRects()].every(rect =>
      rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 &&
      rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1);
    const retryBox = retry.getBoundingClientRect();
    const retryPadding = getComputedStyle(retry);
    const boxes = [...panel.children].filter(child => !child.hidden)
      .map(child => child.getBoundingClientRect());
    const gaps = boxes.flatMap((a, index) => boxes.slice(index + 1).map(b =>
      Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)));
    return {
      textFits,
      minimumGap: Math.min(...gaps),
      hasSideScroll: panel.scrollWidth > panel.clientWidth + 1,
      textSize: parseFloat(textStyle.fontSize),
      lineHeight: parseFloat(textStyle.lineHeight) / parseFloat(textStyle.fontSize),
      retrySize: retry.hidden ? null : Math.min(retryBox.width, retryBox.height),
      retryPadding: retry.hidden ? null : Math.min(
        ...['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].map(side => parseFloat(retryPadding[side])),
      ),
    };
  });
  expect(layout.textFits, 'Wait message must fit inside its box').toBe(true);
  expect(layout.hasSideScroll, 'Wait panel must not scroll sideways').toBe(false);
  expect(layout.minimumGap, 'Visible wait controls and text need an eight-pixel gap').toBeGreaterThanOrEqual(7.5);
  expect(layout.textSize).toBeGreaterThanOrEqual(16);
  expect(layout.lineHeight).toBeGreaterThanOrEqual(1.39);
  if (layout.retrySize !== null) {
    expect(layout.retrySize).toBeGreaterThanOrEqual(44);
    expect(layout.retryPadding).toBeGreaterThanOrEqual(12);
  }

  const page = wait.page();
  await page.addScriptTag({ content: axe.source });
  const accessibility = await page.evaluate(() => window.axe.run('#sandbox-wait'));
  expect(accessibility.violations.map(issue => issue.id)).toEqual([]);
}

module.exports = { test, expect, expectWaitLayout };
