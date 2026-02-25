import { describe, it, expect } from 'vitest'
import { openaiCompatibleAdapter } from '../../src/providers/openai-compatible.js'
import {
  AuthenticationError,
  RateLimitError,
  ContentFilterError,
  ContextLengthError,
  InvalidRequestError,
  ProviderError,
} from '../../src/errors.js'
import type { ChatParams, ProviderConfig, ImageParams, SpeechParams } from '../../src/types.js'

const config: ProviderConfig = {
  apiKey: 'sk-test-key',
  baseUrl: 'https://api.openai.com/v1',
}

// --- transformChatRequest ---

describe('transformChatRequest', () => {
  it('transforms a basic chat request', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hello' }],
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(result.method).toBe('POST')
    expect(result.body.model).toBe('gpt-4o')
    expect(result.body.messages).toEqual([{ role: 'user', content: 'Hello' }])
    expect(result.body.stream).toBeUndefined()
    expect(result.body.stream_options).toBeUndefined()
  })

  it('maps maxTokens to max_completion_tokens', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 500,
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.max_completion_tokens).toBe(500)
    expect(result.body.max_tokens).toBeUndefined()
  })

  it('passes temperature and topP', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.7,
      topP: 0.9,
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.temperature).toBe(0.7)
    expect(result.body.top_p).toBe(0.9)
  })

  it('passes stop sequences', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stop: ['END', 'STOP'],
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.stop).toEqual(['END', 'STOP'])
  })

  it('sets stream flags when streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.stream).toBe(true)
    expect(result.body.stream_options).toEqual({ include_usage: true })
    expect(result.stream).toBe(true)
  })

  it('does not set stream flags when not streaming', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: false,
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.stream).toBeUndefined()
    expect(result.body.stream_options).toBeUndefined()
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
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    const content = result.body.messages as Array<{ role: string; content: unknown }>
    expect(content[0].content).toEqual([
      { type: 'text', text: 'What is in this image?' },
      { type: 'image_url', image_url: { url: 'https://example.com/cat.png' } },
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
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    const content = result.body.messages as Array<{ role: string; content: unknown }>
    expect(content[0].content).toEqual([
      { type: 'text', text: 'Describe this' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,abc123' } },
    ])
  })

  it('adds response_format when schema is set', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Give JSON' }],
      schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        strict: true,
        schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
      },
    })
  })

  it('uses config baseUrl', () => {
    const groqConfig: ProviderConfig = {
      apiKey: 'gsk-test',
      baseUrl: 'https://api.groq.com/openai/v1',
    }
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, groqConfig, 'llama-3.1-70b')

    expect(result.url).toBe('https://api.groq.com/openai/v1/chat/completions')
  })

  it('includes all optional params together', () => {
    const params: ChatParams = {
      messages: [{ role: 'system', content: 'Be brief' }, { role: 'user', content: 'Hi' }],
      temperature: 0.5,
      maxTokens: 100,
      topP: 0.8,
      stop: ['END'],
      stream: true,
    }
    const result = openaiCompatibleAdapter.transformChatRequest(params, config, 'gpt-4o')

    expect(result.body.temperature).toBe(0.5)
    expect(result.body.max_completion_tokens).toBe(100)
    expect(result.body.top_p).toBe(0.8)
    expect(result.body.stop).toEqual(['END'])
    expect(result.body.stream).toBe(true)
    expect(result.body.stream_options).toEqual({ include_usage: true })
    expect((result.body.messages as unknown[]).length).toBe(2)
  })
})

// --- transformChatResponse ---

