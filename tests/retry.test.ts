// tests/retry.test.ts
import { describe, it, expect, vi } from 'vitest'
import { withRetry } from '../src/retry.js'
import { RateLimitError, ProviderError, AuthenticationError } from '../src/errors.js'

describe('withRetry', () => {
  it('returns result on first success', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('retries on ProviderError and succeeds', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('retries on RateLimitError and succeeds', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new RateLimitError('rate limited', 'openai', 'gpt-4o'))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('does not retry AuthenticationError', async () => {
    const fn = vi.fn()
      .mockRejectedValue(new AuthenticationError('bad key', 'openai', 'gpt-4o', 401))
    await expect(withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })).rejects.toThrow(AuthenticationError)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('throws after max retries exhausted', async () => {
    const fn = vi.fn()
      .mockRejectedValue(new ProviderError('down', 'openai', 'gpt-4o', 500))
    await expect(withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })).rejects.toThrow(ProviderError)
    expect(fn).toHaveBeenCalledTimes(3) // 1 initial + 2 retries
  })

  it('uses exponential backoff', async () => {
    const delays: number[] = []
    const originalSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      delays.push(ms)
      return originalSetTimeout(fn, 0)
    }) as typeof setTimeout)

    const fnMock = vi.fn()
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockResolvedValue('ok')

    await withRetry(fnMock, { maxRetries: 3, initialDelayMs: 100, backoffMultiplier: 2 })
    expect(delays[0]).toBe(100)
    expect(delays[1]).toBe(200)
    vi.restoreAllMocks()
  })

  it('respects retryAfter on RateLimitError', async () => {
    const delays: number[] = []
    const originalSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      delays.push(ms)
      return originalSetTimeout(fn, 0)
    }) as typeof setTimeout)

    const fnMock = vi.fn()
      .mockRejectedValueOnce(new RateLimitError('rate limited', 'openai', 'gpt-4o', 5))
      .mockResolvedValue('ok')

    await withRetry(fnMock, { maxRetries: 2, initialDelayMs: 100 })
    expect(delays[0]).toBe(5000) // 5 seconds from retryAfter
    vi.restoreAllMocks()
  })
})
