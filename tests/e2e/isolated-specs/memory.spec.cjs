'use strict';

const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { test, expect } = require('../fixtures.cjs');
const { createAvatar, observePendingAction, signIn } = require('../isolated-fixtures.cjs');

async function memoryRequest(path, token, method = 'GET', body) {
  const response = await fetch('http://127.0.0.1:18081/v1/holonic-memory' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  expect(response.status, method + ' ' + path + ': ' + (payload.message ?? '')).toBe(200);
  expect(payload.isError).toBe(false);
  return payload.result;
}

test('creates a private holon and propagates only memory permitted by its membrane', async ({ page }) => {
  const avatar = await createAvatar();
  const hostedAttempts = await signIn(page, avatar);
  await page.getByRole('tab', { name: 'Memory Hierarchy', exact: true }).click();

  const stage = page.locator('#m-sbt');
  const earthResponse = await observePendingAction(page, '/web6/v1/holonic-memory/earth',
    page.getByRole('button', { name: 'Load Earth Holon' }),
    () => expect(stage).toHaveText('Loading Earth holon…'));
  const earth = (await earthResponse.json()).result;
  expect(earth.id).toMatch(/^[0-9a-f-]{36}$/i);
  await expect(stage).toHaveText('Earth holon: ' + earth.id);

  const create = page.getByRole('button', { name: 'Create User Holon' });
  const userResponse = await observePendingAction(page, '/web6/v1/holonic-memory/holons',
    create, () => expect(stage).toHaveText('Creating the User holon…'));
  const user = (await userResponse.json()).result;
  expect(user.id).toMatch(/^[0-9a-f-]{36}$/i);
  expect(user.id).not.toBe(earth.id);
  expect(user.parentHolonId).toBe(earth.id);
  await expect(page.getByLabel('Holon ID (from tree above)')).toHaveValue(user.id);
  await expect(stage).toHaveText('User holon: ' + user.id);

  const replay = await observePendingAction(page, '/web6/v1/holonic-memory/holons',
    create, () => expect(stage).toHaveText('Creating the User holon…'));
  expect((await replay.json()).result.id).toBe(user.id);

  const query = 'const rows=db.getSiblingDB("OASISAPI_DEV").getCollection("Holon");' +
    'print(rows.countDocuments({Name:"OpenServDemoUser",CreatedByAvatarId:' + JSON.stringify(avatar.id) + '}));';
  const copyCount = execFileSync('docker', ['exec', 'web6-track10-mongo', 'mongosh',
    '--quiet', '--eval', query], { encoding: 'utf8' }).trim();
  expect(Number(copyCount)).toBe(1);

  const memoryStage = page.locator('#mw-sbt');
  const propagation = await observePendingAction(page, '/web6/v1/holonic-memory/holons/' + user.id + '/propagate-up',
    page.getByRole('button', { name: 'Propagate Up' }),
    () => expect(memoryStage).toHaveText('Propagating permitted memories…'));
  expect((await propagation.json()).result).toBe(0);
  await expect(memoryStage).toContainText('No memories propagated.');

  const ownedPath = '/holons/' + user.id;
  const earthPath = '/holons/' + earth.id;
  const approvedWord = 'approved' + randomUUID().replaceAll('-', '');
  const privateWord = 'private' + randomUUID().replaceAll('-', '');
  for (const [fieldName, value] of [[approvedWord, approvedWord], [privateWord, privateWord]]) {
    expect(await memoryRequest(ownedPath + '/memory', avatar.jwt, 'POST', {
      fieldName, value, retentionPolicy: 'Persistent',
    })).toBe(true);
  }
  expect(await memoryRequest(ownedPath + '/membrane-rule', avatar.jwt, 'PUT', {
    fieldsAllowedToPropagate: [approvedWord],
  })).toBe(true);
  const copied = await observePendingAction(page, '/web6/v1/holonic-memory' + ownedPath + '/propagate-up',
    page.getByRole('button', { name: 'Propagate Up' }),
    () => expect(memoryStage).toHaveText('Propagating permitted memories…'));
  expect((await copied.json()).result).toBe(1);
  await expect(memoryStage).toHaveText('1 memory item propagated across up to 3 parent levels.');
  const visible = await memoryRequest(earthPath + '/memory/search?q=' + approvedWord, avatar.jwt);
  expect(visible.some(({ item }) => item.fieldName === approvedWord && item.value === approvedWord)).toBe(true);
  const excluded = await memoryRequest(earthPath + '/memory/search?q=' + privateWord, avatar.jwt);
  expect(excluded.some(({ item }) => item.fieldName === privateWord || item.value === privateWord)).toBe(false);
  expect(hostedAttempts).toEqual([]);
});