describe('transformChatResponse', () => {
  it('extracts a standard response', () => {
    const raw = {
      id: 'chatcmpl-abc123',
      choices: [{ message: { role: 'assistant', content: 'Hello there!' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }
    const result = openaiCompatibleAdapter.transformChatResponse(raw, 'gpt-4o')

    expect(result.id).toBe('chatcmpl-abc123')
    expect(result.content).toBe('Hello there!')
    expect(result.finishReason).toBe('stop')
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 })
    expect(result.raw).toBe(raw)
  })

  it('maps content_filter finish reason', () => {
    const raw = {
      id: 'chatcmpl-xyz',
      choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'content_filter' }],
      usage: { prompt_tokens: 5, completion_tokens: 0, total_tokens: 5 },
    }
    const result = openaiCompatibleAdapter.transformChatResponse(raw, 'gpt-4o')

    expect(result.finishReason).toBe('content_filter')
  })

  it('maps length finish reason', () => {
    const raw = {
      id: 'chatcmpl-len',
      choices: [{ message: { role: 'assistant', content: 'Truncated...' }, finish_reason: 'length' }],
      usage: { prompt_tokens: 10, completion_tokens: 100, total_tokens: 110 },
    }
    const result = openaiCompatibleAdapter.transformChatResponse(raw, 'gpt-4o')

    expect(result.finishReason).toBe('length')
  })

  it('handles null content gracefully', () => {
    const raw = {
      id: 'chatcmpl-null',
      choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3, completion_tokens: 0, total_tokens: 3 },
    }
    const result = openaiCompatibleAdapter.transformChatResponse(raw, 'gpt-4o')

    expect(result.content).toBe('')
  })

  it('handles missing usage', () => {
    const raw = {
      id: 'chatcmpl-no-usage',
      choices: [{ message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }],
    }
    const result = openaiCompatibleAdapter.transformChatResponse(raw, 'gpt-4o')

    expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 })
  })
})

// --- parseStreamChunk ---

describe('parseStreamChunk', () => {
  it('parses a content delta chunk', () => {
    const chunk = JSON.stringify({
      choices: [{ delta: { content: 'Hello' }, finish_reason: null }],
    })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'content', content: 'Hello' })
  })

  it('parses a finish_reason chunk', () => {
    const chunk = JSON.stringify({
      choices: [{ delta: {}, finish_reason: 'stop' }],
    })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'done', finishReason: 'stop' })
  })

  it('parses a usage chunk', () => {
    const chunk = JSON.stringify({
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
    })
  })

  it('parses a chunk with both finish_reason and usage', () => {
    const chunk = JSON.stringify({
      choices: [{ delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    })
  })

  it('returns null for empty delta (role-only chunk)', () => {
    const chunk = JSON.stringify({
      choices: [{ delta: { role: 'assistant' }, finish_reason: null }],
    })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toBeNull()
  })

  it('returns null for invalid JSON', () => {
    const result = openaiCompatibleAdapter.parseStreamChunk('not json')

    expect(result).toBeNull()
  })

  it('returns null for chunk with no choices', () => {
    const chunk = JSON.stringify({ id: 'chatcmpl-xxx' })
    const result = openaiCompatibleAdapter.parseStreamChunk(chunk)

    expect(result).toBeNull()
  })
})

// --- isStreamDone ---

describe('isStreamDone', () => {
  it('returns true for [DONE]', () => {
    expect(openaiCompatibleAdapter.isStreamDone('[DONE]')).toBe(true)
  })

  it('returns true for [DONE] with whitespace', () => {
    expect(openaiCompatibleAdapter.isStreamDone('  [DONE]  ')).toBe(true)
  })

  it('returns false for normal chunk', () => {
    expect(openaiCompatibleAdapter.isStreamDone('{"choices":[]}')).toBe(false)
  })

  it('returns false for empty string', () => {
    expect(openaiCompatibleAdapter.isStreamDone('')).toBe(false)
  })
})

// --- getHeaders ---

describe('getHeaders', () => {
  it('returns Authorization and Content-Type', () => {
    const headers = openaiCompatibleAdapter.getHeaders({ apiKey: 'sk-test-123' })

    expect(headers).toEqual({
      'Authorization': 'Bearer sk-test-123',
      'Content-Type': 'application/json',
    })
  })

  it('handles missing apiKey gracefully', () => {
    const headers = openaiCompatibleAdapter.getHeaders({})

    expect(headers['Authorization']).toBe('Bearer ')
  })
})

// --- getEndpoint ---

