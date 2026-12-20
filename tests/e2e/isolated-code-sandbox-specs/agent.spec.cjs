'use strict';

const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, readIsolatedMongo, signIn } = require('../isolated-fixtures.cjs');

async function publishJudge0Rate(token) {
  const key = process.env.TRACK10_WEB6_ADMIN_KEY;
  expect(Boolean(key), 'The disposable WEB6 catalogue key is configured').toBe(true);
  const url = 'http://127.0.0.1:18081/v1/admin/config/catalogue';
  const headers = { Authorization: 'Bearer ' + token, 'X-Web6-Admin-Key': key };
  const current = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
  expect(current.status).toBe(200);
  const catalogue = await current.json();
  const rates = catalogue.unitPrices ?? [];
  const independentRate = { provider: 'Judge0', model: 'sandbox', unit: 'sandbox_ms', usdPerUnit: 0, maxUnitsPerCall: 30000 };
  const existing = rates.find(rate => rate.provider.toLowerCase() === 'judge0' && rate.model === 'sandbox' && rate.unit === 'sandbox_ms');
  if (existing) {
    expect(existing).toMatchObject(independentRate);
    return;
  }

  catalogue.unitPrices = [...rates, independentRate];
  catalogue.version = 'track10-judge0-' + randomUUID();
  const published = await fetch(url + '/publish', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ catalogue, reason: 'Price the dedicated nonpayment Track 10 Judge0 sandbox at zero' }),
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  expect(published.status).toBe(200);
  expect((await published.json()).activeVersion).toBe(catalogue.version);
}

test('executes code in the isolated Judge0 sandbox and settles provider-measured usage', async ({ page }) => {
  test.setTimeout(200000);
  const sandboxUrl = execFileSync('docker', ['exec', 'web6-track10-web6', 'printenv', 'JUDGE0_BASE_URL'],
    { encoding: 'utf8', timeout: 10000 }).trim();
  expect(sandboxUrl).toBe('http://judge0:2358');
  const docker = args => execFileSync('docker', args, { encoding: 'utf8', timeout: 15000 });
  const worker = JSON.parse(docker(['inspect', 'web6-track10-judge0-worker']))[0];
  expect(Object.keys(worker.NetworkSettings.Networks)).toEqual(['web6-track10-judge0-private']);
  expect(worker.Mounts.some(mount => mount.Type === 'bind')).toBe(false);
  expect(worker.HostConfig.PortBindings ?? {}).toEqual({});

  const avatar = await createAvatar();
  await publishJudge0Rate(avatar.jwt);
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Agent Chat', exact: true }).click();
  await page.getByLabel('Chat mode').selectOption('agent');
  await page.getByLabel('Model', { exact: true }).selectOption({ label: 'llama3.2 (Ollama)' });
  await page.getByRole('checkbox', { name: /Holonic Memory/ }).uncheck();
  await page.getByRole('checkbox', { name: /Code sandbox tool/ }).check();

  await page.getByRole('textbox', { name: 'Message your WEB6 agent' }).fill(
    'Call oasis_agent_code_execute now, using the python language and exactly this code: print(1000 + 729). Then report the actual stdout.');
  page.setDefaultTimeout(180000);
  const receipt = await observePendingAction(page, '/web6/v1/agent/run', page.getByRole('button', { name: 'Send', exact: true }),
    () => expect(page.locator('#c-sbt')).toContainText('Agent is working'));
  await receipt.finished();
  expect(receipt.request().postDataJSON().allowCodeExecution).toBe(true);
  const { result, isError } = await receipt.json();
  expect(isError).toBe(false);
  expect(result.status).toBe('completed');
  expect(result.codeExecutions).toBe(1);
  const tool = result.steps.flatMap(step => step.toolCalls ?? []).find(call => call.name === 'oasis_agent_code_execute' && !call.isError);
  expect(tool?.executedBy).toBe('server');
  const execution = JSON.parse(tool.result);
  expect(execution.ExitCode).toBe(0);
  expect(execution.Stdout.trim()).toBe('1729');
  expect(execution.DurationMs).toBeGreaterThan(0);
  await expect(page.locator('#c-log .tool-detail')).toContainText('oasis_agent_code_execute');
  await expect(page.locator('#c-log .chat-trace')).toContainText('1 sandbox run');
  await expect(page.locator('#c-turns')).toHaveText('1');
  await expectResultLayout(page.locator('#c-log'));

  const filter = {
    UserId: avatar.id,
    Endpoint: '/v1/agent/run',
    CostSource: 'web6-contracted-unit:sandbox_ms',
  };
  const query = 'const rows=fixture.getCollection("subscription_usage_events").find('
    + JSON.stringify(filter) + ').toArray(); print(JSON.stringify(rows.map(row => ({'
    + 'settled: String(row.Status).toLowerCase() === "settled", units: Number(row.Units), receipt: String(row.ProviderRequestId)'
    + '}))));';
  const usage = JSON.parse(readIsolatedMongo(query));
  expect(usage).toHaveLength(1);
  expect(usage[0]).toMatchObject({ settled: true, units: execution.DurationMs });
  const providerId = usage[0].receipt;
  expect(providerId).toMatch(/^[0-9a-f-]{36}$/i);
  // Read the real submission directly through Judge0; its authentication key remains in the provider container.
  const providerRead = [
    'require "json"; require "net/http";',
    'url = URI("http://127.0.0.1:2358/submissions/" + ARGV.fetch(0) + "?base64_encoded=false&fields=status_id,stdout,wall_time");',
    'request = Net::HTTP::Get.new(url); request["X-Auth-Token"] = ENV.fetch("AUTHN_TOKEN");',
    'response = Net::HTTP.start(url.host, url.port, read_timeout: 5) {|http| http.request(request)};',
    'abort "Judge0 readback failed" unless response.code == "200"; puts response.body',
  ].join(' ');
  const providerResult = JSON.parse(docker(['exec', 'web6-track10-judge0', 'ruby', '-e', providerRead, providerId]));
  expect(providerResult.status_id).toBe(3);
  expect(providerResult.stdout.trim()).toBe('1729');
  expect(Math.max(1, Math.ceil(Number(providerResult.wall_time) * 1000))).toBe(execution.DurationMs);
  expect(hostedAttempts).toEqual([]);
});
