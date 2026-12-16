import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handleVlensEgress } from './v-lens.mjs';

/**
 * Invoke the capability with a minimal response double.
 * @param {string} method - HTTP method.
 * @param {string} url - request path.
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>}
 */
async function call(method, url) {
  let status = 0;
  let payload = '';
  const res = {
    headersSent: false,
    writeHead(code) { status = code; this.headersSent = true; },
    end(chunk = '') { payload += chunk; },
    on() {},
  };
  await handleVlensEgress('ns-test', { method, url, headers: {}, on() {}, pipe() {} }, res);
  return { status, body: JSON.parse(payload) };
}

test('exposes generic document OCR beside invoice extraction', async () => {
  const allowed = await call('POST', '/api/documents/extract');
  assert.equal(allowed.status, 401);
  assert.equal(allowed.body.error, 'vos-token-unavailable');
});

test('refuses V-Lens routes outside the capability allowlist', async () => {
  const refused = await call('POST', '/api/documents/delete');
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error, 'route-not-allowed');
});
