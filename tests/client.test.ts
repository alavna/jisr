// tests/client.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createJisr } from '../src/client.js'
import { AuthenticationError } from '../src/errors.js'

describe('createJisr', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns a Jisr instance with all methods', () => {
    const jisr = createJisr()
    expect(typeof jisr.chat).toBe('function')
    expect(typeof jisr.stream).toBe('function')
    expect(typeof jisr.generateImage).toBe('function')
    expect(typeof jisr.speak).toBe('function')
    expect(typeof jisr.getUsage).toBe('function')
    expect(typeof jisr.resetUsage).toBe('function')
  })

  it('chat returns normalized response', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-123',
      choices: [{ message: { content: 'Hello!' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    expect(response.content).toBe('Hello!')
    expect(response.finishReason).toBe('stop')
    expect(response.usage.promptTokens).toBe(10)
    expect(response.usage.completionTokens).toBe(5)
    expect(response.usage.totalTokens).toBe(15)
    expect(response.provider).toBe('openai')
    expect(response.model).toBe('openai/gpt-4o')
    expect(response.id).toBe('chatcmpl-123')
    expect(response.cost.totalCost).toBeGreaterThan(0)
    expect(response.timing.totalMs).toBeGreaterThanOrEqual(0)
    expect(response.timing.startedAt).toBeGreaterThan(0)
  })

  it('chat calls fetch with correct URL and headers', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-456',
      choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test-key' } } })
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hello' }])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect(options.method).toBe('POST')
    expect(options.headers['Authorization']).toBe('Bearer sk-test-key')
    expect(options.headers['Content-Type']).toBe('application/json')

    const body = JSON.parse(options.body)
    expect(body.model).toBe('gpt-4o')
    expect(body.messages).toEqual([{ role: 'user', content: 'hello' }])
    expect(body.stream).toBeUndefined()
  })

  it('chat with schema includes response_format in request', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-schema',
      choices: [{ message: { content: '{"name":"test"}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
    }), { status: 200 }))

    const schema = {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    }

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'give me a name' }], { schema })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.response_format).toBeDefined()
    expect(body.response_format.type).toBe('json_schema')
    expect(body.response_format.json_schema.schema).toEqual({ ...schema, additionalProperties: false })
  })

  it('chat with temperature and maxTokens', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-opts',
      choices: [{ message: { content: 'result' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }], {
      temperature: 0.5,
      maxTokens: 100,
    })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.temperature).toBe(0.5)
    expect(body.max_completion_tokens).toBe(100)
  })

  it('stream returns JisrStream with chunks and finalResponse', async () => {
    // Build SSE response
    const sseChunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: ' world' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
      `data: ${JSON.stringify({ usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })}\n\n`,
      'data: [DONE]\n\n',
    ]

    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of sseChunks) {
          controller.enqueue(encoder.encode(chunk))
        }
        controller.close()
      },
    })

    fetchMock.mockResolvedValue(new Response(stream, { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const jisrStream = await jisr.stream('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    const chunks: string[] = []
    for await (const chunk of jisrStream) {
      if (chunk.type === 'content' && chunk.content) {
        chunks.push(chunk.content)
      }
    }

    expect(chunks).toEqual(['Hello', ' world'])

    const final = await jisrStream.finalResponse()
    expect(final.content).toBe('Hello world')
    expect(final.provider).toBe('openai')
    expect(final.model).toBe('openai/gpt-4o')
    expect(final.usage.promptTokens).toBe(5)
    expect(final.usage.completionTokens).toBe(2)
  })

  it('chat tracks usage in getUsage()', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-track',
      choices: [{ message: { content: 'tracked' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })

    // Before any calls
    const usageBefore = jisr.getUsage()
    expect(usageBefore.requestCount).toBe(0)
    expect(usageBefore.totalTokens).toBe(0)

    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    const usageAfter = jisr.getUsage()
    expect(usageAfter.requestCount).toBe(1)
    expect(usageAfter.totalTokens).toBe(15)
    expect(usageAfter.totalCost).toBeGreaterThan(0)
    expect(usageAfter.byProvider['openai']).toBeDefined()
    expect(usageAfter.byProvider['openai'].requests).toBe(1)
    expect(usageAfter.byModel['openai/gpt-4o']).toBeDefined()
    expect(usageAfter.byModel['openai/gpt-4o'].tokens).toBe(15)
  })

  it('resetUsage clears counters', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'chatcmpl-reset',
      choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])

    expect(jisr.getUsage().requestCount).toBe(1)

    jisr.resetUsage()

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(0)
    expect(usage.totalTokens).toBe(0)
    expect(usage.totalCost).toBe(0)
  })

  it('throws AuthenticationError on 401', async () => {
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ error: { message: 'Invalid API key' } }),
      { status: 401 },
    ))

    const jisr = createJisr({
      providers: { openai: { apiKey: 'invalid-key' } },
      retry: { maxRetries: 0 },
    })

    await expect(
      jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'hi' }])
    ).rejects.toThrow(AuthenticationError)
  })

  it('generateImage calls provider and returns response', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'abc123' }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.generateImage('openai/gpt-image-1', { prompt: 'a cat' })

    expect(response.images).toHaveLength(1)
    expect(response.images[0].base64).toBe('abc123')
    expect(response.provider).toBe('openai')
  })

  it('speak calls provider and returns audio response', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.speak('openai/tts-1', { input: 'hello' })

    expect(response.audio).toBeInstanceOf(ArrayBuffer)
    expect(response.contentType).toBe('audio/mpeg')
    expect(response.provider).toBe('openai')
  })

  it('routes anthropic models correctly', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      id: 'msg-123',
      content: [{ type: 'text', text: 'Hello from Claude' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 8, output_tokens: 4 },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { anthropic: { apiKey: 'sk-ant-test' } } })
    const response = await jisr.chat('anthropic/claude-sonnet-4-20250514', [
      { role: 'user', content: 'hi' },
    ])

    expect(response.content).toBe('Hello from Claude')
    expect(response.provider).toBe('anthropic')
    expect(response.usage.promptTokens).toBe(8)
    expect(response.usage.completionTokens).toBe(4)

    // Verify Anthropic-specific headers
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect(options.headers['x-api-key']).toBe('sk-ant-test')
    expect(options.headers['anthropic-version']).toBe('2023-06-01')
  })

  it('multiple chats accumulate usage', async () => {
    const makeResponse = () => new Response(JSON.stringify({
      id: 'chatcmpl-multi',
      choices: [{ message: { content: 'reply' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }), { status: 200 })
    fetchMock.mockImplementation(() => Promise.resolve(makeResponse()))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'first' }])
    await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'second' }])

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(2)
    expect(usage.totalTokens).toBe(30)
    expect(usage.byModel['openai/gpt-4o'].requests).toBe(2)
  })
})
