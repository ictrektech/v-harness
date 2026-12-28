import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETUP_MARKET_INDEX_URL,
  parseSetupWizardSelection,
  validateMarketIndexUrl,
  type SetupWizardSelection,
} from '../src/setup-wizard-api.ts'

const base: SetupWizardSelection = {
  appIcon: 'default',
  marketEnabled: true,
  market: 'official',
  customIndexEnabled: false,
  customIndexUrl: DEFAULT_SETUP_MARKET_INDEX_URL,
  payloadPlugins: { dshmarket: true, 'dsh-im': false },
  remoteControl: false,
  computerUse: true,
  browserAccess: false,
  networkExposure: 'loopback',
}

describe('parseSetupWizardSelection', () => {
  it('normalizes hidden LAN exposure and fills omitted payload plugin defaults', () => {
    const result = parseSetupWizardSelection({ ...base, browserAccess: false, networkExposure: 'lan', payloadPlugins: {} }, ['dshmarket', 'dsh-im'], true)
    expect(result.networkExposure).toBe('loopback')
    expect(result.payloadPlugins).toEqual({ dshmarket: true, 'dsh-im': true })
    expect(Object.isFrozen(result)).toBe(true)
  })

  it('keeps LAN only while browser access is on', () => {
    expect(parseSetupWizardSelection({ ...base, browserAccess: true, networkExposure: 'lan' }, ['dshmarket', 'dsh-im'], true).networkExposure).toBe('lan')
  })

  it('rejects unknown payload plugin names and non-boolean fields', () => {
    expect(() => parseSetupWizardSelection({ ...base, payloadPlugins: { evil: true } }, ['dshmarket', 'dsh-im'], true)).toThrow('unknown plugin')
    expect(() => parseSetupWizardSelection({ ...base, remoteControl: 'yes' }, ['dshmarket', 'dsh-im'], true)).toThrow('remoteControl')
    expect(() => parseSetupWizardSelection({ ...base, appIcon: 'neon' }, ['dshmarket', 'dsh-im'], true)).toThrow('appIcon')
  })

  it('rejects selecting dsh-market when its bundle is not staged', () => {
    expect(() => parseSetupWizardSelection({ ...base, market: 'dsh-market' }, ['dshmarket', 'dsh-im'], false)).toThrow('dsh-market is not available')
  })

  it('validates custom index URLs only when enabled', () => {
    expect(() => validateMarketIndexUrl('ftp://example.com/index.json')).toThrow()
    expect(validateMarketIndexUrl('  https://example.com/index.json  ')).toBe('https://example.com/index.json')
    expect(parseSetupWizardSelection({ ...base, customIndexEnabled: false, customIndexUrl: 'bad url' }, ['dshmarket', 'dsh-im'], true).customIndexUrl).toBe('bad url')
    expect(() => parseSetupWizardSelection({ ...base, customIndexEnabled: true, customIndexUrl: 'bad url' }, ['dshmarket', 'dsh-im'], true)).toThrow()
  })
})
