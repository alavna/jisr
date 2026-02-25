// tests/browser.test.ts
import { describe, it, expect } from 'vitest'
import { createJisr, JisrError, AuthenticationError, RateLimitError, ProviderError } from '../src/browser.js'

describe('browser entry point', () => {
  it('exports createJisr', () => {
    expect(typeof createJisr).toBe('function')
  })

  it('exports error classes', () => {
    expect(JisrError).toBeDefined()
    expect(AuthenticationError).toBeDefined()
    expect(RateLimitError).toBeDefined()
    expect(ProviderError).toBeDefined()
  })

  it('creates a jisr instance', () => {
    const jisr = createJisr()
    expect(typeof jisr.chat).toBe('function')
    expect(typeof jisr.stream).toBe('function')
    expect(typeof jisr.getUsage).toBe('function')
    expect(typeof jisr.resetUsage).toBe('function')
  })
})
