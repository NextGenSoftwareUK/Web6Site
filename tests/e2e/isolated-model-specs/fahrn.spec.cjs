'use strict';

const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { stripVTControlCharacters } = require('node:util');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, readIsolatedMongo, registerAgent, signIn } = require('../isolated-fixtures.cjs');

test('runs the published FAHRN npm example against WEB6', async ({ page }) => {
  test.setTimeout(200000);
  const avatar = await createAvatar();
  await registerAgent(avatar, 'track10-sdk-' + randomUUID(), { architecture: 0.99 });
  await registerAgent(avatar, 'track10-sdk-' + randomUUID(), { architecture: 0.98 });
  await page.goto('/');
  await page.getByRole('tab', { name: 'npm Usage' }).click();
  const source = await page.locator('[data-npm-example="fahrn"]').textContent();
  const isolated = source.replace('https://dev.api.web6.oasisomniverse.one', 'http://127.0.0.1:18081');
  expect(isolated).not.toBe(source);
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: isolated,
    env: { ...process.env, OASIS_WEB4_JWT: avatar.jwt },
    encoding: 'utf8',
    timeout: 170000,
  });
  expect(result.error?.code).toBeUndefined();
  const reason = result.stderr.split(/\r?\n/).find(line => /^(\w*Error|TypeError):/.test(line))
    ?.replaceAll(avatar.jwt, '[JWT]').replace(/eyJ[\w.-]+/g, '[JWT]').slice(0, 180);
  expect(result.status, 'Published FAHRN SDK example exits successfully' + (reason ? ' (' + reason + ')' : '')).toBe(0);
  const [answer, trace] = stripVTControlCharacters(result.stdout).split('Agents used:');
  expect(answer.trim()).not.toBe('');
  expect(trace).toMatch(/track10-sdk-[0-9a-f-]{36}/i);
  expect(trace).toMatch(/BRAID graph reused: (true|false)/);
});

function readProviderUsage(avatar, endpoint) {
  const filter = { UserId: avatar.id, Endpoint: endpoint, MeterCategory: 'ai.tokens' };
  const query = 'const rows=fixture.getCollection("subscription_usage_events").find('
    + JSON.stringify(filter) + ').toArray();'
    + 'print(JSON.stringify({ calls: rows.length, settled: rows.filter(row => String(row.Status).toLowerCase()==="settled").length, '
    + 'units: rows.reduce((sum, row) => sum + Number(row.Units), 0), '
    + 'receipts: new Set(rows.map(row => row.ProviderRequestId).filter(Boolean)).size }));';
  return JSON.parse(readIsolatedMongo(query));
}

async function dispatch(avatar, body) {
  return fetch('http://127.0.0.1:18081/v1/reasoning-network/dispatch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + avatar.jwt,
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(150000),
  });
}

test('reads the OpenServ catalogue and agent registry and estimates FAHRN cost', async ({ page }) => {
  const avatar = await createAvatar();
  const agentName = 'track10-fahrn-' + randomUUID();
  const taskType = 'mathematics';
  const agentId = await registerAgent(avatar, agentName, { [taskType]: 0.99 });
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();

  const status = page.locator('#f-ssbt');
  const catalogue = await observePendingAction(
    page, '/web6/v1/openserv/models', page.getByRole('button', { name: 'Load OpenServ Catalog' }),
    () => expect(status).toHaveText('Loading OpenServ model catalogue…'));
  const models = await catalogue.json();
  expect(models.length).toBeGreaterThan(0);
  await expect(status).toHaveText(models.length + ' OpenServ models available.');
  await expect(page.locator('#alist .am').first()).toHaveText(models[0].id);

  const registry = await observePendingAction(
    page, '/web6/v1/reasoning-network/agents', page.getByRole('button', { name: 'List Agents' }),
    () => expect(status).toHaveText('Loading agent registry…'));
  const { result: agents } = await registry.json();
  expect(agents).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: agentId, agentName, categoryScores: { [taskType]: 0.99 } }),
  ]));
  await expect(page.locator('#alist .ai')).toHaveCount(agents.length);
  const agentRow = page.locator('#alist .ai').filter({ hasText: agentName });
  await expect(agentRow.locator('.an')).toHaveText(agentName);
  await expect(agentRow.locator('.am')).toHaveText('llama3.2 · mathematics');

  await page.getByLabel('Dispatch Mode').selectOption('serial');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const dispatchStatus = page.locator('#f-sbt');
  const estimate = await observePendingAction(
    page, '/web6/v1/fahrn/budget-estimate', page.getByRole('button', { name: 'Estimate Cost' }),
    () => expect(dispatchStatus).toHaveText('Fetching budget estimate (dry-run, no agents called)…'));
  expect(await estimate.json()).toMatchObject({
    taskType, modeAssumed: 'serial', agentCount: 3, estimatedTotalTokens: 2000, estimatedCostUsd: 0.015,
  });
  await expect(dispatchStatus).toContainText('2000 tokens');
  await expect(page.locator('#f-estimate')).toBeVisible();

  expect(hostedAttempts).toEqual([]);
});

