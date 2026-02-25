// src/errors.ts

export class JisrError extends Error {
  readonly provider: string
  readonly model: string
  readonly statusCode?: number

  constructor(message: string, provider: string, model: string, statusCode?: number) {
    super(message)
    this.name = 'JisrError'
    this.provider = provider
    this.model = model
    this.statusCode = statusCode
  }
}

export class AuthenticationError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 401) {
    super(message, provider, model, statusCode)
    this.name = 'AuthenticationError'
  }
}

export class RateLimitError extends JisrError {
  readonly retryAfter?: number

  constructor(message: string, provider: string, model: string, retryAfter?: number) {
    super(message, provider, model, 429)
    this.name = 'RateLimitError'
    this.retryAfter = retryAfter
  }
}

export class ContentFilterError extends JisrError {
  constructor(message: string, provider: string, model: string) {
    super(message, provider, model, 400)
    this.name = 'ContentFilterError'
  }
}

export class ContextLengthError extends JisrError {
  readonly maxTokens: number

  constructor(message: string, provider: string, model: string, maxTokens: number) {
    super(message, provider, model, 400)
    this.name = 'ContextLengthError'
    this.maxTokens = maxTokens
  }
}

export class InvalidRequestError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 400) {
    super(message, provider, model, statusCode)
    this.name = 'InvalidRequestError'
  }
}

export class ProviderError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 500) {
    super(message, provider, model, statusCode)
    this.name = 'ProviderError'
  }
}

export class ModelNotFoundError extends JisrError {
  constructor(model: string) {
    super(`Unknown model or provider: ${model}`, 'unknown', model)
    this.name = 'ModelNotFoundError'
  }
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof RateLimitError) return true
  if (error instanceof ProviderError) return true
  if (error instanceof TypeError && error.message.includes('fetch')) return true
  return false
}
