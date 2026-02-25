import { describe, it, expect } from 'vitest'
import { bedrockAdapter } from '../../src/providers/bedrock.js'
import {
  AuthenticationError,
  RateLimitError,
  InvalidRequestError,
  ProviderError,
  ContentFilterError,
} from '../../src/errors.js'
import type { ChatParams, ProviderConfig } from '../../src/types.js'

const config: ProviderConfig = {}

// --- transformChatRequest ---

describe('transformChatRequest', () => {
  it('transforms a basic chat request', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hello' }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.url).toBe('')
    expect(result.method).toBe('POST')
    expect(result.headers).toEqual({})
    expect(result.body.modelId).toBe('anthropic.claude-3-5-sonnet-20241022-v2:0')
    expect(result.body.messages).toEqual([
      { role: 'user', content: [{ text: 'Hello' }] },
    ])
    expect(result.body.system).toBeUndefined()
    expect(result.body.inferenceConfig).toBeUndefined()
  })

  it('extracts system messages into the system array', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'You are helpful' },
        { role: 'user', content: 'Hello' },
      ],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.body.system).toEqual([{ text: 'You are helpful' }])
    expect(result.body.messages).toEqual([
      { role: 'user', content: [{ text: 'Hello' }] },
    ])
  })

  it('preserves multiple system messages as separate entries', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be concise' },
        { role: 'system', content: 'Respond in English' },
        { role: 'user', content: 'Hi' },
      ],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.body.system).toEqual([
      { text: 'Be concise' },
      { text: 'Respond in English' },
    ])
  })

  it('does not include system field when no system messages', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.body.system).toBeUndefined()
  })

  it('maps maxTokens into inferenceConfig', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 1000,
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const ic = result.body.inferenceConfig as Record<string, unknown>
    expect(ic.maxTokens).toBe(1000)
  })

  it('maps temperature and topP into inferenceConfig', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.7,
      topP: 0.9,
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const ic = result.body.inferenceConfig as Record<string, unknown>
    expect(ic.temperature).toBe(0.7)
    expect(ic.topP).toBe(0.9)
  })

  it('maps stop to stopSequences in inferenceConfig', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stop: ['END', 'STOP'],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const ic = result.body.inferenceConfig as Record<string, unknown>
    expect(ic.stopSequences).toEqual(['END', 'STOP'])
  })

  it('does not include inferenceConfig when no params are set', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.body.inferenceConfig).toBeUndefined()
  })

  it('transforms multimodal messages with base64 image', () => {
    // btoa('hello') = 'aGVsbG8='
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'What is in this image?' },
          { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aGVsbG8=' } },
        ],
      }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const msgs = result.body.messages as Array<{ role: string; content: unknown[] }>
    expect(msgs[0].content[0]).toEqual({ text: 'What is in this image?' })

    const imgPart = msgs[0].content[1] as Record<string, unknown>
    const image = imgPart.image as Record<string, unknown>
    expect(image.format).toBe('png')
    const source = image.source as Record<string, unknown>
    expect(source.bytes).toBeInstanceOf(Uint8Array)
    // 'hello' decoded
    expect(source.bytes).toEqual(new Uint8Array([104, 101, 108, 108, 111]))
  })

  it('handles JPEG media type correctly', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', mediaType: 'image/jpeg', data: 'AA==' } },
        ],
      }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const msgs = result.body.messages as Array<{ role: string; content: unknown[] }>
    const imgPart = msgs[0].content[0] as Record<string, unknown>
    const image = imgPart.image as Record<string, unknown>
    expect(image.format).toBe('jpeg')
  })

  it('falls back URL images to text description', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'url', url: 'https://example.com/cat.png' } },
        ],
      }],
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const msgs = result.body.messages as Array<{ role: string; content: unknown[] }>
    expect(msgs[0].content[0]).toEqual({ text: '[Image: https://example.com/cat.png]' })
  })

  it('sets stream flag when streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.stream).toBe(true)
  })

  it('does not set stream flag when not streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: false,
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.stream).toBe(false)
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
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.body.system).toEqual([{ text: 'Be brief' }])
    expect(result.body.modelId).toBe('anthropic.claude-3-5-sonnet-20241022-v2:0')
    const ic = result.body.inferenceConfig as Record<string, unknown>
    expect(ic.maxTokens).toBe(100)
    expect(ic.temperature).toBe(0.5)
    expect(ic.topP).toBe(0.8)
    expect(ic.stopSequences).toEqual(['END'])
    expect(result.stream).toBe(true)
    expect((result.body.messages as unknown[]).length).toBe(1)
  })
})

