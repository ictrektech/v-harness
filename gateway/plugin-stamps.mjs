/**
 * Write the per-package plugin stamp manifest during the image build.
 *
 * The gateway compares each tenant's sync ledger against this manifest, so a
 * launch no longer stat-walks both payload trees on a slow disk.
 * @module v-harness/gateway/plugin-stamps
 */
import { writePluginStamps } from './plugins.mjs'

const [
  pluginRoot = '/opt/v-harness/plugins',
  agentRoot = '/opt/v-harness/agent-plugins',
  out = '/opt/v-harness/plugin-stamps.json',
] = process.argv.slice(2)
const report = await writePluginStamps({ pluginRoot, agentRoot, out })
console.log(`plugin stamps: ${Object.keys(report.client).length} client, ${Object.keys(report.agent).length} agent -> ${out}`)
