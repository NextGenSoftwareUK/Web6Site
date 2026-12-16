'use strict';

const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, readIsolatedMongo, signIn } = require('../isolated-fixtures.cjs');

test('embeds and writes memory, then retrieves it with a different semantic query', async ({ page }) => {
  const provider = process.env.TRACK10_RECEIPTED_EMBEDDING_PROVIDER;
  expect(Boolean(provider), 'The fixture uses an approved embedding provider with usage receipts').toBe(true);
  const avatar = await createAvatar();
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
  await page.getByLabel('Field Name').fill(field);
  await page.locator('#m-val').fill(value);
  const stage = page.locator('#mw-sbt');
  const write = page.getByRole('button', { name: 'Write Memory' });
  const writeResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/web6' + path + '/memory');
  await observePendingAction(page, '/web6/v1/embed', write,
    () => expect(stage).toHaveText('Embedding the memory value…'));
  const stored = await writeResponse;
  expect(stored.status()).toBe(200);
  expect((await stored.json()).result).toBe(true);
  await expect(stage).toHaveText('Memory stored.');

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
  expect(matches.some(({ item, score }) => item.fieldName === field && item.value === value && Number.isFinite(score))).toBe(true);
  await expect(page.locator('#m-out')).toContainText(value);
  await expect(stage).toContainText('results for "' + question + '"');

  const filter = { UserId: avatar.id, ConsumingService: 'WEB6', MeterCategory: 'ai.tokens' };
  const query = 'const rows=fixture.getCollection("subscription_usage_events").find(' + JSON.stringify(filter) + ').toArray();'
    + 'print(JSON.stringify(rows.map(row => ({provider:String(row.Provider).toLowerCase(),'
    + 'settled:String(row.Status).toLowerCase()==="settled", id:row.ProviderRequestId, units:Number(row.Units)}))));';
  const receipts = JSON.parse(readIsolatedMongo(query));
  expect(receipts.map(row => row.settled && row.units > 0 && row.provider === provider.toLowerCase())).toEqual([true, true]);
  expect(new Set(receipts.map(row => row.id).filter(Boolean)).size).toBe(2);
  expect(hostedAttempts).toEqual([]);
});
