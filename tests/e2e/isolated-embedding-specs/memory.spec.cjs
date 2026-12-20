'use strict';

const { randomUUID } = require('node:crypto');
const { test, expect, expectResultLayout } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, readIsolatedMongo, signIn } = require('../isolated-fixtures.cjs');

async function publishVllmRate(token, model) {
  const key = process.env.TRACK10_WEB6_ADMIN_KEY;
  expect(Boolean(key), 'The disposable WEB6 catalogue key is configured').toBe(true);
  const url = 'http://127.0.0.1:18081/v1/admin/config/catalogue';
  const headers = { Authorization: 'Bearer ' + token, 'X-Web6-Admin-Key': key };
  const current = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
  expect(current.status).toBe(200);
  const catalogue = await current.json();
  let entry = catalogue.models.find(item => item.provider.toLowerCase() === 'vllm' && item.id === model);
  if (!entry) {
    entry = {
      id: model, name: 'Track 10 local embedding model', provider: 'VLLM', providerName: 'vLLM',
      minPlan: 'Free', minPlanLabel: 'Free', contextWindow: 512,
      inputPer1kUSD: 0, outputPer1kUSD: 0, capabilities: ['embeddings'],
    };
    catalogue.models.push(entry);
    catalogue.version = 'track10-vllm-' + randomUUID();
    const published = await fetch(url + '/publish', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ catalogue, reason: 'Price the disposable self-hosted Track 10 embedding model at zero' }),
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    expect(published.status).toBe(200);
    expect((await published.json()).activeVersion).toBe(catalogue.version);
  }
  expect(entry).toMatchObject({ minPlan: 'Free', inputPer1kUSD: 0, outputPer1kUSD: 0 });
}

test('embeds and writes memory, then retrieves it with a different semantic query', async ({ page }) => {
  const provider = process.env.TRACK10_RECEIPTED_EMBEDDING_PROVIDER;
  expect(Boolean(provider), 'The fixture uses an approved embedding provider with usage receipts').toBe(true);
  const avatar = await createAvatar();
  if (provider === 'vllm') {
    const model = process.env.TRACK10_VLLM_MODEL;
    expect(Boolean(model), 'The disposable vLLM model is pinned').toBe(true);
    await publishVllmRate(avatar.jwt, model);
  }
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Memory Hierarchy', exact: true }).click();

  const created = await observePendingAction(page, '/web6/v1/holonic-memory/holons',
    page.getByRole('button', { name: 'Create User Holon' }),
    () => expect(page.locator('#m-sbt')).toHaveText('Creating the User holon…'));
  const holonId = (await created.json()).result.id;
  expect(holonId).toMatch(/^[a-f0-9-]{36}$/i);
  const path = '/v1/holonic-memory/holons/' + holonId;

  const field = 'officeLocation';
  const value = 'The team meets on Thursdays in the cobalt conference room.';
  const decoy = { fieldName: 'bicycleStorage', value: 'The bicycle pump is stored beneath the workbench.' };
  const stage = page.locator('#mw-sbt');
  const write = page.getByRole('button', { name: 'Write Memory' });
  async function writeMemory(fieldName, memoryValue) {
    await page.getByLabel('Field Name').fill(fieldName);
    await page.locator('#m-val').fill(memoryValue);
    const writeResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/web6' + path + '/memory');
    await observePendingAction(page, '/web6/v1/embed', write,
      () => expect(stage).toHaveText('Embedding the memory value…'));
    const stored = await writeResponse;
    expect(stored.status()).toBe(200);
    expect((await stored.json()).result).toBe(true);
    await expect(stage).toHaveText('Memory stored.');
  }

  await writeMemory(decoy.fieldName, decoy.value);
  await writeMemory(field, value);

  const readback = await fetch('http://127.0.0.1:18081' + path + '/memory/search?q=officeLocation', {
    headers: { Authorization: 'Bearer ' + avatar.jwt },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  expect(readback.status).toBe(200);
  expect((await readback.json()).result.some(({ item }) => item.fieldName === field && item.value === value)).toBe(true);

  const question = 'Where does the group gather each week?';
  await page.getByLabel('Search query').fill(question);
  const search = await observePendingAction(page, '/web6' + path + '/memory/semantic-search',
    page.getByRole('button', { name: 'Semantic Search' }),
    () => expect(stage).toHaveText('Searching memory by embedding similarity…'));
  const matches = (await search.json()).result;
  expect(matches).toHaveLength(2);
  expect(matches[0].item).toMatchObject({ fieldName: field, value });
  expect(matches[1].item).toMatchObject(decoy);
  expect(matches.every(match => Number.isFinite(match.score))).toBe(true);
  expect(matches[0].score).toBeGreaterThan(matches[1].score);
  await expect(page.locator('#m-out')).toContainText(value);
  await expectResultLayout(page.locator('#m-out'));
  await expect(stage).toContainText('results for "' + question + '"');

  const filter = { UserId: avatar.id, ConsumingService: 'WEB6', MeterCategory: 'ai.tokens' };
  const query = 'const rows=fixture.getCollection("subscription_usage_events").find(' + JSON.stringify(filter) + ').toArray();'
    + 'print(JSON.stringify(rows.map(row => ({provider:String(row.Provider).toLowerCase(),'
    + 'settled:String(row.Status).toLowerCase()==="settled", id:row.ProviderRequestId, units:Number(row.Units)}))));';
  const receipts = JSON.parse(readIsolatedMongo(query));
  expect(receipts.map(row => row.settled && row.units > 0 && row.provider === provider.toLowerCase())).toEqual([true, true, true]);
  expect(new Set(receipts.map(row => row.id).filter(Boolean)).size).toBe(3);
  expect(hostedAttempts).toEqual([]);
});
