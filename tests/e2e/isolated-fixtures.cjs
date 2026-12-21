'use strict';
const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { expect, expectWaitLayout } = require('./fixtures.cjs');

async function web4(route,body,token){
  const result=await fetch('http://127.0.0.1:18080'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(10000)});
  assert.equal(result.status,200,route);
  return await result.json();
}

function readIsolatedMongo(script) {
  const database = process.env.TRACK10_FIXTURE_DATABASE;
  assert.ok(database, 'The isolated runner supplied MongoDBOASIS.DBName from Development DNA');
  const query = 'const fixture = db.getSiblingDB(' + JSON.stringify(database) + ');' + script;
  return execFileSync('docker', ['exec', 'web6-track10-mongo', 'mongosh', '--quiet', '--eval', query],
    { encoding: 'utf8', timeout: 10000 });
}

async function createAvatar(){
  const mongo = JSON.parse(execFileSync('docker', ['inspect', 'web6-track10-mongo'], { encoding: 'utf8' }))[0];
  assert.equal(mongo.Config.Image, 'mongo:8.0.15', 'Expected isolated MongoDB image');
  assert.equal(mongo.HostConfig.NetworkMode, 'web6-track10-local', 'Expected isolated fixture network');
  assert.ok(Object.hasOwn(mongo.HostConfig.Tmpfs ?? {}, '/data/db'), 'Expected disposable database storage');
  const username='track10_'+randomBytes(8).toString('hex'), password='Owned!'+randomBytes(24).toString('hex');
  const avatar=await web4('/api/avatar/register',{title:'',firstName:'Owned',lastName:'Track Ten',avatarType:'Human',email:username+'@startup.invalid',username,password,confirmPassword:password,acceptTerms:true,suppressVerificationEmail:true});
  assert.ok(avatar.result?.result?.id,'WEB4 registration receipt');
  const query='const row=fixture.getCollection("Avatar").findOne({Username:'+JSON.stringify(username)+'},{VerificationToken:1,_id:0});if(!row?.VerificationToken)quit(2);print(JSON.stringify(row.VerificationToken));';
  const token=JSON.parse(readIsolatedMongo(query));
  const verified=await web4('/api/avatar/verify-email',{token});
  assert.equal(verified.result?.result,true,'WEB4 verification receipt');
  const signed=await web4('/api/avatar/authenticate',{username,password});
  const jwt=signed.result?.result?.jwtToken;
  assert.ok(jwt,'WEB4 login receipt');
  await web4('/api/subscription/checkout/session',{planId:'free'},jwt);
  const subscriptions=await web4('/api/subscription/subscriptions/me',undefined,jwt);
  assert.ok((subscriptions.result??subscriptions).some(s=>s.planId==='free'&&s.status==='active'),'Independent active free plan readback');
  return { id: avatar.result.result.id, username, password, jwt };
}

function grantIsolatedPlan(avatarId, action) {
  const api = '/app/NextGenSoftware.OASIS.API.ONODE.WebAPI';
  const output = execFileSync('docker', ['exec', 'web6-track10-web4', 'dotnet', 'exec',
    '--runtimeconfig', api + '.runtimeconfig.json', '--depsfile', api + '.deps.json',
    '/app/Track10AllowanceFixture.dll', avatarId, action], { encoding: 'utf8', timeout: 15000 });
  return JSON.parse(output.trim().split(/\r?\n/).at(-1)).expiresUtc;
}

async function observePendingAction(page, endpoint, button, expectStage, expectedStatus = 200) {
  let release;
  let reached = false;
  const pending = new Promise(resolve => { release = resolve; });
  const matches = url => url.pathname === endpoint;
  const hold = async route => {
    reached = true;
    await pending;
    if (endpoint === '/web6/v1/agent/run') {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1:4176') throw Error('Unexpected non-isolated request');
      await route.continue();
    } else await route.fallback();
  };
  await page.route(matches, hold);
  const indicator = page.getByLabel('Request in progress');
  let response;
  try {
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(indicator).toBeVisible();
    await expect(page.locator('#sandbox-wait-time')).toHaveText(/^\d+ s$/);
    await expectWaitLayout(page.getByRole('complementary', { name: 'Request activity' }));
    await expectStage();
    await expect.poll(() => reached, { timeout: 10000 }).toBe(true);
    response = page.waitForResponse(receipt => new URL(receipt.url()).pathname === endpoint);
  } finally {
    release();
  }
  let receipt;
  try {
    receipt = await response;
  } finally {
    await page.unroute(matches, hold);
  }
  const failureCode = receipt.status() === expectedStatus ? '' : await describeHttpFailure(receipt);
  expect(receipt.status(), failureCode || 'Backend response status').toBe(expectedStatus);
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  await expect(indicator).toBeHidden();
  return receipt;
}

async function signIn(page, fixture) {
  const hostedAttempts = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:4176') return route.continue();
    if (url.hostname.endsWith('.oasisomniverse.one')) hostedAttempts.push(url.hostname);
    return route.abort();
  });
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username or email' }).fill(fixture.username);
  await page.getByLabel('Password', { exact: true }).fill(fixture.password);
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  const receipt = await observePendingAction(page, '/web4/api/avatar/authenticate', signIn, () =>
    expect(page.locator('#auth-feedback')).toHaveText('Authenticating with development WEB4…'));
  const authentication = await receipt.json();
  const currentJwt = authentication.result?.result?.jwtToken;
  assert.ok(typeof currentJwt === 'string' && currentJwt.length > 0, 'Browser WEB4 login receipt');
  // Independent readbacks use the browser's current session, including after a new sign-in.
  fixture.jwt = currentJwt;
  await expect(page.locator('#auth-feedback')).toContainText('Signed in as');
  return hostedAttempts;
}

async function registerAgent(avatar, name, categoryScores = {}) {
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
    body: JSON.stringify({ agentName: name, model: 'llama3.2', provider: 'Ollama', categoryScores }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  expect(response.status, String(payload.message ?? '').slice(0, 160)).toBe(200);
  expect(payload.result.agentName).toBe(name);
  return payload.result.id;
}

async function describeHttpFailure(response) {
  const mediaType = await response.headerValue('content-type');
  if (!mediaType?.includes('application/json')) return 'unclassified response';
  try {
    const payload = await response.json();
    const code = payload?.errorCode ?? payload?.code;
    return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,70}$/.test(code) ? code : 'unclassified response';
  } catch (error) {
    if (error instanceof SyntaxError) return 'malformed JSON error response';
    throw error;
  }
}

module.exports = { createAvatar, describeHttpFailure, grantIsolatedPlan, observePendingAction, readIsolatedMongo, registerAgent, signIn, web4 };
