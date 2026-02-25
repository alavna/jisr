// tests/capabilities/image.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createJisr } from '../../src/client.js'

describe('executeImageGeneration', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('generates image via OpenAI with mocked response', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [
        { b64_json: 'iVBORw0KGgoAAAANSUhEUg==' },
      ],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'a cat sitting on a rainbow',
      size: '1024x1024',
      quality: 'medium',
      n: 1,
    })

    expect(response.images).toHaveLength(1)
    expect(response.images[0].base64).toBe('iVBORw0KGgoAAAANSUhEUg==')
    expect(response.model).toBe('openai/gpt-image-1')
    expect(response.provider).toBe('openai')
    expect(response.timing.totalMs).toBeGreaterThanOrEqual(0)
    expect(response.timing.startedAt).toBeGreaterThan(0)
  })

  it('sends correct request to OpenAI images endpoint', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'abc123' }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-img-key' } } })
    await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'a dog',
      size: '1024x1536',
      quality: 'high',
      n: 2,
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/images/generations')
    expect(options.method).toBe('POST')
    expect(options.headers['Authorization']).toBe('Bearer sk-img-key')

    const body = JSON.parse(options.body)
    expect(body.model).toBe('gpt-image-1')
    expect(body.prompt).toBe('a dog')
    expect(body.size).toBe('1024x1536')
    expect(body.quality).toBe('high')
    expect(body.n).toBe(2)
  })

  it('calculates cost for image generation', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'img1' }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'test',
      size: '1024x1024',
      quality: 'medium',
      n: 1,
    })

    // From pricing.json: medium / 1024x1024 = $0.042
    expect(response.cost.totalCost).toBeCloseTo(0.042, 3)
    expect(response.cost.outputCost).toBeCloseTo(0.042, 3)
    expect(response.cost.inputCost).toBe(0)
  })

  it('calculates cost for multiple images', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'img1' }, { b64_json: 'img2' }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'test',
      size: '1024x1024',
      quality: 'high',
      n: 2,
    })

    // From pricing.json: high / 1024x1024 = $0.167 per image, 2 images
    expect(response.cost.totalCost).toBeCloseTo(0.334, 3)
  })

  it('throws error for unsupported provider (anthropic)', async () => {
    const jisr = createJisr({
      providers: { anthropic: { apiKey: 'sk-ant-test' } },
      retry: { maxRetries: 0 },
    })

    await expect(
      jisr.generateImage('anthropic/claude-sonnet-4-20250514', { prompt: 'a cat' })
    ).rejects.toThrow('Provider anthropic does not support image generation')
  })

  it('tracks image generation usage', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'tracked' }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'test',
      size: '1024x1024',
      quality: 'medium',
    })

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(1)
    expect(usage.totalCost).toBeGreaterThan(0)
    expect(usage.byProvider['openai']).toBeDefined()
    expect(usage.byProvider['openai'].requests).toBe(1)
    expect(usage.byModel['openai/gpt-image-1']).toBeDefined()
  })

  it('handles response with URL images', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      data: [
        { url: 'https://cdn.openai.com/image-123.png' },
      ],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const response = await jisr.generateImage('openai/gpt-image-1', {
      prompt: 'a painting',
    })

    expect(response.images).toHaveLength(1)
    expect(response.images[0].url).toBe('https://cdn.openai.com/image-123.png')
  })

  it('generates image via Gemini adapter', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            inlineData: {
              mimeType: 'image/png',
              data: 'Z2VtaW5pLWltZw==',
            },
          }],
        },
      }],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 0,
        totalTokenCount: 10,
      },
    }), { status: 200 }))

    const jisr = createJisr({ providers: { gemini: { apiKey: 'gem-key' } } })
    const response = await jisr.generateImage('gemini/gemini-2.0-flash', {
      prompt: 'a sunset',
    })

    expect(response.images).toHaveLength(1)
    expect(response.images[0].base64).toBe('Z2VtaW5pLWltZw==')
    expect(response.provider).toBe('gemini')
    expect(response.model).toBe('gemini/gemini-2.0-flash')
    expect(response.usage).toBeDefined()
    expect(response.usage!.promptTokens).toBe(10)
  })
})
