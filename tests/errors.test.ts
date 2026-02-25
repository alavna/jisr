// tests/errors.test.ts
import { describe, it, expect } from 'vitest'
import {
  JisrError, AuthenticationError, RateLimitError,
  ContentFilterError, ContextLengthError,
  InvalidRequestError, ProviderError, ModelNotFoundError,
  isRetryable
} from '../src/errors.js'

describe('JisrError', () => {
  it('creates base error with provider and model', () => {
    const err = new JisrError('something failed', 'openai', 'gpt-4o', 500)
    expect(err.message).toBe('something failed')
    expect(err.provider).toBe('openai')
    expect(err.model).toBe('gpt-4o')
    expect(err.statusCode).toBe(500)
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('JisrError')
  })
})

describe('error subclasses', () => {
  it('AuthenticationError is a JisrError', () => {
    const err = new AuthenticationError('bad key', 'anthropic', 'claude-sonnet-4-20250514', 401)
    expect(err).toBeInstanceOf(JisrError)
    expect(err.name).toBe('AuthenticationError')
    expect(err.statusCode).toBe(401)
  })

  it('RateLimitError includes retryAfter', () => {
    const err = new RateLimitError('rate limited', 'openai', 'gpt-4o', 30)
    expect(err.statusCode).toBe(429)
    expect(err.retryAfter).toBe(30)
  })

  it('ContextLengthError includes maxTokens', () => {
    const err = new ContextLengthError('too long', 'gemini', 'gemini-2.5-flash', 200000)
    expect(err.maxTokens).toBe(200000)
  })

  it('ModelNotFoundError has no statusCode', () => {
    const err = new ModelNotFoundError('unknown/model')
    expect(err.provider).toBe('unknown')
    expect(err.model).toBe('unknown/model')
    expect(err.statusCode).toBeUndefined()
  })
})

describe('isRetryable', () => {
  it('returns true for RateLimitError', () => {
    expect(isRetryable(new RateLimitError('rate limited', 'openai', 'gpt-4o'))).toBe(true)
  })

  it('returns true for ProviderError', () => {
    expect(isRetryable(new ProviderError('server error', 'openai', 'gpt-4o', 500))).toBe(true)
  })

  it('returns false for AuthenticationError', () => {
    expect(isRetryable(new AuthenticationError('bad key', 'openai', 'gpt-4o', 401))).toBe(false)
  })

  it('returns false for InvalidRequestError', () => {
    expect(isRetryable(new InvalidRequestError('bad params', 'openai', 'gpt-4o', 400))).toBe(false)
  })

  it('returns false for ContentFilterError', () => {
    expect(isRetryable(new ContentFilterError('blocked', 'openai', 'gpt-4o'))).toBe(false)
  })

  it('returns false for ContextLengthError', () => {
    expect(isRetryable(new ContextLengthError('too long', 'openai', 'gpt-4o', 128000))).toBe(false)
  })

  it('returns true for generic network errors', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true)
  })

  it('returns false for random errors', () => {
    expect(isRetryable(new Error('something else'))).toBe(false)
  })
})