// --- transformChatResponse ---

describe('transformChatResponse', () => {
  it('extracts a standard response', () => {
    const raw = {
      output: {
        message: {
          role: 'assistant',
          content: [{ text: 'Hello!' }],
        },
      },
      stopReason: 'end_turn',
      usage: { inputTokens: 25, outputTokens: 15 },
      metrics: { latencyMs: 1234 },
    }
    const result = bedrockAdapter.transformChatResponse(raw, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.id).toBe('')
    expect(result.content).toBe('Hello!')
    expect(result.finishReason).toBe('stop')
    expect(result.usage).toEqual({ promptTokens: 25, completionTokens: 15, totalTokens: 40 })
    expect(result.raw).toBe(raw)
  })

  it('maps end_turn to stop', () => {
    const raw = {
      output: { message: { content: [{ text: 'Done' }] } },
      stopReason: 'end_turn',
      usage: { inputTokens: 5, outputTokens: 3 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').finishReason).toBe('stop')
  })

  it('maps max_tokens to length', () => {
    const raw = {
      output: { message: { content: [{ text: 'Truncated...' }] } },
      stopReason: 'max_tokens',
      usage: { inputTokens: 10, outputTokens: 100 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').finishReason).toBe('length')
  })

  it('maps stop_sequence to stop', () => {
    const raw = {
      output: { message: { content: [{ text: 'Stopped' }] } },
      stopReason: 'stop_sequence',
      usage: { inputTokens: 8, outputTokens: 5 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').finishReason).toBe('stop')
  })

  it('maps content_filtered to content_filter', () => {
    const raw = {
      output: { message: { content: [{ text: '' }] } },
      stopReason: 'content_filtered',
      usage: { inputTokens: 8, outputTokens: 0 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').finishReason).toBe('content_filter')
  })

  it('joins multiple text blocks', () => {
    const raw = {
      output: {
        message: {
          content: [
            { text: 'First part. ' },
            { text: 'Second part.' },
          ],
        },
      },
      stopReason: 'end_turn',
      usage: { inputTokens: 10, outputTokens: 20 },
    }
    const result = bedrockAdapter.transformChatResponse(raw, 'model')

    expect(result.content).toBe('First part. Second part.')
  })

  it('handles empty content array', () => {
    const raw = {
      output: { message: { content: [] } },
      stopReason: 'end_turn',
      usage: { inputTokens: 5, outputTokens: 0 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').content).toBe('')
  })

  it('handles missing usage', () => {
    const raw = {
      output: { message: { content: [{ text: 'Hi' }] } },
      stopReason: 'end_turn',
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').usage).toEqual({
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    })
  })

  it('extracts usage correctly', () => {
    const raw = {
      output: { message: { content: [{ text: 'Hi' }] } },
      stopReason: 'end_turn',
      usage: { inputTokens: 100, outputTokens: 50 },
    }
    expect(bedrockAdapter.transformChatResponse(raw, 'model').usage).toEqual({
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
    })
  })
})

// --- parseStreamChunk ---

describe('parseStreamChunk', () => {
  it('parses contentBlockDelta with text', () => {
    const chunk = JSON.stringify({
      contentBlockDelta: { delta: { text: 'Hello' } },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'content', content: 'Hello' })
  })

  it('parses messageStop with stopReason', () => {
    const chunk = JSON.stringify({
      messageStop: { stopReason: 'end_turn' },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'done', finishReason: 'stop' })
  })

  it('parses messageStop with max_tokens', () => {
    const chunk = JSON.stringify({
      messageStop: { stopReason: 'max_tokens' },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'done', finishReason: 'length' })
  })

  it('parses metadata with usage', () => {
    const chunk = JSON.stringify({
      metadata: { usage: { inputTokens: 25, outputTokens: 15 }, metrics: { latencyMs: 500 } },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      usage: { promptTokens: 25, completionTokens: 15, totalTokens: 40 },
    })
  })

  it('returns null for metadata without usage', () => {
    const chunk = JSON.stringify({
      metadata: { metrics: { latencyMs: 500 } },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toBeNull()
  })

  it('returns null for contentBlockStart', () => {
    const chunk = JSON.stringify({
      contentBlockStart: { contentBlockIndex: 0, start: { text: '' } },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)

    expect(result).toBeNull()
  })

  it('returns null for invalid JSON', () => {
    const result = bedrockAdapter.parseStreamChunk('not json')
    expect(result).toBeNull()
  })

  it('returns null for unknown event types', () => {
    const chunk = JSON.stringify({ unknownEvent: {} })
    const result = bedrockAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })

  it('returns null for contentBlockDelta without text', () => {
    const chunk = JSON.stringify({
      contentBlockDelta: { delta: { toolUse: { input: '{"key":' } } },
    })
    const result = bedrockAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })
})

// --- isStreamDone ---

describe('isStreamDone', () => {
  it('returns true for messageStop', () => {
    const chunk = JSON.stringify({ messageStop: { stopReason: 'end_turn' } })
    expect(bedrockAdapter.isStreamDone(chunk)).toBe(true)
  })

  it('returns false for contentBlockDelta', () => {
    const chunk = JSON.stringify({ contentBlockDelta: { delta: { text: 'Hi' } } })
    expect(bedrockAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for metadata', () => {
    const chunk = JSON.stringify({ metadata: { usage: { inputTokens: 10, outputTokens: 5 } } })
    expect(bedrockAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for invalid JSON', () => {
    expect(bedrockAdapter.isStreamDone('not json')).toBe(false)
  })

  it('returns false for empty string', () => {
    expect(bedrockAdapter.isStreamDone('')).toBe(false)
  })
})

// --- getHeaders ---

describe('getHeaders', () => {
  it('returns empty object (SDK handles auth)', () => {
    const headers = bedrockAdapter.getHeaders({ apiKey: 'some-key' })
    expect(headers).toEqual({})
  })

  it('returns empty object with no config', () => {
    const headers = bedrockAdapter.getHeaders({})
    expect(headers).toEqual({})
  })
})

// --- getEndpoint ---

describe('getEndpoint', () => {
  it('returns empty string for chat capability', () => {
    const url = bedrockAdapter.getEndpoint(config, 'chat', 'anthropic.claude-3-5-sonnet-20241022-v2:0')
    expect(url).toBe('')
  })

  it('returns empty string for any capability', () => {
    const url = bedrockAdapter.getEndpoint(config, 'image', 'model')
    expect(url).toBe('')
  })
})

// --- mapError ---

describe('mapError', () => {
  it('maps AccessDeniedException to AuthenticationError', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'AccessDeniedException',
      message: 'User is not authorized',
    }, 'model')
    expect(error).toBeInstanceOf(AuthenticationError)
    expect(error.message).toBe('User is not authorized')
  })

  it('maps ThrottlingException to RateLimitError', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'ThrottlingException',
      message: 'Rate exceeded',
    }, 'model')
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error.message).toBe('Rate exceeded')
  })

  it('maps ValidationException to InvalidRequestError', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'ValidationException',
      message: 'Invalid model ID',
    }, 'model')
    expect(error).toBeInstanceOf(InvalidRequestError)
    expect(error.message).toBe('Invalid model ID')
  })

  it('maps ModelTimeoutException to ProviderError with 408', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'ModelTimeoutException',
      message: 'Model timed out',
    }, 'model')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Model timed out')
    expect((error as ProviderError).statusCode).toBe(408)
  })

  it('maps ServiceUnavailableException to ProviderError with 503', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'ServiceUnavailableException',
      message: 'Service unavailable',
    }, 'model')
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).statusCode).toBe(503)
  })

  it('maps InternalServerException to ProviderError with 500', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'InternalServerException',
      message: 'Internal error',
    }, 'model')
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).statusCode).toBe(500)
  })

  it('maps unknown AWS error name to ProviderError', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'SomeNewException',
      message: 'Something happened',
    }, 'model')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Something happened')
  })

  it('falls back to statusCode-based mapping for 401', () => {
    const error = bedrockAdapter.mapError(401, { message: 'Unauthorized' }, 'model')
    expect(error).toBeInstanceOf(AuthenticationError)
  })

  it('falls back to statusCode-based mapping for 429', () => {
    const error = bedrockAdapter.mapError(429, { message: 'Too many requests' }, 'model')
    expect(error).toBeInstanceOf(RateLimitError)
  })

  it('falls back to statusCode-based mapping for 400', () => {
    const error = bedrockAdapter.mapError(400, { message: 'Bad request' }, 'model')
    expect(error).toBeInstanceOf(InvalidRequestError)
  })

  it('maps 400 with content filter message to ContentFilterError', () => {
    const error = bedrockAdapter.mapError(400, { message: 'Blocked by content filter' }, 'model')
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('falls back to statusCode-based mapping for 500', () => {
    const error = bedrockAdapter.mapError(500, { message: 'Server error' }, 'model')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('handles null body', () => {
    const error = bedrockAdapter.mapError(500, null, 'model')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Unknown error')
  })

  it('uses Message field from AWS errors', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'AccessDeniedException',
      Message: 'Access denied via Message field',
    }, 'model')
    expect(error.message).toBe('Access denied via Message field')
  })

  it('uses name as fallback message', () => {
    const error = bedrockAdapter.mapError(0, {
      name: 'AccessDeniedException',
    }, 'model')
    expect(error.message).toBe('AccessDeniedException')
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
    const result = bedrockAdapter.transformSchema!(schema, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    expect(result.systemInstruction).toContain('You must respond with valid JSON matching this schema:')
    expect(result.systemInstruction).toContain(JSON.stringify(schema))
    expect(result.systemInstruction).toContain('Output ONLY the JSON object, no other text.')
  })

  it('injects schema instruction into system prompt via transformChatRequest', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Give JSON' }],
      schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const system = result.body.system as Array<{ text: string }>
    expect(system.length).toBe(1)
    expect(system[0].text).toContain('You must respond with valid JSON matching this schema:')
    expect(system[0].text).toContain('"name"')
  })

  it('appends schema instruction to existing system messages', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be helpful' },
        { role: 'user', content: 'Give JSON' },
      ],
      schema: { type: 'object', properties: { x: { type: 'number' } } },
    }
    const result = bedrockAdapter.transformChatRequest(params, config, 'anthropic.claude-3-5-sonnet-20241022-v2:0')

    const system = result.body.system as Array<{ text: string }>
    expect(system.length).toBe(2)
    expect(system[0].text).toBe('Be helpful')
    expect(system[1].text).toContain('You must respond with valid JSON matching this schema:')
  })
})

// --- adapter identity ---

describe('adapter identity', () => {
  it('has the correct id', () => {
    expect(bedrockAdapter.id).toBe('bedrock')
  })

  it('does not define transformImageRequest', () => {
    expect(bedrockAdapter.transformImageRequest).toBeUndefined()
  })

  it('does not define transformImageResponse', () => {
    expect(bedrockAdapter.transformImageResponse).toBeUndefined()
  })

  it('does not define transformSpeechRequest', () => {
    expect(bedrockAdapter.transformSpeechRequest).toBeUndefined()
  })

  it('does not define transformSpeechResponse', () => {
    expect(bedrockAdapter.transformSpeechResponse).toBeUndefined()
  })
})
