import { describe, it, expect } from 'vitest'
import { geminiAdapter } from '../../src/providers/gemini.js'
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
  apiKey: 'test-gemini-key',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
}

// --- transformChatRequest ---

describe('transformChatRequest', () => {
  it('transforms a basic chat request', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hello' }],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=test-gemini-key',
    )
    expect(result.method).toBe('POST')
    expect(result.body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hello' }] },
    ])
    expect(result.stream).toBeUndefined()
  })

  it('extracts system messages into systemInstruction', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'You are helpful' },
        { role: 'user', content: 'Hello' },
      ],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.body.systemInstruction).toEqual({
      parts: [{ text: 'You are helpful' }],
    })
    expect(result.body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hello' }] },
    ])
  })

  it('joins multiple system messages', () => {
    const params: ChatParams = {
      messages: [
        { role: 'system', content: 'Be concise' },
        { role: 'system', content: 'Respond in English' },
        { role: 'user', content: 'Hi' },
      ],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.body.systemInstruction).toEqual({
      parts: [{ text: 'Be concise\nRespond in English' }],
    })
  })

  it('does not include systemInstruction when no system messages', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.body.systemInstruction).toBeUndefined()
  })

  it('maps assistant role to model', () => {
    const params: ChatParams = {
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' },
        { role: 'user', content: 'How are you?' },
      ],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const contents = result.body.contents as Array<{ role: string; parts: unknown[] }>
    expect(contents[0].role).toBe('user')
    expect(contents[1].role).toBe('model')
    expect(contents[2].role).toBe('user')
  })

  it('maps temperature and topP to generationConfig', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.7,
      topP: 0.9,
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.temperature).toBe(0.7)
    expect(genConfig.topP).toBe(0.9)
  })

  it('maps maxTokens to generationConfig.maxOutputTokens', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 500,
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.maxOutputTokens).toBe(500)
  })

  it('maps stop to generationConfig.stopSequences', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stop: ['END', 'STOP'],
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.stopSequences).toEqual(['END', 'STOP'])
  })

  it('uses streaming endpoint when stream is true', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.url).toContain(':streamGenerateContent')
    expect(result.url).toContain('alt=sse')
    expect(result.stream).toBe(true)
  })

  it('uses non-streaming endpoint when stream is false', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
      stream: false,
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    expect(result.url).toContain(':generateContent')
    expect(result.url).not.toContain('streamGenerateContent')
    expect(result.url).not.toContain('alt=sse')
    expect(result.stream).toBe(false)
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
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const contents = result.body.contents as Array<{ role: string; parts: unknown[] }>
    expect(contents[0].parts).toEqual([
      { text: 'Describe this' },
      { inlineData: { mimeType: 'image/png', data: 'abc123' } },
    ])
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
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const contents = result.body.contents as Array<{ role: string; parts: unknown[] }>
    expect(contents[0].parts).toEqual([
      { text: 'What is in this image?' },
      { fileData: { mimeType: 'image/jpeg', fileUri: 'https://example.com/cat.png' } },
    ])
  })

  it('sets schema in generationConfig', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Give JSON' }],
      schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    }
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.responseMimeType).toBe('application/json')
    expect(genConfig.responseSchema).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    })
  })

  it('uses custom baseUrl', () => {
    const customConfig: ProviderConfig = {
      apiKey: 'key',
      baseUrl: 'https://custom.gemini.proxy.com',
    }
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'Hi' }],
    }
    const result = geminiAdapter.transformChatRequest(params, customConfig, 'gemini-2.0-flash')

    expect(result.url).toContain('https://custom.gemini.proxy.com/models/')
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
    const result = geminiAdapter.transformChatRequest(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.temperature).toBe(0.5)
    expect(genConfig.maxOutputTokens).toBe(100)
    expect(genConfig.topP).toBe(0.8)
    expect(genConfig.stopSequences).toEqual(['END'])
    expect(result.body.systemInstruction).toEqual({ parts: [{ text: 'Be brief' }] })
    expect(result.stream).toBe(true)
    expect((result.body.contents as unknown[]).length).toBe(1) // system extracted
  })
})

