'use strict';

const http = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const site = path.resolve(__dirname, '../..');
const ports = { web4: 18080, web6: 18081 };
const assets = {
  '/web6-sandbox-spacing.css': 'text/css',
  '/web6-sandbox-fonts.css': 'text/css',
  '/web6-sandbox-icon.png': 'image/png',
  '/fonts/sandbox/orbitron/Orbitron-Variable.ttf': 'font/ttf',
  '/fonts/sandbox/rajdhani/Rajdhani-Light.ttf': 'font/ttf',
  '/fonts/sandbox/rajdhani/Rajdhani-Regular.ttf': 'font/ttf',
  '/fonts/sandbox/rajdhani/Rajdhani-Medium.ttf': 'font/ttf',
  '/fonts/sandbox/rajdhani/Rajdhani-SemiBold.ttf': 'font/ttf',
  '/fonts/sandbox/rajdhani/Rajdhani-Bold.ttf': 'font/ttf',
  '/fonts/sandbox/sharetechmono/ShareTechMono-Regular.ttf': 'font/ttf',
};

const source = readFileSync(path.join(site, 'web6-sandbox.html'), 'utf8');
const apiDeclarations = {
  WEB4_BASE: ['https://dev.api.web4.oasisomniverse.one', '/web4'],
  BASE: ['https://dev.api.web6.oasisomniverse.one', '/web6'],
};
let sandbox = source;
for (const [constant, [origin, prefix]] of Object.entries(apiDeclarations)) {
  const declaration = "const " + constant + " = '" + origin + "';";
  if (!sandbox.includes(declaration)) throw Error('Unrecognized sandbox API declaration for ' + constant);
  sandbox = sandbox.replace(declaration, "const " + constant + " = location.origin + '" + prefix + "';");
}

const server = http.createServer((request, response) => {
  const upstreamPath = /^\/(web[46])(\/.*)$/.exec(request.url);
  if (upstreamPath) {
    const [, api, target] = upstreamPath;
    const trackAgent = api === 'web6' && target === '/v1/agent/run';
    const started = Date.now();
    if (trackAgent) console.log('Isolated agent request reached the real backend proxy.');
    const upstream = http.request({
      hostname: '127.0.0.1',
      port: ports[api],
      path: target,
      method: request.method,
      headers: request.headers,
    }, incoming => {
      if (trackAgent) console.log(`Isolated agent backend response: HTTP ${incoming.statusCode} after ${Date.now() - started} ms.`);
      response.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(response);
    });
    upstream.on('error', () => {
      if (trackAgent) console.log(`Isolated agent backend connection failed after ${Date.now() - started} ms.`);
      response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
    return;
  }

  if (request.url === '/') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(sandbox);
    return;
  }

  const contentType = assets[request.url];
  if (contentType) {
    response.setHeader('Content-Type', contentType);
    response.end(readFileSync(path.join(site, request.url)));
    return;
  }
  response.writeHead(404);
  response.end();
});

const healthEndpoints = [['web4', '/api/health'], ['web6', '/v1/health']];
Promise.all(healthEndpoints.map(async ([api, endpoint]) => {
  const response = await fetch('http://127.0.0.1:' + ports[api] + endpoint, {
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw Error(api + ' failed readiness with HTTP ' + response.status);
})).then(() => {
  server.listen(4176, '127.0.0.1');
}).catch(error => {
  console.error('Isolated WEB4 and WEB6 must be running before browser acceptance.', error.message);
  process.exitCode = 1;
});
