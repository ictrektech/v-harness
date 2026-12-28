/**
 * Stage the officially published, pre-signed and notarized macOS Computer Use helper from npm
 * into the workspace provider package without compiling Swift.
 * Usage: node scripts/cua-helper/stage-npm.mjs [--package-dir <provider-dir>]
 * Verifies registry sha512 integrity, producer receipt digests, protocol schema equality and,
 * on macOS, Apple codesign, stapled ticket and Gatekeeper acceptance before copying native/bin.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { extract } from 'tar'
import { CUA_ARCHITECTURES, CUA_MANIFEST, readCuaApplication, verifyCuaHelperPayload } from './payload.ts'

const args = process.argv.slice(2)
let providerDir
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--package-dir') providerDir = resolve(args[++i])
  else throw new Error(`Unknown argument: ${args[i]}`)
}
if (providerDir === undefined) {
  const matches = globSync('packages/*/*/package.json')
    .map(file => ({ dir: join(process.cwd(), file, '..'), manifest: JSON.parse(readFileSync(file, 'utf8')) }))
    .filter(entry => entry.manifest.name === '@deepseek-ai/dsh-cua-macos')
  if (matches.length !== 1 || matches[0] === undefined) {
    throw new Error(`Expected exactly one dsh-cua-macos package, found ${matches.length}`)
  }
  providerDir = matches[0].dir
}
const localManifest = JSON.parse(readFileSync(join(providerDir, 'package.json'), 'utf8'))
const packageName = localManifest.name
const version = localManifest.version
if (packageName !== '@deepseek-ai/dsh-cua-macos' || typeof version !== 'string' || version === '') {
  throw new Error(`Invalid provider manifest at ${providerDir}`)
}
const destinationBin = join(providerDir, 'native/bin')
if (existsSync(destinationBin)) throw new Error(`Refusing to overwrite existing ${destinationBin}`)

const registry = (process.env.DSH_DESKTOP_NPM_REGISTRY ?? 'https://registry.npmjs.org/').replace(/\/+$/, '')
const metaResponse = await fetch(`${registry}/${packageName}/${encodeURIComponent(version)}`)
if (!metaResponse.ok) throw new Error(`Registry metadata fetch failed (${metaResponse.status}) for ${packageName}@${version}`)
const meta = await metaResponse.json()
const integrity = meta.dist?.integrity
const tarballUrl = meta.dist?.tarball
if (typeof integrity !== 'string' || !integrity.startsWith('sha512-') || typeof tarballUrl !== 'string') {
  throw new Error(`Registry metadata for ${packageName}@${version} lacks sha512 integrity or tarball URL`)
}
const tarballResponse = await fetch(tarballUrl)
if (!tarballResponse.ok) throw new Error(`Tarball download failed (${tarballResponse.status}): ${tarballUrl}`)
const tarballBytes = Buffer.from(await tarballResponse.arrayBuffer())
const actualIntegrity = `sha512-${createHash('sha512').update(tarballBytes).digest('base64')}`
if (actualIntegrity !== integrity) throw new Error(`Tarball integrity mismatch for ${packageName}@${version}`)

const scratch = mkdtempSync(join(tmpdir(), 'cua-npm-stage-'))
try {
  const archive = join(scratch, 'provider.tgz')
  writeFileSync(archive, tarballBytes)
  const unpacked = join(scratch, 'unpacked')
  mkdirSync(unpacked)
  await extract({
    cwd: unpacked, file: archive, strict: true,
    filter: (path, entry) => {
      if (!path.startsWith('package/') || path.split('/').includes('..')
        || !['File', 'Directory'].includes(entry.type)) {
        throw new Error(`Unsafe or unsupported tarball entry: ${path} (${entry.type})`)
      }
      return path === `package/${CUA_MANIFEST}` || path === 'package/native/protocol.schema.json'
        || path.startsWith('package/native/bin/')
    },
  })
  const payloadRoot = join(unpacked, 'package')
  const workspaceSchema = join(providerDir, 'native/protocol.schema.json')
  if (!existsSync(workspaceSchema)
    || !readFileSync(workspaceSchema).equals(readFileSync(join(payloadRoot, 'native/protocol.schema.json')))) {
    throw new Error(`npm ${packageName}@${version} protocol.schema.json does not match workspace protocol`)
  }
  const manifest = JSON.parse(readFileSync(join(payloadRoot, CUA_MANIFEST), 'utf8'))
  if (manifest.version !== version) throw new Error(`Helper manifest version ${manifest.version} does not match package ${version}`)
  verifyCuaHelperPayload(payloadRoot, { sourceDigest: manifest.sourceDigest, architectures: CUA_ARCHITECTURES })

  for (const entry of manifest.applications) {
    const { application } = readCuaApplication(join(payloadRoot, 'native/bin', `darwin-${entry.architecture}`))
    if (process.platform === 'darwin') {
      execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', application], { stdio: 'inherit' })
      execFileSync('/usr/bin/xcrun', ['stapler', 'validate', application], { stdio: 'inherit' })
      execFileSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=4', application], { stdio: 'inherit' })
    }
  }

  mkdirSync(join(providerDir, 'native'), { recursive: true })
  cpSync(join(payloadRoot, 'native/bin'), destinationBin, { recursive: true })
  cpSync(join(payloadRoot, CUA_MANIFEST), join(providerDir, CUA_MANIFEST))
  console.log(`Staged npm ${packageName}@${version} helper (team ${manifest.teamId}) into ${providerDir}`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
