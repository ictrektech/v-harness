/** Minimal typed subset of node-forge used to issue the Desktop LAN CA and leaf certificate. */
declare module 'node-forge' {
  interface ForgeAttribute {
    name?: string
    shortName?: string
    value?: string
  }

  interface ForgeExtension {
    name: string
    cA?: boolean
    pathLenConstraint?: number
    critical?: boolean
    keyCertSign?: boolean
    cRLSign?: boolean
    digitalSignature?: boolean
    keyEncipherment?: boolean
    serverAuth?: boolean
    altNames?: readonly { type: number; ip?: string; value?: string }[]
  }

  interface ForgeCertificate {
    serialNumber: string
    validity: { notBefore: Date; notAfter: Date }
    setSubject(attributes: ForgeAttribute[]): void
    setIssuer(attributes: ForgeAttribute[]): void
    subject: { attributes: ForgeAttribute[] }
    setExtensions(extensions: ForgeExtension[]): void
    publicKey: unknown
    sign(privateKey: unknown, digest: unknown): void
  }

  interface ForgeKeyPair {
    privateKey: unknown
    publicKey: unknown
  }

  const forge: {
    pki: {
      rsa: { generateKeyPair(bits: number): ForgeKeyPair }
      createCertificate(): ForgeCertificate
      certificateFromPem(pem: string): ForgeCertificate
      certificateToPem(certificate: ForgeCertificate): string
      privateKeyFromPem(pem: string): unknown
      privateKeyToPem(privateKey: unknown): string
    }
    md: { sha256: { create(): unknown } }
    util: { bytesToHex(bytes: string): string }
    random: { getBytesSync(count: number): string }
  }
  export = forge
}
