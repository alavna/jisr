import { describe, it, expect } from 'vitest'
import { anthropicAdapter } from '../../src/providers/anthropic.js'
import {
  AuthenticationError,
  RateLimitError,
  ContentFilterError,
  ContextLengthError,
  InvalidRequestError,
  ProviderError,
} from '../../src/errors.js'
import type { ChatParams, ProviderConfig } from '../../src/types.js'

const config: ProviderConfig = {
  apiKey: 'sk-ant-test-key',
  baseUrl: 'https://api.anthropic.com',
}

// --- transformChatRequest ---

describe('transformChatRequest', () => {
  it('transforms a basic chat request', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hello' }],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.url).toBe('https://api.anthropic.com/v1/messages')
    expect(result.method).toBe('POST')
    expect(result.body.model).toBe('claude-sonnet-4-20250514')
    expect(result.body.messages).toEqual([{ role: 'user', content: 'Hello' }])
    expect(result.body.max_tokens).toBe(4096)
    expect(result.body.stream).toBeUndefined()
  })

  it('extracts system messages into the system field', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'You are helpful' },
        { role: 'user', content: 'Hello' },
      ],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.system).toBe('You are helpful')
    expect(result.body.messages).toEqual([{ role: 'user', content: 'Hello' }])
  })

  it('joins multiple system messages', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be concise' },
        { role: 'system', content: 'Respond in English' },
        { role: 'user', content: 'Hi' },
      ],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.system).toBe('Be concise\nRespond in English')
  })

  it('does not include system field when no system messages', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.system).toBeUndefined()
  })

  it('defaults max_tokens to 4096 when not provided', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.max_tokens).toBe(4096)
  })

  it('uses provided maxTokens', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 1000,
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.max_tokens).toBe(1000)
  })

  it('passes temperature and topP', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.7,
      topP: 0.9,
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.temperature).toBe(0.7)
    expect(result.body.top_p).toBe(0.9)
  })

  it('maps stop to stop_sequences', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stop: ['END', 'STOP'],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.stop_sequences).toEqual(['END', 'STOP'])
    expect(result.body.stop).toBeUndefined()
  })

  it('sets stream flag when streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.stream).toBe(true)
    expect(result.stream).toBe(true)
  })

  it('does not set stream flag when not streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: false,
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.stream).toBeUndefined()
    expect(result.stream).toBe(false)
  })

  it('transforms multimodal messages with url image', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'What is in this image?' },
          { type: 'image', source: { type: 'url', url: 'https://example.com/cat.png' } },
        ],
      }],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    const msgs = result.body.messages as Array<{ role: string; content: unknown }>
    expect(msgs[0].content).toEqual([
      { type: 'text', text: 'What is in this image?' },
      { type: 'image', source: { type: 'url', url: 'https://example.com/cat.png' } },
    ])
  })

  it('transforms multimodal messages with base64 image', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Describe this' },
          { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'abc123' } },
        ],
      }],
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    const msgs = result.body.messages as Array<{ role: string; content: unknown }>
    expect(msgs[0].content).toEqual([
      { type: 'text', text: 'Describe this' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc123' } },
    ])
  })

  it('injects schema instruction into system prompt', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Give JSON' }],
      schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    const system = result.body.system as string
    expect(system).toContain('You must respond with valid JSON matching this schema:')
    expect(system).toContain('"name"')
    expect(system).toContain('Output ONLY the JSON object')
  })

  it('appends schema instruction to existing system message', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be helpful' },
        { role: 'user', content: 'Give JSON' },
      ],
      schema: { type: 'object', properties: { x: { type: 'number' } } },
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    const system = result.body.system as string
    expect(system).toMatch(/^Be helpful\n\n/)
    expect(system).toContain('You must respond with valid JSON matching this schema:')
  })

  it('uses custom baseUrl', () => {
    const customConfig: ProviderConfig = {
      apiKey: 'key',
      baseUrl: 'https://custom.anthropic.proxy.com',
    }
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = anthropicAdapter.transformChatRequest(params, customConfig, 'claude-sonnet-4-20250514')

    expect(result.url).toBe('https://custom.anthropic.proxy.com/v1/messages')
  })

  it('includes all optional params together', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: 'Hi' },
      ],
      temperature: 0.5,
      maxTokens: 100,
      topP: 0.8,
      stop: ['END'],
      stream: true,
    }
    const result = anthropicAdapter.transformChatRequest(params, config, 'claude-sonnet-4-20250514')

    expect(result.body.temperature).toBe(0.5)
    expect(result.body.max_tokens).toBe(100)
    expect(result.body.top_p).toBe(0.8)
    expect(result.body.stop_sequences).toEqual(['END'])
    expect(result.body.stream).toBe(true)
    expect(result.body.system).toBe('Be brief')
    expect((result.body.messages as unknown[]).length).toBe(1) // system extracted
  })
})

// --- transformChatResponse ---

