import { describe, expect, it } from 'vitest'
import { storageWarningForUsage } from '../src/main/utils'

describe('storage warning thresholds', () => {
  it('uses the configured 80, 95 and 100 percent boundaries', () => {
    expect(storageWarningForUsage(79, 100)).toBe('none')
    expect(storageWarningForUsage(80, 100)).toBe('warning')
    expect(storageWarningForUsage(94, 100)).toBe('warning')
    expect(storageWarningForUsage(95, 100)).toBe('critical')
    expect(storageWarningForUsage(100, 100)).toBe('full')
  })

  it('does not warn when the limit is disabled', () => {
    expect(storageWarningForUsage(100, null)).toBe('none')
  })
})
