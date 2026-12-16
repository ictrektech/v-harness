/**
 * Per-tenant V-Lens recognition endpoint.
 *
 * The agent never sees a VOS token: the gateway adds the tenant's Authorization
 * header and exposes stateless invoice recognition, generic document OCR, the
 * OCR model list, and health. Recognition policies, retries and fallback stay in
 * the caller (the reimbursement skill for invoices, the ocr skill for generic
 * documents).
 *
 * @module v-harness/gateway/v-lens
 */

import { createServer, request as httpRequest } from 'node:http';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';

import { accessTokenFor } from './vos-token-store.mjs';
import { runUserHelper } from './instances.mjs';
import { listenOnSocket } from './socket-path.mjs';

const DEFAULT_VLENS_URL = 'http://172.17.0.1:1182/app/com.ictrek.v-lens';
const VLENS_URL = (process.env.VH_VLENS_URL ?? DEFAULT_VLENS_URL).replace(/\/+$/, '');
const VLENS_BASE = new URL(VLENS_URL);
export const SOCKET_NAME = 'v-lens.sock';
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 300_000;

/** Routes the capability exposes; everything else is refused locally. */
export const ROUTES = [
  { method: 'POST', path: /^\/api\/invoices\/extract$/ },
  { method: 'GET', path: /^\/api\/invoices\/ocr-models$/ },
  { method: 'POST', path: /^\/api\/documents\/extract$/ },
  { method: 'GET', path: /^\/api\/health$/ },
];

const RESPONSE_HEADERS = new Set(['content-type', 'content-length']);

/** @type {Map<string, Promise<import('node:http').Server>>} */
const capabilities = new Map();

function json(res, status, payload) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.byteLength),
  });
  res.end(body);
}

async function forward(namespace, req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const method = req.method ?? 'GET';
  if (!ROUTES.some((route) => route.method === method && route.path.test(url.pathname))) {
    json(res, 403, { error: 'route-not-allowed', message: '该路径不在 V-Lens 识别能力范围内' });
    return;
  }
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    json(res, 413, { error: 'file-too-large', message: '上传文件超过 10MB' });
    return;
  }
  const token = await accessTokenFor(namespace);
  if (!token) {
    json(res, 401, { error: 'vos-token-unavailable', message: 'VOS 登录已过期，请刷新页面后重试' });
    return;
  }

  const upstream = httpRequest({
    protocol: VLENS_BASE.protocol,
    hostname: VLENS_BASE.hostname,
    port: VLENS_BASE.port || undefined,
    method,
    path: `${VLENS_BASE.pathname.replace(/\/+$/, '')}${url.pathname}${url.search}`,
    headers: {
      authorization: `Bearer ${token}`,
      accept: req.headers.accept ?? 'application/json',
      ...(req.headers['content-type'] ? { 'content-type': String(req.headers['content-type']) } : {}),
      ...(req.headers['content-length'] ? { 'content-length': String(req.headers['content-length']) } : {}),
    },
  }, (upstreamRes) => {
    const headers = {};
    for (const [name, value] of Object.entries(upstreamRes.headers)) {
      if (value === undefined || !RESPONSE_HEADERS.has(name)) continue;
      headers[name] = Array.isArray(value) ? value.join(', ') : value;
    }
    res.writeHead(upstreamRes.statusCode ?? 502, headers);
    upstreamRes.pipe(res);
    upstreamRes.on('error', () => res.destroy());
  });

  upstream.setTimeout(UPSTREAM_TIMEOUT_MS, () => upstream.destroy(new Error('V-Lens 识别超时')));
  upstream.on('error', (error) => {
    console.error(`v-lens upstream failed (${method} ${url.pathname}):`, error.message);
    if (!res.headersSent) json(res, 502, { error: 'v-lens-unreachable', message: 'V-Lens 暂时不可用' });
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
  if (method === 'GET') upstream.end();
  else req.pipe(upstream);
}

export async function fetchOcrModels(namespace) {
  const token = await accessTokenFor(namespace);
  if (!token) throw new Error('VOS token unavailable');
  const response = await fetch(`${VLENS_URL}/api/invoices/ocr-models`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`V-Lens model list: HTTP ${response.status}`);
  return await response.json();
}

export async function handleVlensEgress(namespace, req, res) {
  await forward(namespace, req, res);
}

async function start(options) {
  const { namespace, linuxName, home, userHelper } = options;
  const socketPath = join(home, '.dsh', SOCKET_NAME);
  const server = createServer((req, res) => {
    void forward(namespace, req, res).catch((error) => {
      console.error(`v-lens capability failed (${namespace}):`, error);
      if (!res.headersSent) json(res, 500, { error: 'capability-failed' });
      else res.destroy();
    });
  });
  server.on('clientError', (_error, socket) => { socket.destroy(); });
  await listenOnSocket(server, socketPath);
  chmodSync(socketPath, 0o600);
  await runUserHelper(userHelper, ['claim', linuxName, socketPath]);
  return server;
}

export async function ensureVlensCapability(options) {
  const existing = capabilities.get(options.subject);
  if (existing) {
    await existing;
    return;
  }
  const starting = start(options);
  capabilities.set(options.subject, starting);
  try {
    await starting;
  } catch (error) {
    capabilities.delete(options.subject);
    throw error;
  }
}

export async function forgetVlensCapability(subject) {
  const existing = capabilities.get(subject);
  if (!existing) return;
  capabilities.delete(subject);
  const server = await existing.catch(() => undefined);
  await new Promise((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    return undefined;
  });
}

export async function closeVlensCapabilities() {
  await Promise.allSettled([...capabilities.keys()].map((subject) => forgetVlensCapability(subject)));
}