describe('transformChatResponse', () => {
  it('extracts a standard response', () => {
    const raw = {
      id: 'msg_01XFDUDYJg',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: 'Hello!' }],
      model: 'claude-sonnet-4-20250514',
      stop_reason: 'end_turn',
      usage: { input_tokens: 25, output_tokens: 15 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.id).toBe('msg_01XFDUDYJg')
    expect(result.content).toBe('Hello!')
    expect(result.finishReason).toBe('stop')
    expect(result.usage).toEqual({ promptTokens: 25, completionTokens: 15, totalTokens: 40 })
    expect(result.raw).toBe(raw)
  })

  it('maps end_turn to stop', () => {
    const raw = {
      id: 'msg_1',
      content: [{ type: 'text', text: 'Done' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 3 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.finishReason).toBe('stop')
  })

  it('maps max_tokens to length', () => {
    const raw = {
      id: 'msg_2',
      content: [{ type: 'text', text: 'Truncated...' }],
      stop_reason: 'max_tokens',
      usage: { input_tokens: 10, output_tokens: 100 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.finishReason).toBe('length')
  })

  it('maps stop_sequence to stop', () => {
    const raw = {
      id: 'msg_3',
      content: [{ type: 'text', text: 'Stopped at seq' }],
      stop_reason: 'stop_sequence',
      usage: { input_tokens: 8, output_tokens: 5 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.finishReason).toBe('stop')
  })

  it('joins multiple text blocks', () => {
    const raw = {
      id: 'msg_multi',
      content: [
        { type: 'text', text: 'First part. ' },
        { type: 'text', text: 'Second part.' },
      ],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 20 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.content).toBe('First part. Second part.')
  })

  it('handles empty content array', () => {
    const raw = {
      id: 'msg_empty',
      content: [],
      stop_reason: 'end_turn',
      usage: { input_tokens: 5, output_tokens: 0 },
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.content).toBe('')
  })

  it('handles missing usage', () => {
    const raw = {
      id: 'msg_no_usage',
      content: [{ type: 'text', text: 'Hi' }],
      stop_reason: 'end_turn',
    }
    const result = anthropicAdapter.transformChatResponse(raw, 'claude-sonnet-4-20250514')

    expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 })
  })
})

// --- parseStreamChunk ---

describe('parseStreamChunk', () => {
  it('parses content_block_delta with text_delta', () => {
    const chunk = JSON.stringify({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Hello' },
    })
    const result = anthropicAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'content', content: 'Hello' })
  })

  it('parses message_delta with stop reason and usage', () => {
    const chunk = JSON.stringify({
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 15 },
    })
    const result = anthropicAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      finishReason: 'stop',
      usage: { promptTokens: 0, completionTokens: 15, totalTokens: 15 },
    })
  })

  it('parses message_delta with max_tokens stop reason', () => {
    const chunk = JSON.stringify({
      type: 'message_delta',
      delta: { stop_reason: 'max_tokens' },
      usage: { output_tokens: 100 },
    })
    const result = anthropicAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      finishReason: 'length',
      usage: { promptTokens: 0, completionTokens: 100, totalTokens: 100 },
    })
  })

  it('parses message_start with input token usage', () => {
    const chunk = JSON.stringify({
      type: 'message_start',
      message: {
        id: 'msg_123',
        usage: { input_tokens: 25, output_tokens: 1 },
      },
    })
    const result = anthropicAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'content',
      content: '',
      usage: { promptTokens: 25, completionTokens: 1, totalTokens: 26 },
    })
  })

  it('returns null for invalid JSON', () => {
    const result = anthropicAdapter.parseStreamChunk('not json')
    expect(result).toBeNull()
  })

  it('returns null for unknown event type', () => {
    const chunk = JSON.stringify({ type: 'ping' })
    const result = anthropicAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })

  it('returns null for content_block_delta with non-text delta', () => {
    const chunk = JSON.stringify({
      type: 'content_block_delta',
      delta: { type: 'input_json_delta', partial_json: '{"key":' },
    })
    const result = anthropicAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })
})

// --- isStreamDone ---

describe('isStreamDone', () => {
  it('returns true for message_stop', () => {
    const chunk = JSON.stringify({ type: 'message_stop' })
    expect(anthropicAdapter.isStreamDone(chunk)).toBe(true)
  })

  it('returns false for message_delta', () => {
    const chunk = JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })
    expect(anthropicAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for content_block_delta', () => {
    const chunk = JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } })
    expect(anthropicAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for invalid JSON', () => {
    expect(anthropicAdapter.isStreamDone('not json')).toBe(false)
  })

  it('returns false for empty string', () => {
    expect(anthropicAdapter.isStreamDone('')).toBe(false)
  })
})

// --- getHeaders ---

