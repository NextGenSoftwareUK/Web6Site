'use strict';

const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { test, expect, expectWaitLayout } = require('../fixtures.cjs');
const { createAvatar, signIn } = require('../isolated-fixtures.cjs');

async function registerAgent(avatar, name) {
  const key = process.env.TRACK10_WEB6_ADMIN_KEY;
  expect(Boolean(key), 'Disposable WEB6 admin key is configured').toBe(true);
  const url = 'http://127.0.0.1:18081/v1/reasoning-network/agents';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + avatar.jwt,
      'Content-Type': 'application/json',
      'X-Web6-Admin-Key': key,
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({ agentName: name, model: 'llama3.2', provider: 'Ollama', canGenerateGraphs: false }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  expect(response.status, String(payload.message ?? '').slice(0, 160)).toBe(200);
  expect(payload.result.agentName).toBe(name);
  return payload.result.id;
}

test('records both feedback choices and verifies the saved SkillOpt rollouts', async ({ page }) => {
  test.setTimeout(280000);
  const avatar = await createAvatar();
  const publisher = await createAvatar();
  const agentName = 'track10-agent-' + randomUUID();
  const agentId = await registerAgent(publisher, agentName);
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Agent Chat', exact: true }).click();
  await page.getByLabel('Chat mode').selectOption('agent');
  await page.getByLabel('Holonic Memory', { exact: false }).uncheck();
  await page.getByLabel('Agent (SkillOpt skill)').selectOption(agentId);
  const category = 'track10_feedback';
  await page.getByLabel('Task category').fill(category);

  const feedbackPath = '/web6/v1/agent/feedback';
  const release = Promise.withResolvers();
  let pending = release;
  await page.route(url => url.pathname === feedbackPath, async route => {
    await pending.promise;
    await route.fallback();
  });
  const votes = [
    { label: 'Rate this run positively', score: 1, question: 'Say hello briefly.' },
    { label: 'Rate this run negatively', score: 0.2, question: 'Say goodbye briefly.' },
  ];
  for (const vote of votes) {
    await page.getByRole('textbox', { name: 'Message your WEB6 agent' }).fill(vote.question);
    const completion = page.waitForResponse(response => new URL(response.url()).pathname === '/web6/v1/agent/run', { timeout: 170000 });
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const receipt = await completion;
    const data = await receipt.json();
    expect(receipt.status(), String(data.message ?? '').slice(0, 160)).toBe(200);
    expect(data.result.status).toBe('completed');
    expect(data.result.finalAnswer.trim()).not.toBe('');
    const runId = data.result.runId;

    const unauthorized = await fetch('http://127.0.0.1:18081/v1/agent/feedback', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + publisher.jwt,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ agentHolonId: agentId, runId, score: vote.score }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    expect(unauthorized.status).toBe(400);
    expect((await unauthorized.json()).message).toContain('Only the avatar that started a run can score it.');

    const buttons = page.locator('#c-log .rate').last();
    const selected = buttons.getByRole('button', { name: vote.label });
    const positive = buttons.getByRole('button', { name: 'Rate this run positively' });
    const negative = buttons.getByRole('button', { name: 'Rate this run negatively' });
    pending = Promise.withResolvers();
    const feedback = page.waitForResponse(response => new URL(response.url()).pathname === feedbackPath);
    try {
      await selected.click();
      await expect(positive).toBeDisabled();
      await expect(negative).toBeDisabled();
      await expect(selected).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByLabel('Request in progress')).toBeVisible();
      await expectWaitLayout(page.getByRole('complementary', { name: 'Request activity' }));
    } finally {
      pending.resolve();
    }

    const response = await feedback;
    const scored = await response.json();
    expect(response.request().postDataJSON()).toEqual({ agentHolonId: agentId, runId, score: vote.score });
    expect(response.status(), String(scored.message ?? '').slice(0, 160)).toBe(200);
    expect(scored.result.score).toBe(vote.score);
    await expect(buttons).toHaveAttribute('role', 'status');
    await expect(buttons).toContainText('Run scored ' + vote.score);
    await expect(page.getByLabel('Request in progress')).toBeHidden();
  }

  const query = 'const row=db.getSiblingDB("OASISAPI_DEV").getCollection("Holon").findOne({Name:' +
    JSON.stringify(agentName) + '},{MetaData:1,_id:0});' +
    'print(row.MetaData["Rollouts_track10_feedback"]);';
  const native = execFileSync('docker', ['exec', 'web6-track10-mongo', 'mongosh',
    '--quiet', '--eval', query], { encoding: 'utf8' });
  const rollouts = JSON.parse(native);
  expect(rollouts.map(item => item.Score)).toEqual([0.2, 1]);
  expect(rollouts.map(item => item.Problem)).toEqual(['Say goodbye briefly.', 'Say hello briefly.']);
  expect(hostedAttempts).toEqual([]);
});
