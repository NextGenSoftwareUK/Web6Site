'use strict';

const { randomUUID } = require('node:crypto');
const { expect } = require('./fixtures.cjs');

async function readSchedule(path, token, method = 'GET') {
  const response = await fetch('http://127.0.0.1:18081' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(method === 'DELETE' ? { 'Idempotency-Key': randomUUID() } : {}),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const envelope = await response.json().catch(() => null);
  const detail = String(envelope?.message ?? envelope?.title ?? '').replace(/eyJ[\w.-]+/g, '[JWT]');
  expect(response.status, method + ' schedule endpoint: ' + detail.slice(0, 150)).toBe(200);
  expect(envelope.isError).toBe(false);
  return envelope.result;
}

module.exports = { readSchedule };
