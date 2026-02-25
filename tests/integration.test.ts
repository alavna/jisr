// tests/integration.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createJisr,
  JisrError, AuthenticationError, RateLimitError,
  ProviderError, ModelNotFoundError,
  calculateCost, lookupPricing,
} from '../src/index.js'
import type {
  Message, JisrResponse, JisrStreamChunk, Jisr,
  JisrConfig, UsageSummary,
} from '../src/index.js'

// Helper: mock fetch with OpenAI-format response
function mockOpenAIResponse(content: string = 'Hello!') {
  return new Response(JSON.stringify({
    id: 'chatcmpl-test',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  }), { status: 200 })
}

// Helper: mock fetch with Anthropic-format response
function mockAnthropicResponse(content: string = 'Hello!') {
  return new Response(JSON.stringify({
    id: 'msg_test',
    type: 'message',
    content: [{ type: 'text', text: content }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 10, output_tokens: 5 },
  }), { status: 200 })
}

// Helper: mock fetch with Gemini-format response
function mockGeminiResponse(content: string = 'Hello!') {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: content }], role: 'model' }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  }), { status: 200 })
}

// Helper: mock SSE stream
function mockSSEStream(chunks: string[]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`))
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    }
  })
  return new Response(body, { status: 200 })
}

describe('Integration: full flow', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('routes OpenAI model and returns normalized response', async () => {
    fetchMock.mockResolvedValue(mockOpenAIResponse('Test response'))
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const res = await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    expect(res.content).toBe('Test response')
    expect(res.provider).toBe('openai')
    expect(res.model).toBe('openai/gpt-4o')
    expect(res.finishReason).toBe('stop')
    expect(res.usage.promptTokens).toBe(10)
    expect(res.cost.totalCost).toBeGreaterThan(0)
    expect(res.timing.totalMs).toBeGreaterThanOrEqual(0)
  })

  it('routes Anthropic model with correct headers', async () => {
    fetchMock.mockResolvedValue(mockAnthropicResponse('Claude here'))
    const jisr = createJisr({ providers: { anthropic: { apiKey: 'sk-ant-test' } } })
    const res = await jisr.chat('anthropic/claude-sonnet-4-20250514', [{ role: 'user', content: 'hi' }])

    expect(res.content).toBe('Claude here')
    expect(res.provider).toBe('anthropic')

    // Verify headers
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('anthropic.com')
    expect(init.headers['x-api-key']).toBe('sk-ant-test')
    expect(init.headers['anthropic-version']).toBeDefined()
  })

  it('routes Gemini model with API key in URL', async () => {
    fetchMock.mockResolvedValue(mockGeminiResponse('Gemini here'))
    const jisr = createJisr({ providers: { gemini: { apiKey: 'gemini-key' } } })
    const res = await jisr.chat('gemini/gemini-2.5-flash', [{ role: 'user', content: 'hi' }])

    expect(res.content).toBe('Gemini here')
    expect(res.provider).toBe('gemini')

    const [url] = fetchMock.mock.calls[0]
    expect(url).toContain('key=gemini-key')
    expect(url).toContain('gemini-2.5-flash')
  })

  it('routes Groq through OpenAI-compatible adapter', async () => {
    fetchMock.mockResolvedValue(mockOpenAIResponse('Fast response'))
    const jisr = createJisr({ providers: { groq: { apiKey: 'gsk-test' } } })
    const res = await jisr.chat('groq/llama-3.3-70b-versatile', [{ role: 'user', content: 'hi' }])

    expect(res.content).toBe('Fast response')
    expect(res.provider).toBe('groq')

    const [url] = fetchMock.mock.calls[0]
    expect(url).toContain('groq.com')
  })

  it('streaming works end to end', async () => {
    fetchMock.mockResolvedValue(mockSSEStream([
      JSON.stringify({ choices: [{ delta: { content: 'Hello' }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: { content: ' world' }, finish_reason: null }] }),
      JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
      JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }),
    ]))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const stream = await jisr.stream('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    const chunks: JisrStreamChunk[] = []
    for await (const chunk of stream) {
      chunks.push(chunk)
    }

    const contentChunks = chunks.filter(c => c.type === 'content')
    expect(contentChunks.map(c => c.content).join('')).toBe('Hello world')

    const final = await stream.finalResponse()
    expect(final.content).toBe('Hello world')
    expect(final.model).toBe('openai/gpt-4o')
  })

  it('throws ModelNotFoundError for unknown provider', async () => {
    const jisr = createJisr()
    await expect(jisr.chat('unknown/model', [{ role: 'user', content: 'hi' }]))
      .rejects.toThrow(ModelNotFoundError)
  })

  it('throws AuthenticationError on 401', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }))
    const jisr = createJisr({
      providers: { openai: { apiKey: 'bad-key' } },
      retry: { maxRetries: 0 },
    })
    await expect(jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }]))
      .rejects.toThrow(AuthenticationError)
  })

  it('accumulates usage across multiple calls', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(mockOpenAIResponse()))
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })

    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'one' }])
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'two' }])

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(2)
    expect(usage.totalTokens).toBe(30) // 15 * 2
    expect(usage.byProvider['openai'].requests).toBe(2)
    expect(usage.byModel['openai/gpt-4o'].requests).toBe(2)
  })

  it('tracks usage across different providers', async () => {
    fetchMock
      .mockResolvedValueOnce(mockOpenAIResponse())
      .mockResolvedValueOnce(mockAnthropicResponse())

    const jisr = createJisr({
      providers: {
        openai: { apiKey: 'sk-test' },
        anthropic: { apiKey: 'sk-ant-test' },
      }
    })

    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'one' }])
    await jisr.chat('anthropic/claude-sonnet-4-20250514', [{ role: 'user', content: 'two' }])

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(2)
    expect(Object.keys(usage.byProvider)).toContain('openai')
    expect(Object.keys(usage.byProvider)).toContain('anthropic')
  })

  it('resetUsage clears all tracking', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(mockOpenAIResponse()))
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })

    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])
    jisr.resetUsage()

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(0)
    expect(usage.totalCost).toBe(0)
  })

  it('structured output passes schema through', async () => {
    fetchMock.mockResolvedValue(mockOpenAIResponse('{"answer":"42"}'))
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })

    const schema = { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] }
    const res = await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'answer' }], { schema })

    expect(res.content).toBe('{"answer":"42"}')

    // Verify schema was sent in request
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(init.body)
    expect(body.response_format).toBeDefined()
    expect(body.response_format.type).toBe('json_schema')
  })
})

describe('Integration: exports', () => {
  it('all public types are importable', async () => {
    const mod = await import('../src/index.js')
    expect(mod.createJisr).toBeDefined()
    expect(mod.JisrError).toBeDefined()
    expect(mod.AuthenticationError).toBeDefined()
    expect(mod.RateLimitError).toBeDefined()
    expect(mod.ProviderError).toBeDefined()
    expect(mod.ModelNotFoundError).toBeDefined()
    expect(mod.calculateCost).toBeDefined()
    expect(mod.lookupPricing).toBeDefined()
  })
})
