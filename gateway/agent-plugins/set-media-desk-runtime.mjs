// Restrict the downstream compatibility exception to the tested plugin and runtime.
import { readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
const pkg = JSON.parse(readFileSync(file, 'utf8'))
const upstream = '>=0.2.1-rc.5 <0.3.0'
const supported = upstream + ' || 0.4.0-rc.1'
if (pkg.name !== 'dsh-media-desk' || pkg.version !== '2.7.2' ||
    ![upstream, supported].includes(pkg.engines?.dsh)) {
  throw new Error('Recheck the Media Desk runtime compatibility patch before updating')
}
pkg.engines.dsh = supported
writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