// --- transformChatResponse ---

describe('transformChatResponse', () => {
  it('extracts a standard response', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: 'Hello!' }], role: 'model' },
        finishReason: 'STOP',
      }],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 5,
        totalTokenCount: 15,
      },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')

    expect(result.id).toBe('')
    expect(result.content).toBe('Hello!')
    expect(result.finishReason).toBe('stop')
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 })
    expect(result.raw).toBe(raw)
  })

  it('maps STOP finishReason to stop', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: 'Done' }], role: 'model' },
        finishReason: 'STOP',
      }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3, totalTokenCount: 8 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.finishReason).toBe('stop')
  })

  it('maps MAX_TOKENS finishReason to length', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: 'Truncated...' }], role: 'model' },
        finishReason: 'MAX_TOKENS',
      }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 100, totalTokenCount: 110 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.finishReason).toBe('length')
  })

  it('maps SAFETY finishReason to content_filter', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: '' }], role: 'model' },
        finishReason: 'SAFETY',
      }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 0, totalTokenCount: 5 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.finishReason).toBe('content_filter')
  })

  it('maps RECITATION finishReason to content_filter', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: '' }], role: 'model' },
        finishReason: 'RECITATION',
      }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 0, totalTokenCount: 5 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.finishReason).toBe('content_filter')
  })

  it('joins multi-part content', () => {
    const raw = {
      candidates: [{
        content: {
          parts: [
            { text: 'First part. ' },
            { text: 'Second part.' },
          ],
          role: 'model',
        },
        finishReason: 'STOP',
      }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, totalTokenCount: 30 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.content).toBe('First part. Second part.')
  })

  it('handles empty parts array', () => {
    const raw = {
      candidates: [{
        content: { parts: [], role: 'model' },
        finishReason: 'STOP',
      }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 0, totalTokenCount: 5 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.content).toBe('')
  })

  it('handles missing usageMetadata', () => {
    const raw = {
      candidates: [{
        content: { parts: [{ text: 'Hi' }], role: 'model' },
        finishReason: 'STOP',
      }],
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 })
  })

  it('handles missing candidates', () => {
    const raw = {
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 0, totalTokenCount: 5 },
    }
    const result = geminiAdapter.transformChatResponse(raw, 'gemini-2.0-flash')
    expect(result.content).toBe('')
    expect(result.finishReason).toBe('stop')
  })
})

// --- parseStreamChunk ---

describe('parseStreamChunk', () => {
  it('parses a content chunk', () => {
    const chunk = JSON.stringify({
      candidates: [{
        content: { parts: [{ text: 'Hello' }], role: 'model' },
      }],
    })
    const result = geminiAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({ type: 'content', content: 'Hello' })
  })

  it('parses a chunk with finishReason', () => {
    const chunk = JSON.stringify({
      candidates: [{
        content: { parts: [{ text: ' world' }], role: 'model' },
        finishReason: 'STOP',
      }],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 5,
        totalTokenCount: 15,
      },
    })
    const result = geminiAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      content: ' world',
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    })
  })

  it('parses a chunk with finishReason but no usage', () => {
    const chunk = JSON.stringify({
      candidates: [{
        content: { parts: [{ text: 'end' }], role: 'model' },
        finishReason: 'MAX_TOKENS',
      }],
    })
    const result = geminiAdapter.parseStreamChunk(chunk)

    expect(result).toEqual({
      type: 'done',
      content: 'end',
      finishReason: 'length',
      usage: undefined,
    })
  })

  it('returns null for empty parts', () => {
    const chunk = JSON.stringify({
      candidates: [{
        content: { parts: [], role: 'model' },
      }],
    })
    const result = geminiAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })

  it('returns null for invalid JSON', () => {
    const result = geminiAdapter.parseStreamChunk('not json')
    expect(result).toBeNull()
  })

  it('returns null for chunk with no candidates', () => {
    const chunk = JSON.stringify({ usageMetadata: { promptTokenCount: 5 } })
    const result = geminiAdapter.parseStreamChunk(chunk)
    expect(result).toBeNull()
  })
})

