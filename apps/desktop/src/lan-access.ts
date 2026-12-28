/** Main-process owner of the optional LAN HTTPS edge for one Desktop process. */

import { writeFile } from 'node:fs/promises'
import { createLanHttpsCertificate, type DesktopLanHttpsCertificate, type DesktopLanHttpsPrivateKeyProtector } from './lan-certificate.ts'
import { LanHttpsIngress } from './lan-ingress.ts'
import type { SetupNetworkExposure } from './setup-wizard-api.ts'

/** State of the LAN HTTPS edge kept by Electron main. */
export interface LanAccessSnapshot {
  readonly state: 'inactive' | 'ready' | 'failed'
  /** Full token login URLs for clipboard or system browser handoff (kept in main only). */
  readonly urls: readonly string[]
  /** Token-free HTTPS URLs safe to display. */
  readonly cleanUrls: readonly string[]
  readonly caCertificate: string | undefined
  readonly errorCode: string | null
}

const EMPTY_SNAPSHOT: LanAccessSnapshot = Object.freeze({
  state: 'inactive', urls: [], cleanUrls: [], caCertificate: undefined, errorCode: null,
})

/**
 * Replace the origin of a login URL with an HTTPS LAN address while preserving path and query.
 * @param baseUrl - token login URL on loopback.
 * @param address - canonical LAN IPv4 literal.
 * @param port - LAN HTTPS listener port.
 * @returns HTTPS login URL.
 */
export function lanLoginUrl(baseUrl: string, address: string, port: number): string {
  const url = new URL(baseUrl)
  return new URL(`${url.pathname || '/'}${url.search}`, `https://${address}:${String(port)}`).href
}

/** Owns certificate and ingress lifecycle for LAN exposure. */
export class DesktopLanAccess {
  private ingress: LanHttpsIngress | undefined
  private ingressTargetPort: number | undefined
  private cachedCertificate: DesktopLanHttpsCertificate | undefined
  private current: LanAccessSnapshot = EMPTY_SNAPSHOT
  private serial: Promise<void> = Promise.resolve()

  /**
   * @param userData - Electron userData directory holding `lan-https` state.
   * @param protector - Electron `safeStorage` private-key protector.
   * @param commonName - local CA subject common name.
   */
  constructor(
    private readonly userData: string,
    private readonly protector: DesktopLanHttpsPrivateKeyProtector,
    private readonly commonName: string,
  ) {}

  /** Current LAN access snapshot. */
  snapshot(): LanAccessSnapshot {
    return this.current
  }

  /**
   * Synchronize LAN edge with settings and the running Host loopback URL.
   * Serialized so rapid toggles never overlap two servers on the same port.
   * @param options - desired state and running Host facts.
   * @returns snapshot after synchronization.
   */
  sync(options: {
    readonly enabled: boolean
    readonly networkExposure: SetupNetworkExposure
    readonly hostUrl: string | undefined
    readonly tokenLoginUrl: string | undefined
    readonly addresses: readonly string[]
  }): Promise<LanAccessSnapshot> {
    const run = this.serial.then(async () => {
      const active = options.enabled && options.networkExposure === 'lan' && options.hostUrl !== undefined
      if (!active) {
        await this.ingress?.stop()
        this.ingress = undefined
        this.ingressTargetPort = undefined
        this.current = EMPTY_SNAPSHOT
        return this.current
      }
      const targetPort = Number(new URL(options.hostUrl).port)
      const loginBase = options.tokenLoginUrl ?? options.hostUrl
      if (options.addresses.length === 0) {
        await this.ingress?.stop()
        this.ingress = undefined
        this.ingressTargetPort = undefined
        this.current = Object.freeze({ state: 'failed', urls: [], cleanUrls: [], caCertificate: this.current.caCertificate, errorCode: 'no-address' })
        return this.current
      }
      try {
        const cert = await this.ensureCertificate(options.addresses)
        const snapshot = this.ingress?.snapshot()
        if (this.ingress !== undefined && (snapshot?.addresses.join(',') !== [...cert.addresses].join(',') || this.ingressTargetPort !== targetPort)) {
          await this.ingress.stop()
          this.ingress = undefined
        }
        if (this.ingress === undefined) {
          this.ingress = new LanHttpsIngress({
            targetPort,
            requestedPort: 0,
            key: cert.key,
            cert: cert.cert,
            caFingerprint: cert.caFingerprint,
            allowedAddresses: cert.addresses,
          })
          this.ingressTargetPort = targetPort
        }
        const ready = await this.ingress.setEnabled(true)
        if (ready.state !== 'ready' || ready.actualPort === null) {
          this.current = Object.freeze({ state: 'failed', urls: [], cleanUrls: [], caCertificate: cert.caCertificate, errorCode: ready.errorCode ?? 'listen-failed' })
          return this.current
        }
        const port = ready.actualPort
        this.current = Object.freeze({
          state: 'ready',
          urls: Object.freeze(cert.addresses.map(address => lanLoginUrl(loginBase, address, port))),
          cleanUrls: Object.freeze(cert.addresses.map(address => `https://${address}:${String(port)}/`)),
          caCertificate: cert.caCertificate,
          errorCode: null,
        })
      } catch (error) {
        await this.ingress?.stop().catch(() => undefined)
        this.ingress = undefined
        this.ingressTargetPort = undefined
        const code = (error as { code?: unknown } | null)?.code
        this.current = Object.freeze({
          state: 'failed', urls: [], cleanUrls: [], caCertificate: this.current.caCertificate,
          errorCode: typeof code === 'string' ? code : 'certificate-unavailable',
        })
      }
      return this.current
    })
    this.serial = run.then(() => undefined, () => undefined)
    return run
  }

  private async ensureCertificate(addresses: readonly string[]): Promise<DesktopLanHttpsCertificate> {
    if (this.cachedCertificate !== undefined
      && this.cachedCertificate.addresses.join(',') === [...addresses].join(',')) return this.cachedCertificate
    const cert = await createLanHttpsCertificate(this.userData, addresses, this.protector, this.commonName)
    this.cachedCertificate = cert
    return cert
  }

  /**
   * Write the local CA certificate PEM to a user-chosen path.
   * @param path - destination file path.
   * @param addresses - LAN addresses used to mint a CA when none was needed yet.
   */
  async exportCertificate(path: string, addresses: readonly string[]): Promise<void> {
    const ca = this.current.caCertificate ?? (await this.ensureCertificate(addresses)).caCertificate
    await writeFile(path, ca, { encoding: 'utf8', mode: 0o644 })
  }

  /** Stop the LAN HTTPS edge; call during quit before exiting. */
  async dispose(): Promise<void> {
    await this.ingress?.stop().catch(() => undefined)
    this.ingress = undefined
    this.ingressTargetPort = undefined
    this.current = EMPTY_SNAPSHOT
  }
}
