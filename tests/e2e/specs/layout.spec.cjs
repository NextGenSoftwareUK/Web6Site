const axe = require('axe-core');
const { test, expect } = require('../fixtures.cjs');

const screens = [
  'Agent Chat', 'Channels', 'Schedules', 'vs Router & Hermes', 'Platform',
  'BRAID', 'FAHRN + OpenServ', 'Memory Hierarchy', 'Cost Comparison', 'npm Usage',
];

for (const screen of ['Header', ...screens]) {
  test('checks layout and axe on ' + screen, async ({ page }, testInfo) => {
    await page.goto('/web6-sandbox.html');
    if (screen === 'Header') {
      const fonts = await page.evaluate(async () => {
        const families = ['Orbitron', 'Rajdhani', 'Share Tech Mono'];
        const loaded = await Promise.all(families.map(family => document.fonts.load(`400 16px "${family}"`)));
        const fontRequests = performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name)).filter(url => /\.(?:ttf|woff2?)$/.test(url.pathname));
        return {
          allLoaded: loaded.every(faces => faces.some(face => face.status === 'loaded')),
          local: fontRequests.length >= families.length && fontRequests.every(url => url.origin === location.origin),
        };
      });
      expect(fonts).toEqual({ allLoaded: true, local: true });
    }
    if (screen !== 'Header') await page.getByRole('tab', { name: screen, exact: true }).click();
    const issues = await page.evaluate(({ phone, minimumGap, minimumPadding, minimumTarget }) => {
      const problems = [];
      const visible = element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === 'visible';
      };
      const name = element => element.id || element.getAttribute('aria-label') ||
        element.textContent.trim().replace(/\s+/g, ' ').slice(0, 55) || element.tagName;
      const root = document.documentElement;
      if (root.scrollWidth - root.clientWidth > 1) problems.push('Page scrolls sideways.');

      const declarations = [
        ...[...document.querySelectorAll('style')].map(element => element.textContent),
        ...[...document.querySelectorAll('[style]')].map(element => element.getAttribute('style')),
      ];
      for (const declaration of declarations) {
        for (const [match, property, value] of declaration.matchAll(/(?:^|[;{])\s*((?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap)\s*:\s*([^;{}]+)/gi)) {
          if (/(?:^|[\s,(])-?(?:\d*\.)?\d+(?:px|rem|em|vw|vh)\b/i.test(value)) {
            problems.push(property + ' must use shared spacing tokens: ' + match.trim());
          }
        }
      }

      const controls = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea')]
        .filter(visible)
        .map(element => {
          const label = element.type === 'checkbox' ? element.labels?.[0] : null;
          return { element, rect: (label || element).getBoundingClientRect() };
        });

      for (const [index, { element, rect }] of controls.entries()) {
        if (Math.min(rect.width, rect.height) < minimumTarget - 0.5) {
          problems.push(name(element) + ' has a touch target under ' + minimumTarget + ' px.');
        }
        if (rect.left < -1 || rect.right > root.clientWidth + 1) {
          problems.push(name(element) + ' extends outside the viewport horizontally.');
        }
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (!['hidden', 'clip'].includes(style.overflowY)) continue;
          const clip = parent.getBoundingClientRect();
          if (rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1) {
            problems.push(name(element) + ' is vertically clipped by ' + name(parent) + '.');
          }
        }
        if (element.tagName === 'SELECT' && !matchMedia('(forced-colors: active)').matches) {
          const style = getComputedStyle(element);
          const luminance = color => {
            const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
            if (!channels || channels.length !== 3) return null;
            const srgb = channels.map(channel => channel / 255).map(channel =>
              channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
            return srgb[0] * 0.2126 + srgb[1] * 0.7152 + srgb[2] * 0.0722;
          };
          const foreground = luminance(style.color), background = luminance(style.backgroundColor);
          const contrast = foreground === null || background === null ? 0 :
            (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
          if (style.appearance !== 'none' || contrast < 4.5) {
            problems.push(name(element) + ' does not have a predictable, readable select appearance.');
          }
        }
        if (element.matches('a[href], button') && element.scrollWidth > element.clientWidth + 1) {
          problems.push(name(element) + ' has text overflowing its interactive target.');
        }
        for (const other of controls.slice(index + 1)) {
          const horizontal = Math.max(rect.left - other.rect.right, other.rect.left - rect.right, 0);
          const vertical = Math.max(rect.top - other.rect.bottom, other.rect.top - rect.bottom, 0);
          if (Math.hypot(horizontal, vertical) < minimumGap - 0.5) {
            problems.push(name(element) + ' and ' + name(other.element) + ' are less than ' + minimumGap + ' px apart.');
          }
        }
      }

      const padded = document.querySelectorAll('.auth-card, .card, button, input:not([type=checkbox]):not([type=hidden]), label.toggle, textarea, select');
      for (const element of [...padded].filter(visible)) {
        const style = getComputedStyle(element);
        const padding = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft];
        if (padding.some(value => parseFloat(value) < minimumPadding - 0.5)) {
          problems.push(name(element) + ' has padding under ' + minimumPadding + ' px.');
        }
      }

      const lines = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement;
        if (!node.textContent.trim() || !element || !visible(element)) continue;
        const style = getComputedStyle(element);
        const font = parseFloat(style.fontSize);
        if (phone && font < 16) problems.push(name(element) + ' has text under 16 px on phone.');
        if (parseFloat(style.lineHeight) + 0.05 < font * 1.4) problems.push(name(element) + ' has line height under 1.4.');

        const horizontalClippers = [];
        const verticalClippers = [];
        for (let parent = element; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX)) {
            horizontalClippers.push(parent.getBoundingClientRect());
          }
          // Text inside a vertical scroll region can be reached by scrolling.
          if (['hidden', 'clip'].includes(style.overflowY)) {
            verticalClippers.push(parent.getBoundingClientRect());
          }
        }

        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width <= 1 || rect.height <= 1) continue;
          if (rect.left < -1 || rect.right > root.clientWidth + 1 ||
              horizontalClippers.some(clip => rect.left < clip.left - 1 || rect.right > clip.right + 1)) {
            problems.push(name(element) + ' has horizontally clipped text.');
          }
          if (verticalClippers.some(clip => rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1)) {
            problems.push(name(element) + ' has vertically clipped text.');
          }
          for (const control of controls) {
            const owner = control.element.type === 'checkbox' ? control.element.labels?.[0] : control.element;
            if (!owner || owner.contains(element) || element.contains(owner)) continue;
            const width = Math.min(rect.right, control.rect.right) - Math.max(rect.left, control.rect.left);
            const height = Math.min(rect.bottom, control.rect.bottom) - Math.max(rect.top, control.rect.top);
            if (width > 1 && height > 1) problems.push(name(element) + ' overlaps interactive target ' + name(control.element) + '.');
          }
          lines.push({ element, rect });
        }
      }

      lines.sort((left, right) => left.rect.top - right.rect.top);
      for (const [index, current] of lines.entries()) {
        for (let otherIndex = index + 1; otherIndex < lines.length; otherIndex++) {
          const other = lines[otherIndex];
          if (other.rect.top >= current.rect.bottom - 1) break;
          if (current.element.contains(other.element) || other.element.contains(current.element)) continue;
          const overlap = Math.min(current.rect.right, other.rect.right) - Math.max(current.rect.left, other.rect.left);
          if (overlap > 1) problems.push(name(current.element) + ' overlaps ' + name(other.element) + '.');
        }
      }
      return [...new Set(problems)];
    }, { phone: testInfo.project.metadata.size === 'phone', minimumGap: 8, minimumPadding: 12, minimumTarget: 44 });
    expect.soft(issues, 'Layout faults').toEqual([]);

    await page.addScriptTag({ content: axe.source });
    const { violations } = await page.evaluate(() => window.axe.run());
    expect(violations.map(violation => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map(node => node.target),
    })), 'Accessibility violations').toEqual([]);
  });
}
