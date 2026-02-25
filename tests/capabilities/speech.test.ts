// tests/capabilities/speech.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createJisr } from '../../src/client.js'

describe('executeSpeech', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('generates speech via OpenAI TTS with mocked response', async () => {
    // OpenAI TTS returns raw audio bytes
    const audioData = new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer
    const response = new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    })
    fetchMock.mockResolvedValue(response)

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const result = await jisr.speak('openai/tts-1', {
      input: 'Hello, world!',
      voice: 'alloy',
    })

    expect(result.audio).toBeInstanceOf(ArrayBuffer)
    expect(result.audio.byteLength).toBe(4)
    expect(result.contentType).toBe('audio/mpeg')
    expect(result.model).toBe('openai/tts-1')
    expect(result.provider).toBe('openai')
    expect(result.timing.totalMs).toBeGreaterThanOrEqual(0)
    expect(result.timing.startedAt).toBeGreaterThan(0)
  })

  it('sends correct request to OpenAI TTS endpoint', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-tts-key' } } })
    await jisr.speak('openai/tts-1', {
      input: 'Testing speech',
      voice: 'nova',
      speed: 1.2,
      responseFormat: 'mp3',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/audio/speech')
    expect(options.method).toBe('POST')
    expect(options.headers['Authorization']).toBe('Bearer sk-tts-key')

    const body = JSON.parse(options.body)
    expect(body.model).toBe('tts-1')
    expect(body.input).toBe('Testing speech')
    expect(body.voice).toBe('nova')
    expect(body.speed).toBe(1.2)
    expect(body.response_format).toBe('mp3')
  })

  it('calculates cost based on input character length', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    }))

    const input = 'Hello, this is a test of text to speech.'
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const result = await jisr.speak('openai/tts-1', { input })

    // From pricing.json: tts-1 speechCostPer1MChars = 15.0
    // Cost = (charCount / 1_000_000) * 15.0
    const expectedCost = (input.length / 1_000_000) * 15.0
    expect(result.cost.totalCost).toBeCloseTo(expectedCost, 10)
    expect(result.cost.outputCost).toBeCloseTo(expectedCost, 10)
    expect(result.cost.inputCost).toBe(0)
  })

  it('calculates cost for tts-1-hd model', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    }))

    const input = 'High definition speech test.'
    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const result = await jisr.speak('openai/tts-1-hd', { input })

    // From pricing.json: tts-1-hd speechCostPer1MChars = 30.0
    const expectedCost = (input.length / 1_000_000) * 30.0
    expect(result.cost.totalCost).toBeCloseTo(expectedCost, 10)
  })

  it('throws error for unsupported provider (anthropic)', async () => {
    const jisr = createJisr({
      providers: { anthropic: { apiKey: 'sk-ant-test' } },
      retry: { maxRetries: 0 },
    })

    await expect(
      jisr.speak('anthropic/claude-sonnet-4-20250514', { input: 'hello' })
    ).rejects.toThrow('Provider anthropic does not support text-to-speech')
  })

  it('tracks speech usage', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' },
    }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    await jisr.speak('openai/tts-1', { input: 'track me' })

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(1)
    expect(usage.totalCost).toBeGreaterThan(0)
    expect(usage.byProvider['openai']).toBeDefined()
    expect(usage.byProvider['openai'].requests).toBe(1)
    expect(usage.byModel['openai/tts-1']).toBeDefined()
  })

  it('generates speech via Gemini TTS adapter', async () => {
    // Gemini TTS returns JSON with base64 audio in candidates
    const base64Audio = btoa('fake-audio-data')
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            inlineData: {
              mimeType: 'audio/L16',
              data: base64Audio,
            },
          }],
        },
      }],
    }), { status: 200 }))

    const jisr = createJisr({ providers: { gemini: { apiKey: 'gem-key' } } })
    const result = await jisr.speak('gemini/gemini-2.5-flash-preview-tts', {
      input: 'Hello from Gemini',
      voice: 'Kore',
    })

    expect(result.audio).toBeInstanceOf(ArrayBuffer)
    expect(result.contentType).toBe('audio/L16')
    expect(result.provider).toBe('gemini')
    expect(result.model).toBe('gemini/gemini-2.5-flash-preview-tts')
  })

  it('defaults content-type when not provided', async () => {
    const audioData = new Uint8Array([0x00]).buffer
    fetchMock.mockResolvedValue(new Response(audioData, {
      status: 200,
      // No content-type header
    }))

    const jisr = createJisr({ providers: { openai: { apiKey: 'sk-test' } } })
    const result = await jisr.speak('openai/tts-1', { input: 'test' })

    // OpenAI adapter defaults to 'audio/mpeg' when content-type header is missing
    expect(result.contentType).toBe('audio/mpeg')
  })
})
