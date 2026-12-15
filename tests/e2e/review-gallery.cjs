const fs = require('node:fs');
const path = require('node:path');

const screens = new Map([
  ['header', 'Header and sign-in'],
  ['chat', 'Agent Chat'],
  ['channels', 'Channels'],
  ['schedules', 'Schedules'],
  ['compare', 'vs Router & Hermes'],
  ['platform', 'Platform'],
  ['braid', 'BRAID'],
  ['fahrn', 'FAHRN + OpenServ'],
  ['memory', 'Memory Hierarchy'],
  ['cost', 'Cost Comparison'],
  ['code', 'npm Usage'],
]);
const engines = ['chromium', 'firefox', 'webkit'];
const sizes = ['desktop', 'tablet', 'phone'];
const projects = engines.flatMap(engine => sizes.map(size => engine + '-' + size));

const diagnostic = process.argv.includes('--failure-candidates');
const screenshotRoot = diagnostic
  ? path.join(__dirname, 'test-results', 'visual-candidates')
  : path.join(__dirname, '__screenshots__');
const output = diagnostic
  ? path.join(__dirname, 'test-results', 'visual-review.html')
  : path.join(__dirname, 'gallery', 'index.html');
const title = diagnostic ? 'WEB6 sandbox screenshot candidates' : 'WEB6 sandbox review gallery';
const missing = [];
const sections = [...screens].map(([screen, title]) => {
  const tiles = projects.map(project => {
    const resource = project + '/' + screen + '.png';
    if (!fs.existsSync(path.join(screenshotRoot, resource))) {
      missing.push(resource);
      return '<figure><figcaption>' + project + '</figcaption><p>No image captured</p></figure>';
    }
    const url = (diagnostic ? 'visual-candidates/' : '../__screenshots__/') + resource;
    return '<figure><figcaption>' + project + '</figcaption><a href="' + url + '">'
      + '<img loading="lazy" alt="' + title.replaceAll('&', '&amp;') + ' on ' + project
      + '" src="' + url + '"></a></figure>';
  });
  return '<section><h2>' + title.replaceAll('&', '&amp;') + '</h2><div class="grid">' + tiles.join('') + '</div></section>';
});
if (!diagnostic && missing.length) {
  throw new Error('Approved screenshots missing: ' + missing.length + ' of ' + projects.length * screens.size);
}

if (diagnostic && missing.length === projects.length * screens.size) {
  console.log('No screenshot candidates were captured.');
  process.exit(0);
}

const sharedCss = fs.readFileSync(path.join(__dirname, '..', '..', 'web6-sandbox-spacing.css'), 'utf8');
const tokens = sharedCss.match(/^:root\s*\{[^}]*\}/)?.[0];
if (!tokens) throw new Error('Shared spacing tokens were not found.');

const html = '<!doctype html><html lang="en"><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<title>' + title + '</title><style>' + tokens
  + 'body{font:16px/1.5 system-ui,sans-serif;color:#172235;background:#f2f5f9;margin:0;padding:var(--space-24)}'
  + '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:var(--space-16)}'
  + 'figure{background:white;margin:0;padding:var(--space-12);border:1px solid #c2cad6}'
  + 'figcaption{margin-bottom:var(--space-8);font-weight:600}img{display:block;max-width:100%;height:auto}'
  + '</style><main><h1>' + title + '</h1>' + sections.join('') + '</main></html>';

if (process.argv.includes('--check')) {
  if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== html) {
    throw new Error('The committed gallery does not match the approved screenshot set.');
  }
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, html);
}
