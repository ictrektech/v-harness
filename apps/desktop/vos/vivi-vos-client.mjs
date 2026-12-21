import { port } from './vivi-vos-ports.mjs';
import { createHash } from 'node:crypto';

export const workspaceApp = 'com.ictrek.zcode';
export const workspacePath = '/app/' + workspaceApp + '/';
const callback = 'https://app.vos-platform.internal/callback';

export function vosOrigin(input, webPort) {
  const address = String(input ?? '').trim();
  const supplied = address.includes('://');
  const url = new URL(supplied ? address : 'https://' + address);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Enter a VOS IP address or HTTPS origin.');
  }
  const explicit = /:(\d+)\/?$/.exec(address)?.[1];
  url.port = String(port(webPort, port(explicit, 1180)));
  return url.origin;
}

export function certFingerprint(pem) {
  const bytes = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  return createHash('sha256').update(bytes).digest('hex');
}

export async function vosRequest(transport, origin, route, { token, json, form, expectJson = true } = {}) {
  if (!route.startsWith('/') || route.startsWith('//')) throw new Error('Invalid VOS API route.');
  const url = new URL(route, origin);
  if (url.origin !== origin) throw new Error('Invalid VOS API origin.');
  const headers = new Headers({ Accept: 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const send = (signal) => transport(url.href, {
    method: json !== undefined || form ? 'POST' : 'GET',
    redirect: 'error',
    headers,
    body: form ?? (json === undefined ? undefined : JSON.stringify(json)),
    signal,
  });
  // A network handoff can invalidate Electron's first read. Never replay a login or mutation.
  const deadline = AbortSignal.timeout(12000);
  const response = await send(deadline).catch((error) => {
    if (json !== undefined || form || !(deadline.aborted || error.name === 'TimeoutError' ||
        /net::ERR_(NETWORK_CHANGED|CONNECTION_RESET|TIMED_OUT)\b/.test(error.message))) throw error;
    return send(AbortSignal.timeout(12000));
  });
  if (!response.ok) throw new Error('VOS HTTP ' + response.status);
  if (!expectJson) return true;
  const body = await response.json();
  if (body?.code !== undefined && body.code !== 0) throw new Error('VOS error ' + String(body.code).slice(0, 40));
  return body;
}

export function vosOAuthRequest(request, kind) {
  const text = (name, pattern) => {
    const value = request?.[name];
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid VOS OAuth request.');
    return value;
  };
  if (request?.client_id !== workspaceApp) throw new Error('Invalid VOS OAuth client.');
  const identifier = /^[A-Za-z0-9._~-]{16,2048}$/;
  if (kind === 'authorize') return {
    client_id: workspaceApp, response_type: 'code', redirect_uri: callback, scope: 'openid profile email',
    state: text('state', identifier), nonce: text('nonce', identifier),
    code_challenge: text('code_challenge', /^[A-Za-z0-9_-]{43}$/), code_challenge_method: 'S256',
  };
  if (kind === 'token') return new URLSearchParams({
    grant_type: 'authorization_code', client_id: workspaceApp, redirect_uri: callback,
    code: text('code', /^[A-Za-z0-9._~-]{8,2048}$/), code_verifier: text('code_verifier', /^[A-Za-z0-9._~-]{43,128}$/),
  });
  throw new Error('Invalid VOS OAuth operation.');
}