test('solves a serial FAHRN task and settles the actual provider tokens', async ({ page }) => {
  test.setTimeout(195000);
  page.setDefaultTimeout(150000);
  const avatar = await createAvatar();
  const taskType = 'mathematics';
  await registerAgent(avatar, 'track10-fahrn-' + randomUUID(), { [taskType]: 0.99 });
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  await page.getByLabel('Dispatch Mode').selectOption('serial');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const problem = 'What is 18 plus 7? Give the numeric answer and briefly explain the arithmetic.';
  await page.getByLabel('Problem').fill(problem);

  const solve = await observePendingAction(
    page, '/web6/v1/fahrn/solve', page.getByRole('button', { name: 'Solve Now' }),
    () => expect(page.locator('#f-sbt')).toContainText('mode=serial'));
  expect(solve.request().postDataJSON()).toMatchObject({ problem, taskType, mode: 'serial' });
  const { result } = await solve.json();
  expect(result.taskTypeClassified).toBe(taskType);
  expect(result.providers.map(provider => provider.toLowerCase())).toContain('ollama');
  expect(result.agentsUsed).toHaveLength(1);
  expect(result.totalTokensUsed).toBeGreaterThan(0);
  expect(result.answer).toMatch(/\b25\b/);
  await expect(page.locator('#f-out')).toHaveText(result.answer);
  await expect(page.locator('#f-trace')).toContainText(result.agentsUsed[0]);

  await expect.poll(() => readProviderUsage(avatar, '/v1/fahrn/solve'), { timeout: 20000 })
    .toEqual({ calls: 1, settled: 1, units: result.totalTokensUsed, receipts: 1 });
  expect(hostedAttempts).toEqual([]);
});

