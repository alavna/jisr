// src/retry.ts
import { isRetryable, RateLimitError } from './errors.js'
import type { RetryConfig } from './types.js'

const DEFAULT_RETRY: Required<RetryConfig> = {
  maxRetries: 2,
  initialDelayMs: 500,
  maxDelayMs: 8000,
  backoffMultiplier: 2,
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  config?: RetryConfig
): Promise<T> {
  const opts = { ...DEFAULT_RETRY, ...config }
  let lastError: unknown

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (!isRetryable(error) || attempt === opts.maxRetries) {
        throw error
      }
      const delay = error instanceof RateLimitError && error.retryAfter
        ? error.retryAfter * 1000
        : Math.min(opts.initialDelayMs * opts.backoffMultiplier ** attempt, opts.maxDelayMs)
      await sleep(delay)
    }
  }

  throw lastError
}