describe('getEndpoint', () => {
  it('returns chat completions endpoint', () => {
    const url = openaiCompatibleAdapter.getEndpoint(config, 'chat', 'gpt-4o')
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
  })

  it('returns image generations endpoint', () => {
    const url = openaiCompatibleAdapter.getEndpoint(config, 'image', 'dall-e-3')
    expect(url).toBe('https://api.openai.com/v1/images/generations')
  })

  it('returns audio speech endpoint', () => {
    const url = openaiCompatibleAdapter.getEndpoint(config, 'speech', 'tts-1')
    expect(url).toBe('https://api.openai.com/v1/audio/speech')
  })

  it('uses custom baseUrl', () => {
    const customConfig: ProviderConfig = { apiKey: 'key', baseUrl: 'https://custom.api.com/v1' }
    const url = openaiCompatibleAdapter.getEndpoint(customConfig, 'chat', 'model')
    expect(url).toBe('https://custom.api.com/v1/chat/completions')
  })

  it('defaults to OpenAI baseUrl when not provided', () => {
    const url = openaiCompatibleAdapter.getEndpoint({ apiKey: 'key' }, 'chat', 'gpt-4o')
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
  })
})

// --- mapError ---

describe('mapError', () => {
  it('maps 401 to AuthenticationError', () => {
    const error = openaiCompatibleAdapter.mapError(401, { error: { message: 'Invalid key' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(AuthenticationError)
    expect(error.message).toBe('Invalid key')
  })

  it('maps 403 to AuthenticationError', () => {
    const error = openaiCompatibleAdapter.mapError(403, { error: { message: 'Forbidden' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(AuthenticationError)
  })

  it('maps 429 to RateLimitError', () => {
    const error = openaiCompatibleAdapter.mapError(429, { error: { message: 'Rate limited' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(RateLimitError)
  })

  it('maps 429 with retryAfter', () => {
    const error = openaiCompatibleAdapter.mapError(429, { error: { message: 'Slow down' }, retryAfter: 5 }, 'gpt-4o')
    expect(error).toBeInstanceOf(RateLimitError)
    expect((error as RateLimitError).retryAfter).toBe(5)
  })

  it('maps 400 with context_length to ContextLengthError', () => {
    const error = openaiCompatibleAdapter.mapError(
      400,
      { error: { message: 'This model has a context_length of 8192 tokens' } },
      'gpt-4o',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with maximum context length to ContextLengthError', () => {
    const error = openaiCompatibleAdapter.mapError(
      400,
      { error: { message: 'maximum context length is 4096' } },
      'gpt-4o',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with content_policy to ContentFilterError', () => {
    const error = openaiCompatibleAdapter.mapError(
      400,
      { error: { message: 'content_policy violation detected' } },
      'gpt-4o',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps 400 with content management policy to ContentFilterError', () => {
    const error = openaiCompatibleAdapter.mapError(
      400,
      { error: { message: 'Blocked by content management policy' } },
      'gpt-4o',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps generic 400 to InvalidRequestError', () => {
    const error = openaiCompatibleAdapter.mapError(
      400,
      { error: { message: 'Bad parameter' } },
      'gpt-4o',
    )
    expect(error).toBeInstanceOf(InvalidRequestError)
  })

  it('maps 500 to ProviderError', () => {
    const error = openaiCompatibleAdapter.mapError(500, { error: { message: 'Internal error' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('maps 502 to ProviderError', () => {
    const error = openaiCompatibleAdapter.mapError(502, { error: { message: 'Bad gateway' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('maps 503 to ProviderError', () => {
    const error = openaiCompatibleAdapter.mapError(503, { error: { message: 'Service unavailable' } }, 'gpt-4o')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('handles body with no error object', () => {
    const error = openaiCompatibleAdapter.mapError(500, { message: 'Oops' }, 'gpt-4o')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Oops')
  })

  it('handles completely unknown body', () => {
    const error = openaiCompatibleAdapter.mapError(500, null, 'gpt-4o')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Unknown error')
  })
})

// --- transformSchema ---

describe('transformSchema', () => {
  it('wraps schema in json_schema response_format', () => {
    const schema = {
      type: 'object',
      properties: { name: { type: 'string' }, age: { type: 'number' } },
      required: ['name', 'age'],
    }
    const result = openaiCompatibleAdapter.transformSchema!(schema, 'gpt-4o')

    expect(result).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        strict: true,
        schema: { ...schema, additionalProperties: false },
      },
    })
  })
})

// --- transformImageRequest ---

describe('transformImageRequest', () => {
  it('transforms a basic image request', () => {
    const params: ImageParams = { prompt: 'A cat painting' }
    const result = openaiCompatibleAdapter.transformImageRequest!(params, config, 'dall-e-3')

    expect(result.url).toBe('https://api.openai.com/v1/images/generations')
    expect(result.method).toBe('POST')
    expect(result.body.model).toBe('dall-e-3')
    expect(result.body.prompt).toBe('A cat painting')
  })

  it('includes optional image params', () => {
    const params: ImageParams = { prompt: 'Sunset', n: 2, size: '1024x1024', quality: 'hd' }
    const result = openaiCompatibleAdapter.transformImageRequest!(params, config, 'dall-e-3')

    expect(result.body.n).toBe(2)
    expect(result.body.size).toBe('1024x1024')
    expect(result.body.quality).toBe('hd')
  })

  it('omits undefined optional params', () => {
    const params: ImageParams = { prompt: 'Test' }
    const result = openaiCompatibleAdapter.transformImageRequest!(params, config, 'dall-e-3')

    expect(result.body.n).toBeUndefined()
    expect(result.body.size).toBeUndefined()
    expect(result.body.quality).toBeUndefined()
  })
})

// --- transformImageResponse ---

describe('transformImageResponse', () => {
  it('extracts images with urls', () => {
    const raw = {
      data: [
        { url: 'https://example.com/img1.png' },
        { url: 'https://example.com/img2.png' },
      ],
    }
    const result = openaiCompatibleAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([
      { url: 'https://example.com/img1.png', base64: undefined },
      { url: 'https://example.com/img2.png', base64: undefined },
    ])
  })

  it('extracts images with base64', () => {
    const raw = {
      data: [{ b64_json: 'iVBORw0KGgo...' }],
    }
    const result = openaiCompatibleAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([
      { url: undefined, base64: 'iVBORw0KGgo...' },
    ])
  })

  it('handles empty data array', () => {
    const raw = { data: [] }
    const result = openaiCompatibleAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([])
  })
})

// --- transformSpeechRequest ---

describe('transformSpeechRequest', () => {
  it('transforms a basic speech request', () => {
    const params: SpeechParams = { input: 'Hello world' }
    const result = openaiCompatibleAdapter.transformSpeechRequest!(params, config, 'tts-1')

    expect(result.url).toBe('https://api.openai.com/v1/audio/speech')
    expect(result.method).toBe('POST')
    expect(result.body.model).toBe('tts-1')
    expect(result.body.input).toBe('Hello world')
  })

  it('includes optional speech params', () => {
    const params: SpeechParams = { input: 'Test', voice: 'alloy', speed: 1.5, responseFormat: 'opus' }
    const result = openaiCompatibleAdapter.transformSpeechRequest!(params, config, 'tts-1')

    expect(result.body.voice).toBe('alloy')
    expect(result.body.speed).toBe(1.5)
    expect(result.body.response_format).toBe('opus')
  })

  it('omits undefined optional params', () => {
    const params: SpeechParams = { input: 'Test' }
    const result = openaiCompatibleAdapter.transformSpeechRequest!(params, config, 'tts-1')

    expect(result.body.voice).toBeUndefined()
    expect(result.body.speed).toBeUndefined()
    expect(result.body.response_format).toBeUndefined()
  })
})

// --- adapter identity ---

describe('adapter identity', () => {
  it('has the correct id', () => {
    expect(openaiCompatibleAdapter.id).toBe('openai-compatible')
  })
})
