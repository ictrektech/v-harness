import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { get } from 'node:https'
import { afterEach, describe, expect, it } from 'vitest'
import { createLanHttpsCertificate, type DesktopLanHttpsPrivateKeyProtector } from '../src/lan-certificate.ts'
import { LanHttpsIngress } from '../src/lan-ingress.ts'
import { desktopLanAddresses } from '../src/lan-addresses.ts'

const protector: DesktopLanHttpsPrivateKeyProtector = {
  available: true,
  seal: plaintext => Buffer.from(plaintext.map(byte => byte ^ 0x5a)),
  open: sealed => Buffer.from(sealed.map(byte => byte ^ 0x5a)),
}

let root: string | undefined
let httpServer: Server | undefined
let ingress: LanHttpsIngress | undefined

afterEach(async () => {
  if (ingress !== undefined) await ingress.stop()
  ingress = undefined
  if (httpServer !== undefined) await new Promise<void>(resolve => httpServer!.close(() =>{  resolve() }))
  httpServer = undefined
  if (root !== undefined) rmSync(root, { recursive: true, force: true })
  root = undefined
})

function httpsRequest(port: number, hostHeader: string, ca: string, path = '/hello'): Promise<{ status: number; body: string; cookie: string | undefined }> {
  return new Promise((resolve, reject) => {
    const request = get({
      hostname: '127.0.0.1',
      servername: '127.0.0.1',
      port,
      path,
      ca,
      headers: { host: hostHeader },
    }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => { body += chunk })
      response.on('end', () =>{  resolve({ status: response.statusCode ?? 0, body, cookie: response.headers['set-cookie']?.[0] }) })
    })
    request.once('error', reject)
  })
}

describe('LAN HTTPS certificate and ingress', () => {
  it('issues a CA-signed leaf with IP SANs and reuses the protected CA across calls', async () => {
    root = mkdtempSync(join(tmpdir(), 'dsh-lan-ca-'))
    const first = await createLanHttpsCertificate(root, ['192.168.1.20', '10.0.0.5'], protector, 'Test Local CA')
    expect(first.cert).toContain('BEGIN CERTIFICATE')
    expect(first.key).toContain('PRIVATE KEY')
    const second = await createLanHttpsCertificate(root, ['192.168.1.20'], protector, 'Test Local CA')
    expect(second.caCertificate).toBe(first.caCertificate)
    expect(second.caFingerprint).toBe(first.caFingerprint)

    await expect(createLanHttpsCertificate(root, ['not-an-ip'], protector)).rejects.toThrow('not canonical IPv4')
    await expect(createLanHttpsCertificate(root, [], protector)).rejects.toThrow('at least one IPv4')
  })

  it('filters LAN addresses to canonical non-loopback IPv4', () => {
    const addresses = desktopLanAddresses({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true } as never],
      eth0: [
        { address: '192.168.1.20', family: 'IPv4', internal: false } as never,
        { address: '01.2.3.4', family: 'IPv4', internal: false } as never,
        { address: '2001:db8::1', family: 'IPv6', internal: false } as never,
      ],
    })
    expect(addresses).toEqual(['192.168.1.20'])
  })

  it('proxies allowed LAN HTTPS requests to loopback and refuses untrusted hosts', async () => {
    root = mkdtempSync(join(tmpdir(), 'dsh-lan-ingress-'))
    httpServer = createServer((req, res) => {
      res.setHeader('set-cookie', 'session=abc; Path=/')
      res.end(`host=${req.headers.host ?? ''};cookie=${req.headers.cookie ?? ''};path=${req.url ?? ''}`)
    })
    await new Promise<void>(resolve => httpServer!.listen(0, '127.0.0.1', () =>{  resolve() }))
    const address = httpServer.address()
    if (address === null || typeof address === 'string') throw new Error('expected TCP address')
    const cert = await createLanHttpsCertificate(root, ['127.0.0.1'], protector)
    ingress = new LanHttpsIngress({
      targetPort: address.port,
      requestedPort: 0,
      key: cert.key,
      cert: cert.cert,
      caFingerprint: cert.caFingerprint,
      allowedAddresses: ['127.0.0.1'],
    })
    const snapshot = await ingress.setEnabled(true)
    expect(snapshot.state).toBe('ready')
    const port = snapshot.actualPort
    if (port === null) throw new Error('expected bound LAN port')

    const ok = await httpsRequest(port, `127.0.0.1:${String(port)}`, cert.caCertificate, '/hello?x=1')
    expect(ok.status).toBe(200)
    expect(ok.body).toBe(`host=127.0.0.1:${String(port)};cookie=;path=/hello?x=1`)
    expect(ok.cookie).toContain('Secure')

    const untrusted = await httpsRequest(port, '10.99.99.99:443', cert.caCertificate)
    expect(untrusted.status).toBe(403)
    expect(untrusted.body).toBe('forbidden')
  })
})
