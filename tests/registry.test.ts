// tests/registry.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { resolveProvider, parseModelString, registerAdapter } from '../src/providers/registry.js'
import type { ProviderAdapter } from '../src/providers/types.js'

// Create a minimal stub adapter for testing
function stubAdapter(id: string): ProviderAdapter {
  return {
    id,
    transformChatRequest: () => ({ url: '', method: 'POST' as const, headers: {}, body: {} }),
    transformChatResponse: () => ({ id: '', content: '', finishReason: 'stop' as const, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, raw: null }),
    parseStreamChunk: () => null,
    isStreamDone: () => false,
    getHeaders: () => ({}),
    getEndpoint: () => '',
    mapError: () => new Error('not implemented'),
  }
}

describe('parseModelString', () => {
  it('parses simple prefix/model', () => {
    expect(parseModelString('openai/gpt-4o')).toEqual({ prefix: 'openai', modelId: 'gpt-4o' })
  })

  it('parses anthropic model', () => {
    expect(parseModelString('anthropic/claude-sonnet-4-20250514')).toEqual({
      prefix: 'anthropic', modelId: 'claude-sonnet-4-20250514'
    })
  })

  it('parses openrouter with nested path', () => {
    expect(parseModelString('openrouter/google/gemini-2.5-flash')).toEqual({
      prefix: 'openrouter', modelId: 'google/gemini-2.5-flash'
    })
  })

  it('parses bedrock model', () => {
    expect(parseModelString('bedrock/anthropic.claude-v2')).toEqual({
      prefix: 'bedrock', modelId: 'anthropic.claude-v2'
    })
  })

  it('throws on model without prefix', () => {
    expect(() => parseModelString('gpt-4o')).toThrow()
  })
})

describe('resolveProvider', () => {
  beforeEach(() => {
    // Register stub adapters so resolveProvider can find them
    registerAdapter('openai-compatible', stubAdapter('openai-compatible'))
    registerAdapter('anthropic', stubAdapter('anthropic'))
    registerAdapter('gemini', stubAdapter('gemini'))
    registerAdapter('bedrock', stubAdapter('bedrock'))
  })

  it('resolves openai to openai-compatible', () => {
    const { adapter, modelId } = resolveProvider('openai/gpt-4o')
    expect(adapter.id).toBe('openai-compatible')
    expect(modelId).toBe('gpt-4o')
  })

  it('resolves groq to openai-compatible', () => {
    const { adapter } = resolveProvider('groq/llama-3.3-70b')
    expect(adapter.id).toBe('openai-compatible')
  })

  it('resolves anthropic to anthropic', () => {
    const { adapter } = resolveProvider('anthropic/claude-sonnet-4-20250514')
    expect(adapter.id).toBe('anthropic')
  })

  it('resolves gemini to gemini', () => {
    const { adapter } = resolveProvider('gemini/gemini-2.5-flash')
    expect(adapter.id).toBe('gemini')
  })

  it('throws ModelNotFoundError for unknown prefix', () => {
    expect(() => resolveProvider('fakeprovider/model')).toThrow('Unknown model or provider')
  })

  it('returns correct base URL for openai', () => {
    const { baseUrl } = resolveProvider('openai/gpt-4o')
    expect(baseUrl).toBe('https://api.openai.com/v1')
  })

  it('returns correct base URL for groq', () => {
    const { baseUrl } = resolveProvider('groq/llama-3.3-70b')
    expect(baseUrl).toBe('https://api.groq.com/openai/v1')
  })

  it('preserves nested path for openrouter', () => {
    const { modelId } = resolveProvider('openrouter/google/gemini-2.5-flash')
    expect(modelId).toBe('google/gemini-2.5-flash')
  })
})