// --- isStreamDone ---

describe('isStreamDone', () => {
  it('always returns false (Gemini streams end by closing)', () => {
    expect(geminiAdapter.isStreamDone('[DONE]')).toBe(false)
  })

  it('returns false for a content chunk', () => {
    const chunk = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Hi' }] } }],
    })
    expect(geminiAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for a chunk with finishReason', () => {
    const chunk = JSON.stringify({
      candidates: [{ content: { parts: [{ text: '' }] }, finishReason: 'STOP' }],
    })
    expect(geminiAdapter.isStreamDone(chunk)).toBe(false)
  })

  it('returns false for empty string', () => {
    expect(geminiAdapter.isStreamDone('')).toBe(false)
  })
})

// --- getHeaders ---

describe('getHeaders', () => {
  it('returns Content-Type and x-goog-api-key', () => {
    const headers = geminiAdapter.getHeaders({ apiKey: 'test-key-123' })

    expect(headers).toEqual({
      'Content-Type': 'application/json',
      'x-goog-api-key': 'test-key-123',
    })
  })

  it('omits x-goog-api-key when apiKey is missing', () => {
    const headers = geminiAdapter.getHeaders({})

    expect(headers).toEqual({
      'Content-Type': 'application/json',
    })
    expect(headers['x-goog-api-key']).toBeUndefined()
  })
})

// --- getEndpoint ---

describe('getEndpoint', () => {
  it('returns generateContent URL for chat (non-streaming)', () => {
    const url = geminiAdapter.getEndpoint(config, 'chat', 'gemini-2.0-flash', false)
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=test-gemini-key',
    )
  })

  it('returns streamGenerateContent URL for chat (streaming)', () => {
    const url = geminiAdapter.getEndpoint(config, 'chat', 'gemini-2.0-flash', true)
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?key=test-gemini-key&alt=sse',
    )
  })

  it('includes model name in URL path', () => {
    const url = geminiAdapter.getEndpoint(config, 'chat', 'gemini-1.5-pro', false)
    expect(url).toContain('/models/gemini-1.5-pro:')
  })

  it('returns generateContent URL for image capability', () => {
    const url = geminiAdapter.getEndpoint(config, 'image', 'gemini-2.0-flash', false)
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=test-gemini-key',
    )
  })

  it('returns generateContent URL for speech capability', () => {
    const url = geminiAdapter.getEndpoint(config, 'speech', 'gemini-2.0-flash', false)
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=test-gemini-key',
    )
  })

  it('uses custom baseUrl', () => {
    const customConfig: ProviderConfig = { apiKey: 'key', baseUrl: 'https://proxy.example.com' }
    const url = geminiAdapter.getEndpoint(customConfig, 'chat', 'gemini-2.0-flash', false)
    expect(url).toBe(
      'https://proxy.example.com/models/gemini-2.0-flash:generateContent?key=key',
    )
  })

  it('defaults to Gemini API URL when no baseUrl', () => {
    const url = geminiAdapter.getEndpoint({ apiKey: 'key' }, 'chat', 'gemini-2.0-flash', false)
    expect(url).toContain('https://generativelanguage.googleapis.com/v1beta/models/')
  })
})

// --- mapError ---