describe('getHeaders', () => {
  it('returns x-api-key, anthropic-version, and content-type', () => {
    const headers = anthropicAdapter.getHeaders({ apiKey: 'sk-ant-test-123' })

    expect(headers).toEqual({
      'x-api-key': 'sk-ant-test-123',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    })
  })

  it('handles missing apiKey gracefully', () => {
    const headers = anthropicAdapter.getHeaders({})

    expect(headers['x-api-key']).toBe('')
    expect(headers['anthropic-version']).toBe('2023-06-01')
  })
})

// --- getEndpoint ---

describe('getEndpoint', () => {
  it('returns /v1/messages for chat capability', () => {
    const url = anthropicAdapter.getEndpoint(config, 'chat', 'claude-sonnet-4-20250514')
    expect(url).toBe('https://api.anthropic.com/v1/messages')
  })

  it('returns /v1/messages for any capability (Anthropic only has messages)', () => {
    const url = anthropicAdapter.getEndpoint(config, 'image', 'claude-sonnet-4-20250514')
    expect(url).toBe('https://api.anthropic.com/v1/messages')
  })

  it('uses custom baseUrl', () => {
    const customConfig: ProviderConfig = { apiKey: 'key', baseUrl: 'https://proxy.example.com' }
    const url = anthropicAdapter.getEndpoint(customConfig, 'chat', 'claude-sonnet-4-20250514')
    expect(url).toBe('https://proxy.example.com/v1/messages')
  })

  it('defaults to api.anthropic.com when no baseUrl', () => {
    const url = anthropicAdapter.getEndpoint({ apiKey: 'key' }, 'chat', 'claude-sonnet-4-20250514')
    expect(url).toBe('https://api.anthropic.com/v1/messages')
  })
})

// --- mapError ---

describe('mapError', () => {
  it('maps 401 to AuthenticationError', () => {
    const error = anthropicAdapter.mapError(401, { error: { message: 'Invalid API key' } }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(AuthenticationError)
    expect(error.message).toBe('Invalid API key')
  })

  it('maps 403 to AuthenticationError', () => {
    const error = anthropicAdapter.mapError(403, { error: { message: 'Forbidden' } }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(AuthenticationError)
  })

  it('maps 429 to RateLimitError', () => {
    const error = anthropicAdapter.mapError(429, { error: { message: 'Rate limited' } }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(RateLimitError)
  })

  it('maps 400 with "context length" to ContextLengthError', () => {
    const error = anthropicAdapter.mapError(
      400,
      { error: { message: 'prompt is too long: context length exceeded' } },
      'claude-sonnet-4-20250514',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with "too many tokens" to ContextLengthError', () => {
    const error = anthropicAdapter.mapError(
      400,
      { error: { message: 'too many tokens in request' } },
      'claude-sonnet-4-20250514',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with "content" to ContentFilterError', () => {
    const error = anthropicAdapter.mapError(
      400,
      { error: { message: 'content policy violation' } },
      'claude-sonnet-4-20250514',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps 400 with "safety" to ContentFilterError', () => {
    const error = anthropicAdapter.mapError(
      400,
      { error: { message: 'blocked by safety filter' } },
      'claude-sonnet-4-20250514',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps generic 400 to InvalidRequestError', () => {
    const error = anthropicAdapter.mapError(
      400,
      { error: { message: 'Bad parameter' } },
      'claude-sonnet-4-20250514',
    )
    expect(error).toBeInstanceOf(InvalidRequestError)
  })

  it('maps 500 to ProviderError', () => {
    const error = anthropicAdapter.mapError(500, { error: { message: 'Internal error' } }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('maps 529 (overloaded) to ProviderError', () => {
    const error = anthropicAdapter.mapError(529, { error: { message: 'Overloaded' } }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('handles body with no error object', () => {
    const error = anthropicAdapter.mapError(500, { message: 'Oops' }, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Oops')
  })

  it('handles completely unknown body', () => {
    const error = anthropicAdapter.mapError(500, null, 'claude-sonnet-4-20250514')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Unknown error')
  })
})

// --- transformSchema ---

describe('transformSchema', () => {
  it('returns system prompt instruction with schema', () => {
    const schema = {
      type: 'object',
      properties: { name: { type: 'string' }, age: { type: 'number' } },
      required: ['name', 'age'],
    }
    const result = anthropicAdapter.transformSchema!(schema, 'claude-sonnet-4-20250514')

    expect(result.systemInstruction).toContain('You must respond with valid JSON matching this schema:')
    expect(result.systemInstruction).toContain(JSON.stringify(schema))
    expect(result.systemInstruction).toContain('Output ONLY the JSON object, no other text.')
  })
})

// --- adapter identity ---

describe('adapter identity', () => {
  it('has the correct id', () => {
    expect(anthropicAdapter.id).toBe('anthropic')
  })

  it('does not define transformImageRequest', () => {
    expect(anthropicAdapter.transformImageRequest).toBeUndefined()
  })

  it('does not define transformSpeechRequest', () => {
    expect(anthropicAdapter.transformSpeechRequest).toBeUndefined()
  })
})