test('rejects an impossible FAHRN token budget before any provider usage', async () => {
  const avatar = await createAvatar();
  const taskType = 'mathematics';
  await registerAgent(avatar, 'track10-budget-' + randomUUID(), { [taskType]: 0.99 });
  const response = await fetch('http://127.0.0.1:18081/v1/fahrn/solve', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + avatar.jwt,
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({
      problem: 'What is 18 plus 7?',
      taskType,
      mode: 'serial',
      maxTotalTokens: 1,
      maxTokensPerAgent: 1200,
      injectAvatarContext: false,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  expect(response.status).toBe(400);
  const rejection = await response.json();
  expect(rejection.message).toContain('FAHRN_BUDGET_EXCEEDED');
  expect(readProviderUsage(avatar, '/v1/fahrn/solve')).toEqual({ calls: 0, settled: 0, units: 0, receipts: 0 });
});

test('shares the real dispatch budget across parallel agents and records both receipts', async () => {
  test.setTimeout(190000);
  const avatar = await createAvatar();
  const taskType = 'track10_budget_' + randomUUID();
  const agents = [];
  for (const score of [0.99, 0.98]) {
    agents.push(await registerAgent(avatar, 'track10-parallel-' + randomUUID(), { [taskType]: score }));
  }
  const response = await dispatch(avatar, {
    problem: 'Plan a simple two-step calculation: add 18 plus 7, then state the result.',
    taskType,
    mode: 'parallel',
    eligibleAgentIds: agents,
    maxTokensPerAgent: 1200,
    maxTotalTokens: 8000,
    maxCostUsd: 0,
  });
  expect(response.status).toBe(200);
  const { result } = await response.json();
  expect(String(result.modeUsed).toLowerCase()).toBe('parallel');
  expect(result.agentPlans.map(plan => plan.agentId).sort()).toEqual(agents.sort());
  expect(result.agentPlans.every(plan => plan.tokensUsed > 0)).toBe(true);
  expect(result.finalAnswer).toMatch(/\b25\b/);
  expect(result.costUsdTotal).toBe(0);
  expect(result.tokensUsedTotal).toBeLessThanOrEqual(8000);
  await expect.poll(() => readProviderUsage(avatar, '/v1/reasoning-network/dispatch'), { timeout: 20000 })
    .toEqual({ calls: 2, settled: 2, units: result.tokensUsedTotal, receipts: 2 });
});

test('keeps debate within the provider limit through proposer, critic, and judge', async () => {
  test.setTimeout(190000);
  const avatar = await createAvatar();
  const taskType = 'track10_debate_' + randomUUID();
  const agents = [];
  for (const score of [0.99, 0.98, 0.97]) {
    agents.push(await registerAgent(avatar, 'track10-debate-' + randomUUID(), { [taskType]: score }));
  }
  const response = await dispatch(avatar, {
    problem: 'What is 18 plus 7? State the number with one short supporting equation.',
    taskType,
    mode: 'debate',
    eligibleAgentIds: agents,
    maxTokensPerAgent: 1200,
    maxTotalTokens: 12000,
    maxCostUsd: 0,
  });
  const payload = await response.json();
  if (!response.ok) {
    const text = String(payload.message ?? '');
    const codes = text.match(/FAHRN_[A-Z_]+|Provider call count exceeds the authorized usage reservation|deadline|timed out/gi) ?? [];
    const usage = readProviderUsage(avatar, '/v1/reasoning-network/dispatch');
    expect(response.status, JSON.stringify({ codes, usage })).toBe(200);
  }
  const { result } = payload;
  expect(String(result.modeUsed).toLowerCase()).toBe('debate');
  expect(result.agentPlans.map(plan => plan.agentId)).toEqual(agents);
  expect(result.agentPlans.every(plan => plan.tokensUsed > 0 && !plan.stalled)).toBe(true);
  expect(result.winningAgentId).toBe(agents[2]);
  expect(result.finalAnswer).toMatch(/\b25\b/);
  await expect.poll(() => readProviderUsage(avatar, '/v1/reasoning-network/dispatch'), { timeout: 20000 })
    .toEqual({ calls: 3, settled: 3, units: result.tokensUsedTotal, receipts: 3 });
});

test('reports budget failure when no decomposed agent can produce a usable plan', async () => {
  const avatar = await createAvatar();
  const taskType = 'track10_decomposed_' + randomUUID();
  const agents = [];
  for (const score of [0.99, 0.98]) {
    agents.push(await registerAgent(avatar, 'track10-decomposed-' + randomUUID(), { [taskType]: score }));
  }
  const response = await dispatch(avatar, {
    problem: 'Plan a simple two-step calculation.',
    taskType,
    mode: 'decomposed',
    eligibleAgentIds: agents,
    maxTokensPerAgent: 1200,
    maxTotalTokens: 1,
  });
  expect(response.status).toBe(400);
  const rejection = await response.json();
  expect(rejection.message).toContain('FAHRN_BUDGET_EXCEEDED');
  expect(readProviderUsage(avatar, '/v1/reasoning-network/dispatch')).toEqual({ calls: 0, settled: 0, units: 0, receipts: 0 });
});

test('requires a real voting quorum and records separate agreeing ballots', async () => {
  test.setTimeout(190000);
  const avatar = await createAvatar();
  const taskType = 'track10_voting_' + randomUUID();
  const agents = [];
  for (const score of [0.99, 0.98, 0.97]) {
    agents.push(await registerAgent(avatar, 'track10-vote-' + randomUUID(), { [taskType]: score }));
  }
  const endpoint = '/v1/reasoning-network/dispatch';
  const args = {
    problem: 'What is 18 plus 7? Reply with only the number, no explanation or punctuation.',
    taskType, mode: 'voting', votingStrategy: 'unanimous', minVotingAgents: 3,
    maxTokensPerAgent: 32, maxTotalTokens: 12000, maxCostUsd: 0,
  };
  const insufficient = await dispatch(avatar, { ...args, eligibleAgentIds: agents.slice(0, 2) });
  expect(insufficient.status).toBe(400);
  expect((await insufficient.json()).message).toContain('FAHRN_VOTE_NO_QUORUM');
  expect(readProviderUsage(avatar, endpoint)).toEqual({ calls: 0, settled: 0, units: 0, receipts: 0 });

  const response = await dispatch(avatar, { ...args, eligibleAgentIds: agents });
  const data = await response.json();
  const code = String(data.message ?? '').match(/FAHRN_VOTE_[A-Z_]+/)?.[0];
  expect(response.status, code ?? 'Voting dispatch').toBe(200);
  const result = data.result;
  expect(result.finalAnswer.trim()).toBe('25');
  expect(result.winningAgentId).toBe(agents[0]);
  expect(result.agentPlans.map(plan => plan.plan.trim())).toEqual(['25', '25', '25']);
  await expect.poll(() => readProviderUsage(avatar, endpoint), { timeout: 20000 })
    .toEqual({ calls: 3, settled: 3, units: result.tokensUsedTotal, receipts: 3 });
});

test('runs the browser Auto action and displays the resolved dispatch mode', async ({ page }) => {
  test.setTimeout(190000);
  page.setDefaultTimeout(150000);
  const avatar = await createAvatar();
  const taskType = 'code';
  await registerAgent(avatar, 'track10-auto-' + randomUUID(), { [taskType]: 0.99 });
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  await page.getByLabel('Dispatch Mode').selectOption('auto');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const problem = 'What number does this JavaScript print? console.log(25); Reply with only the number.';
  await page.getByLabel('Problem').fill(problem);

  const endpoint = '/v1/fahrn/solve';
  const response = await observePendingAction(
    page, '/web6' + endpoint, page.getByRole('button', { name: 'Solve Now' }),
    () => expect(page.locator('#f-sbt')).toContainText('mode=auto'));
  expect(response.request().postDataJSON()).toMatchObject({ mode: 'auto', taskType, problem });
  const { result } = await response.json();
  expect(result.taskTypeClassified).toBe(taskType);
  expect(String(result.modeUsed).toLowerCase()).toBe('serial');
  expect(result.answer).toMatch(/\b25\b/);
  await expect(page.locator('#fm-mode')).toHaveText(/^serial$/i);
  await expect(page.locator('#f-out')).toHaveText(result.answer);
  await expect.poll(() => readProviderUsage(avatar, endpoint), { timeout: 20000 })
    .toEqual({ calls: 1, settled: 1, units: result.totalTokensUsed, receipts: 1 });
  expect(hostedAttempts).toEqual([]);
});

test('assigns distinct decomposed subproblems and returns both answers', async () => {
  test.setTimeout(190000);
  const avatar = await createAvatar();
  const taskType = 'track10_decomposition_' + randomUUID();
  const agents = [];
  for (const score of [0.99, 0.98]) {
    agents.push(await registerAgent(avatar, 'track10-decompose-' + randomUUID(), { [taskType]: score }));
  }
  const endpoint = '/v1/reasoning-network/dispatch';
  const response = await dispatch(avatar, {
    problem: 'Perform two independent tasks in order. First task: reply with only the word red. Second task: reply with only the word blue. Keep these separate.',
    taskType, mode: 'decomposed', eligibleAgentIds: agents,
    maxCostUsd: 0, maxTotalTokens: 12000, maxTokensPerAgent: 160,
  });
  const payload = await response.json();
  const code = String(payload.message ?? '').match(/FAHRN_[A-Z_]+/)?.[0];
  expect(response.status, code ?? 'Decomposed dispatch').toBe(200);
  const result = payload.result;
  expect(String(result.modeUsed).toLowerCase()).toBe('decomposed');
  expect(result.agentPlans.map(plan => plan.agentId)).toEqual(agents);
  expect(result.agentPlans.map(plan => plan.plan.trim().toLowerCase())).toEqual(['red', 'blue']);
  expect(result.finalAnswer).toMatch(/Subproblem 1:[^\n]*\nred\n\nSubproblem 2:[^\n]*\nblue/i);
  await expect.poll(() => readProviderUsage(avatar, endpoint), { timeout: 20000 })
    .toEqual({ calls: 3, settled: 3, units: result.tokensUsedTotal, receipts: 3 });
});

test('runs Decomposed from the browser and displays the three completed answers', async ({ page }) => {
  test.setTimeout(220000);
  page.setDefaultTimeout(180000);
  const avatar = await createAvatar();
  const taskType = 'writing';
  for (const score of [0.99, 0.98, 0.97]) {
    await registerAgent(avatar, 'track10-decomposed-browser-' + randomUUID(), { [taskType]: score });
  }
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  await page.getByLabel('Dispatch Mode').selectOption('decomposed');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const problem = 'Perform three independent tasks in order. First task: reply with only the word red. Second task: reply with only the word blue. Third task: reply with only the word green. Keep these separate.';
  await page.getByLabel('Problem').fill(problem);

  const endpoint = '/v1/fahrn/solve';
  const response = await observePendingAction(
    page, '/web6' + endpoint, page.getByRole('button', { name: 'Solve Now' }),
    () => expect(page.locator('#f-sbt')).toContainText('mode=decomposed'));
  expect(response.request().postDataJSON()).toMatchObject({ mode: 'decomposed', taskType, problem });
  const { result, isWarning } = await response.json();
  expect(isWarning).not.toBe(true);
  expect(String(result.modeUsed).toLowerCase()).toBe('decomposed');
  expect(new Set(result.agentsUsed).size).toBe(3);
  const sections = result.answer.split(/\n\n/);
  expect(sections.map(section => section.split('\n').at(-1).trim().toLowerCase())).toEqual(['red', 'blue', 'green']);
  await expect(page.locator('#fm-mode')).toHaveText(/^decomposed$/i);
  await expect(page.locator('#fm-agents')).toHaveText('3');
  await expect(page.locator('#fm-tok')).toHaveText(String(result.totalTokensUsed));
  await expect(page.locator('#f-out')).toHaveText(result.answer);
  for (const agent of result.agentsUsed) await expect(page.locator('#f-trace')).toContainText(agent);
  await expect(page.locator('#f-sbt')).toContainText('Done - ' + result.totalTokensUsed + ' tokens');
  await expectResultLayout(page.locator('#f-out'));
  await expectResultLayout(page.locator('#f-trace'));
  await expect.poll(() => readProviderUsage(avatar, endpoint), { timeout: 20000 })
    .toEqual({ calls: 4, settled: 4, units: result.totalTokensUsed, receipts: 4 });
  expect(hostedAttempts).toEqual([]);
});

for (const [mode, taskType, minimumCalls] of [['parallel', 'architecture', 2], ['debate', 'reasoning', 3]]) {
  test(`runs explicit ${mode} from the browser and displays the settled answer`, async ({ page, expectedNetworkFailures }) => {
    test.setTimeout(250000);
    page.setDefaultTimeout(205000);
    const avatar = await createAvatar();
    for (const score of [0.99, 0.98, 0.97].slice(0, minimumCalls)) {
      await registerAgent(avatar, 'track10-mode-' + randomUUID(), { [taskType]: score });
    }
    let existingGraphId;
    if (mode === 'parallel') {
      const url = 'http://127.0.0.1:18081/v1/holonic-braid/graph/' + taskType;
      const headers = { Authorization: 'Bearer ' + avatar.jwt };
      const stored = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
      const graph = stored.status === 404 ? await fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({ mermaidDiagram: 'graph TD\nA[Review schema] --> B[Apply migration]', generatedByModel: 'Track 10 fixture' }),
        redirect: 'error', signal: AbortSignal.timeout(10000),
      }) : stored;
      expect(graph.status).toBe(200);
      existingGraphId = (await graph.json()).result.id;
      expect(existingGraphId).toMatch(/^[0-9a-f-]{36}$/i);
    }
    const hostedAttempts = await signIn(page, avatar);
    await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
    await page.getByLabel('Dispatch Mode').selectOption(mode);
    await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
    const problem = 'What is 18 plus 7? Give the number and one supporting equation.';
    await page.getByLabel('Problem').fill(problem);
    const endpoint = '/v1/fahrn/solve';
    const response = await observePendingAction(page, '/web6' + endpoint,
      page.getByRole('button', { name: 'Solve Now' }),
      () => expect(page.locator('#f-sbt')).toContainText('mode=' + mode));
    expect(response.request().postDataJSON()).toMatchObject({ mode, taskType, problem });
    const { result } = await response.json();
    expect(result.modeUsed.toLowerCase()).toBe(mode);
    expect(result.answer).toMatch(/\b25\b/);
    if (mode === 'parallel') expect(result).toMatchObject({ braidGraphId: existingGraphId, braidGraphWasReused: true });
    await expect(page.locator('#f-out')).toHaveText(result.answer);
    await expect(page.locator('#fm-mode')).toHaveText(new RegExp('^' + mode + '$', 'i'));
    // Parallel reports the registry agents that actually produced output or used tokens.
    const expectedCalls = mode === 'parallel' ? result.agentsUsed.length : minimumCalls;
    expect(expectedCalls).toBeGreaterThanOrEqual(minimumCalls);
    await expect(page.locator('#fm-agents')).toHaveText(String(result.agentsUsed.length));
    for (const agent of result.agentsUsed) await expect(page.locator('#f-trace')).toContainText(agent);
    await expect.poll(() => readProviderUsage(avatar, endpoint), { timeout: 20000 }).toEqual({
      calls: expectedCalls, settled: expectedCalls, units: result.totalTokensUsed, receipts: expectedCalls,
    });
    if (mode === 'parallel') {
      const token = page.getByLabel('WEB4 session token');
      const problemInput = page.getByLabel('Problem');
      const solve = page.getByRole('button', { name: 'Solve Now' });
      for (const path of [endpoint, '/v1/models', '/v1/reasoning-network/agents']) {
        expectedNetworkFailures.add('http://127.0.0.1:4176/web6' + path);
      }
      await token.fill('invalid-session-token');
      await token.press('Tab');
      await expect(problemInput).not.toHaveValue(problem);
      await expect(page.locator('#f-out')).toBeEmpty();
      await expect(page.locator('#f-trace')).toBeEmpty();
      await problemInput.fill(problem);
      await observePendingAction(page, '/web6' + endpoint, solve, async () => {
        await expect(page.locator('#f-sbt')).toContainText('mode=parallel');
        await token.fill('');
        await token.press('Tab');
      }, 401);
      await expect(page.locator('#f-sb')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeHidden();
    }
    expect(hostedAttempts).toEqual([]);
  });
}

test('runs Voting from the browser and displays the settled consensus', async ({ page }) => {
  test.setTimeout(250000);
  page.setDefaultTimeout(205000);
  const avatar = await createAvatar();
  const taskType = 'writing';
  for (const score of [0.99, 0.98, 0.97]) {
    await registerAgent(avatar, 'track10-vote-browser-' + randomUUID(), { [taskType]: score });
  }
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'FAHRN + OpenServ' }).click();
  await page.getByLabel('Dispatch Mode').selectOption('voting');
  await page.locator('#panel-fahrn').getByLabel('Task Type').selectOption(taskType);
  const problem = 'Reply with only the word amber. Use lowercase and no punctuation.';
  await page.getByLabel('Problem').fill(problem);

  const endpoint = '/v1/fahrn/solve';
  const response = await observePendingAction(
    page, '/web6' + endpoint, page.getByRole('button', { name: 'Solve Now' }),
    () => expect(page.locator('#f-sbt')).toContainText('mode=voting'));
  expect(response.request().postDataJSON()).toMatchObject({ mode: 'voting', taskType, problem });
  const { result } = await response.json();
  expect(String(result.modeUsed).toLowerCase()).toBe('voting');
  expect(result.answer.trim()).toBe('amber');
  const agreeingBallots = result.reasoningTrace.split('\n\n')
    .filter(ballot => ballot.split('\n').at(-1).trim() === 'amber');
  expect(agreeingBallots.length).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#fm-mode')).toHaveText(/^voting$/i);
  await expect(page.locator('#fm-tok')).toHaveText(String(result.totalTokensUsed));
  await expect(page.locator('#f-out')).toHaveText(result.answer);
  await expect(page.locator('#f-trace')).toHaveText(result.reasoningTrace);
  await expect(page.locator('#f-sbt')).toContainText('Done - ' + result.totalTokensUsed + ' tokens');

  await expect.poll(() => {
    const measured = readProviderUsage(avatar, endpoint);
    return measured.calls >= agreeingBallots.length && measured.calls === measured.settled
      && measured.calls === measured.receipts && measured.units === result.totalTokensUsed;
  }, { timeout: 20000 }).toBe(true);
  expect(hostedAttempts).toEqual([]);
});