describe('mapError', () => {
  it('maps 401 to AuthenticationError', () => {
    const error = geminiAdapter.mapError(401, { error: { message: 'Invalid API key' } }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(AuthenticationError)
    expect(error.message).toBe('Invalid API key')
  })

  it('maps 403 to AuthenticationError', () => {
    const error = geminiAdapter.mapError(403, { error: { message: 'Forbidden' } }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(AuthenticationError)
  })

  it('maps 429 to RateLimitError', () => {
    const error = geminiAdapter.mapError(429, { error: { message: 'Rate limited' } }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(RateLimitError)
  })

  it('maps 429 with retryAfter', () => {
    const error = geminiAdapter.mapError(429, { error: { message: 'Slow down' }, retryAfter: 5 }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(RateLimitError)
    expect((error as RateLimitError).retryAfter).toBe(5)
  })

  it('maps 400 with "context" to ContextLengthError', () => {
    const error = geminiAdapter.mapError(
      400,
      { error: { message: 'Input exceeds context window limit' } },
      'gemini-2.0-flash',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with "token" to ContextLengthError', () => {
    const error = geminiAdapter.mapError(
      400,
      { error: { message: 'Too many token in request' } },
      'gemini-2.0-flash',
    )
    expect(error).toBeInstanceOf(ContextLengthError)
  })

  it('maps 400 with "safety" to ContentFilterError', () => {
    const error = geminiAdapter.mapError(
      400,
      { error: { message: 'Content blocked by safety settings' } },
      'gemini-2.0-flash',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps 400 with "blocked" to ContentFilterError', () => {
    const error = geminiAdapter.mapError(
      400,
      { error: { message: 'Request blocked due to policy' } },
      'gemini-2.0-flash',
    )
    expect(error).toBeInstanceOf(ContentFilterError)
  })

  it('maps generic 400 to InvalidRequestError', () => {
    const error = geminiAdapter.mapError(
      400,
      { error: { message: 'Bad parameter' } },
      'gemini-2.0-flash',
    )
    expect(error).toBeInstanceOf(InvalidRequestError)
  })

  it('maps 500 to ProviderError', () => {
    const error = geminiAdapter.mapError(500, { error: { message: 'Internal error' } }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('maps 503 to ProviderError', () => {
    const error = geminiAdapter.mapError(503, { error: { message: 'Service unavailable' } }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(ProviderError)
  })

  it('handles body with no error object', () => {
    const error = geminiAdapter.mapError(500, { message: 'Oops' }, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Oops')
  })

  it('handles completely unknown body', () => {
    const error = geminiAdapter.mapError(500, null, 'gemini-2.0-flash')
    expect(error).toBeInstanceOf(ProviderError)
    expect(error.message).toBe('Unknown error')
  })
})

// --- transformSchema ---

describe('transformSchema', () => {
  it('returns responseMimeType and responseSchema', () => {
    const schema = {
      type: 'object',
      properties: { name: { type: 'string' }, age: { type: 'number' } },
      required: ['name', 'age'],
    }
    const result = geminiAdapter.transformSchema!(schema, 'gemini-2.0-flash')

    expect(result).toEqual({
      responseMimeType: 'application/json',
      responseSchema: schema,
    })
  })
})

// --- transformImageRequest ---

describe('transformImageRequest', () => {
  it('transforms a basic image request', () => {
    const params: ImageParams = { prompt: 'A cat painting' }
    const result = geminiAdapter.transformImageRequest!(params, config, 'gemini-2.0-flash')

    expect(result.url).toContain('/models/gemini-2.0-flash:generateContent')
    expect(result.url).toContain('key=test-gemini-key')
    expect(result.method).toBe('POST')
    expect(result.body.contents).toEqual([
      { parts: [{ text: 'A cat painting' }] },
    ])
    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.responseModalities).toEqual(['TEXT', 'IMAGE'])
  })
})

// --- transformImageResponse ---

describe('transformImageResponse', () => {
  it('extracts images from inlineData parts', () => {
    const raw = {
      candidates: [{
        content: {
          parts: [
            { text: 'Here is the image' },
            { inlineData: { mimeType: 'image/png', data: 'base64imagedata' } },
          ],
          role: 'model',
        },
        finishReason: 'STOP',
      }],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 5,
        totalTokenCount: 15,
      },
    }
    const result = geminiAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([
      { base64: 'base64imagedata' },
    ])
    expect(result.usage).toEqual({
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    })
  })

  it('handles response with no image parts', () => {
    const raw = {
      candidates: [{
        content: {
          parts: [{ text: 'No image' }],
          role: 'model',
        },
        finishReason: 'STOP',
      }],
    }
    const result = geminiAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([])
    expect(result.usage).toBeUndefined()
  })

  it('handles empty candidates', () => {
    const raw = { candidates: [] }
    const result = geminiAdapter.transformImageResponse!(raw)

    expect(result.images).toEqual([])
  })
})

// --- transformSpeechRequest ---

describe('transformSpeechRequest', () => {
  it('transforms a basic speech request', () => {
    const params: SpeechParams = { input: 'Hello world' }
    const result = geminiAdapter.transformSpeechRequest!(params, config, 'gemini-2.0-flash')

    expect(result.url).toContain('/models/gemini-2.0-flash:generateContent')
    expect(result.url).toContain('key=test-gemini-key')
    expect(result.method).toBe('POST')
    expect(result.body.contents).toEqual([
      { parts: [{ text: 'Hello world' }] },
    ])
    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.responseModalities).toEqual(['AUDIO'])
  })

  it('includes voice config when voice is specified', () => {
    const params: SpeechParams = { input: 'Test', voice: 'Kore' }
    const result = geminiAdapter.transformSpeechRequest!(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.speechConfig).toEqual({
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: 'Kore',
        },
      },
    })
  })

  it('omits speechConfig when no voice is specified', () => {
    const params: SpeechParams = { input: 'Test' }
    const result = geminiAdapter.transformSpeechRequest!(params, config, 'gemini-2.0-flash')

    const genConfig = result.body.generationConfig as Record<string, unknown>
    expect(genConfig.speechConfig).toBeUndefined()
  })
})

// --- transformSpeechResponse ---

describe('transformSpeechResponse', () => {
  it('extracts audio from response', async () => {
    const responseJson = {
      candidates: [{
        content: {
          parts: [{
            inlineData: {
              mimeType: 'audio/L16',
              data: btoa('fake-audio-data'),
            },
          }],
          role: 'model',
        },
      }],
    }
    const mockResponse = new Response(JSON.stringify(responseJson), {
      headers: { 'content-type': 'application/json' },
    })

    const result = await geminiAdapter.transformSpeechResponse!(mockResponse)

    expect(result.contentType).toBe('audio/L16')
    expect(result.audio).toBeInstanceOf(ArrayBuffer)
    expect(result.audio.byteLength).toBeGreaterThan(0)
  })

  it('defaults to audio/L16 when mimeType is missing', async () => {
    const responseJson = {
      candidates: [{
        content: {
          parts: [{
            inlineData: {
              data: btoa('audio'),
            },
          }],
          role: 'model',
        },
      }],
    }
    const mockResponse = new Response(JSON.stringify(responseJson), {
      headers: { 'content-type': 'application/json' },
    })

    const result = await geminiAdapter.transformSpeechResponse!(mockResponse)
    expect(result.contentType).toBe('audio/L16')
  })
})

// --- adapter identity ---

describe('adapter identity', () => {
  it('has the correct id', () => {
    expect(geminiAdapter.id).toBe('gemini')
  })

  it('defines transformImageRequest', () => {
    expect(geminiAdapter.transformImageRequest).toBeDefined()
  })

  it('defines transformImageResponse', () => {
    expect(geminiAdapter.transformImageResponse).toBeDefined()
  })

  it('defines transformSpeechRequest', () => {
    expect(geminiAdapter.transformSpeechRequest).toBeDefined()
  })

  it('defines transformSpeechResponse', () => {
    expect(geminiAdapter.transformSpeechResponse).toBeDefined()
  })

  it('defines transformSchema', () => {
    expect(geminiAdapter.transformSchema).toBeDefined()
  })
})
