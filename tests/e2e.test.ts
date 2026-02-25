// tests/e2e.test.ts — End-to-end tests against live provider APIs
// Run with: npx vitest run tests/e2e.test.ts
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createJisr } from '../src/index.js'
import type { JisrStreamChunk } from '../src/index.js'

// --- Load .env without extra dependencies ---
function loadEnvFile(): Record<string, string> {
  const envPath = resolve(import.meta.dirname, '..', '.env')
  if (!existsSync(envPath)) return {}
  const env: Record<string, string> = {}
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIndex = trimmed.indexOf('=')
    if (eqIndex === -1) continue
    const key = trimmed.slice(0, eqIndex).trim()
    const value = trimmed.slice(eqIndex + 1).trim()
    if (value) env[key] = value
  }
  return env
}

const envVars = loadEnvFile()

const OPENAI_KEY = envVars['OPENAI_API_KEY']
const ANTHROPIC_KEY = envVars['CLAUDE_API_KEY'] // .env uses CLAUDE_API_KEY, not ANTHROPIC_API_KEY
const GEMINI_KEY = envVars['GEMINI_API_KEY']
const OPENROUTER_KEY = envVars['OPENROUTER_API_KEY']

const SIMPLE_PROMPT = [{ role: 'user' as const, content: 'Reply with exactly: pong' }]
const JSON_PROMPT = [{ role: 'user' as const, content: 'Return a JSON object with a single field "color" set to "blue".' }]
const JSON_SCHEMA = {
  type: 'object' as const,
  properties: { color: { type: 'string' } },
  required: ['color'],
}

// Reasoning/thinking models need higher maxTokens because they consume
// tokens for internal reasoning before generating visible output.
const REASONING_TOKENS = 1000

// ============================================================
// OpenAI
// ============================================================
describe.runIf(!!OPENAI_KEY)('E2E: OpenAI', () => {
  const jisr = createJisr({ providers: { openai: { apiKey: OPENAI_KEY } } })

  // --- Chat ---
  describe('chat', () => {
    it('gpt-4o-mini', async () => {
      const res = await jisr.chat('openai/gpt-4o-mini', SIMPLE_PROMPT, { maxTokens: 20 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('openai')
      expect(res.finishReason).toBe('stop')
      expect(res.usage.promptTokens).toBeGreaterThan(0)
      expect(res.usage.completionTokens).toBeGreaterThan(0)
      expect(res.cost.totalCost).toBeGreaterThanOrEqual(0)
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 30_000)

    it('gpt-4.1', async () => {
      const res = await jisr.chat('openai/gpt-4.1', SIMPLE_PROMPT, { maxTokens: 20 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('openai')
    }, 30_000)

    it('gpt-5-nano (reasoning)', async () => {
      const res = await jisr.chat('openai/gpt-5-nano', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('openai')
    }, 60_000)

    it('gpt-5-mini (reasoning)', async () => {
      const res = await jisr.chat('openai/gpt-5-mini', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('openai')
    }, 60_000)
  })

  // --- Streaming ---
  describe('streaming', () => {
    it('gpt-4o-mini streams chunks', async () => {
      const stream = await jisr.stream('openai/gpt-4o-mini', SIMPLE_PROMPT, { maxTokens: 20 })
      const chunks: JisrStreamChunk[] = []
      for await (const chunk of stream) { chunks.push(chunk) }

      const contentChunks = chunks.filter(c => c.type === 'content')
      expect(contentChunks.length).toBeGreaterThan(0)

      const final = await stream.finalResponse()
      expect(final.content).toBeTruthy()
      expect(final.usage.completionTokens).toBeGreaterThan(0)
    }, 30_000)

    it('gpt-5-nano streams chunks (reasoning)', async () => {
      const stream = await jisr.stream('openai/gpt-5-nano', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      const chunks: JisrStreamChunk[] = []
      for await (const chunk of stream) { chunks.push(chunk) }
      expect(chunks.length).toBeGreaterThan(0)

      const final = await stream.finalResponse()
      expect(final.content).toBeTruthy()
    }, 60_000)
  })

  // --- Structured output ---
  it('structured output (gpt-4o-mini)', async () => {
    const res = await jisr.chat('openai/gpt-4o-mini', JSON_PROMPT, {
      maxTokens: 50,
      schema: JSON_SCHEMA,
    })
    const parsed = JSON.parse(res.content)
    expect(parsed.color).toBe('blue')
  }, 30_000)

  // --- Image generation ---
  describe('image generation', () => {
    it('gpt-image-1-mini generates an image', async () => {
      const res = await jisr.generateImage('openai/gpt-image-1-mini', {
        prompt: 'A solid blue square on white background',
        size: '1024x1024',
        n: 1,
      })
      expect(res.images.length).toBe(1)
      expect(res.images[0].url || res.images[0].base64).toBeTruthy()
      expect(res.provider).toBe('openai')
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 120_000)
  })

  // --- TTS ---
  describe('text-to-speech', () => {
    it('gpt-4o-mini-tts generates audio', async () => {
      const res = await jisr.speak('openai/gpt-4o-mini-tts', {
        input: 'Hello world',
        voice: 'alloy',
      })
      expect(res.audio.byteLength).toBeGreaterThan(0)
      expect(res.contentType).toBeTruthy()
      expect(res.provider).toBe('openai')
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 30_000)
  })
})

// ============================================================
// Anthropic
// ============================================================
// Note: Tests will fail if CLAUDE_API_KEY has no credit balance.
describe.runIf(!!ANTHROPIC_KEY)('E2E: Anthropic', () => {
  const jisr = createJisr({ providers: { anthropic: { apiKey: ANTHROPIC_KEY } } })

  // --- Chat ---
  describe('chat', () => {
    it('claude-haiku-4-5', async () => {
      const res = await jisr.chat('anthropic/claude-haiku-4-5', SIMPLE_PROMPT, { maxTokens: 20 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('anthropic')
      expect(res.usage.promptTokens).toBeGreaterThan(0)
      expect(res.usage.completionTokens).toBeGreaterThan(0)
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 30_000)

    it('claude-sonnet-4-6', async () => {
      const res = await jisr.chat('anthropic/claude-sonnet-4-6', SIMPLE_PROMPT, { maxTokens: 20 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('anthropic')
    }, 30_000)
  })

  // --- Streaming ---
  describe('streaming', () => {
    it('claude-haiku-4-5 streams chunks', async () => {
      const stream = await jisr.stream('anthropic/claude-haiku-4-5', SIMPLE_PROMPT, { maxTokens: 20 })
      const chunks: JisrStreamChunk[] = []
      for await (const chunk of stream) { chunks.push(chunk) }

      const contentChunks = chunks.filter(c => c.type === 'content')
      expect(contentChunks.length).toBeGreaterThan(0)

      const final = await stream.finalResponse()
      expect(final.content).toBeTruthy()
      expect(final.usage.completionTokens).toBeGreaterThan(0)
    }, 30_000)
  })

  // --- Structured output ---
  it('structured output (claude-haiku-4-5)', async () => {
    const res = await jisr.chat('anthropic/claude-haiku-4-5', JSON_PROMPT, {
      maxTokens: 100,
      schema: JSON_SCHEMA,
    })
    const parsed = JSON.parse(res.content)
    expect(parsed.color).toBe('blue')
  }, 30_000)
})

// ============================================================
// Gemini
// ============================================================
describe.runIf(!!GEMINI_KEY)('E2E: Gemini', () => {
  const jisr = createJisr({ providers: { gemini: { apiKey: GEMINI_KEY } } })

  // --- Chat ---
  describe('chat', () => {
    it('gemini-2.5-flash', async () => {
      const res = await jisr.chat('gemini/gemini-2.5-flash', SIMPLE_PROMPT, { maxTokens: 100 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('gemini')
      expect(res.usage.promptTokens).toBeGreaterThan(0)
      expect(res.usage.completionTokens).toBeGreaterThan(0)
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 30_000)

    it('gemini-2.5-flash-lite', async () => {
      const res = await jisr.chat('gemini/gemini-2.5-flash-lite', SIMPLE_PROMPT, { maxTokens: 20 })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('gemini')
    }, 30_000)

    it('gemini-2.5-pro (reasoning)', async () => {
      const res = await jisr.chat('gemini/gemini-2.5-pro', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('gemini')
    }, 60_000)

    it('gemini-3-flash-preview', async () => {
      const res = await jisr.chat('gemini/gemini-3-flash-preview', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('gemini')
    }, 60_000)

    it('gemini-3.1-pro-preview (reasoning)', async () => {
      const res = await jisr.chat('gemini/gemini-3.1-pro-preview', SIMPLE_PROMPT, { maxTokens: REASONING_TOKENS })
      expect(res.content).toBeTruthy()
      expect(res.provider).toBe('gemini')
    }, 60_000)
  })

  // --- Streaming ---
  describe('streaming', () => {
    it('gemini-2.5-flash streams chunks', async () => {
      const stream = await jisr.stream('gemini/gemini-2.5-flash', SIMPLE_PROMPT, { maxTokens: 100 })
      const chunks: JisrStreamChunk[] = []
      for await (const chunk of stream) { chunks.push(chunk) }

      // Gemini may send all content in a single done chunk
      expect(chunks.length).toBeGreaterThan(0)
      const final = await stream.finalResponse()
      expect(final.content).toBeTruthy()
    }, 30_000)

    it('gemini-3-flash-preview streams chunks', async () => {
      const stream = await jisr.stream('gemini/gemini-3-flash-preview', SIMPLE_PROMPT, { maxTokens: 2000 })
      const chunks: JisrStreamChunk[] = []
      for await (const chunk of stream) { chunks.push(chunk) }

      expect(chunks.length).toBeGreaterThan(0)
      const final = await stream.finalResponse()
      expect(final.content).toBeTruthy()
    }, 60_000)
  })

  // --- Structured output ---
  it('structured output (gemini-2.5-flash)', async () => {
    const res = await jisr.chat('gemini/gemini-2.5-flash', JSON_PROMPT, {
      maxTokens: 200,
      schema: JSON_SCHEMA,
    })
    const parsed = JSON.parse(res.content)
    expect(parsed.color).toBe('blue')
  }, 30_000)

  // --- Image generation ---
  describe('image generation', () => {
    it('gemini-2.5-flash-image (Nano Banana) generates an image', async () => {
      const res = await jisr.generateImage('gemini/gemini-2.5-flash-image', {
        prompt: 'A solid blue square on white background',
      })
      expect(res.images.length).toBeGreaterThan(0)
      expect(res.images[0].base64).toBeTruthy()
      expect(res.provider).toBe('gemini')
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 120_000)
  })

  // --- TTS ---
  describe('text-to-speech', () => {
    it('gemini-2.5-flash-preview-tts generates audio', async () => {
      const res = await jisr.speak('gemini/gemini-2.5-flash-preview-tts', {
        input: 'Hello world',
      })
      expect(res.audio.byteLength).toBeGreaterThan(0)
      expect(res.contentType).toBeTruthy()
      expect(res.provider).toBe('gemini')
      expect(res.timing.totalMs).toBeGreaterThan(0)
    }, 60_000)
  })
})

// ============================================================
// OpenRouter
// ============================================================
describe.runIf(!!OPENROUTER_KEY)('E2E: OpenRouter', () => {
  const jisr = createJisr({ providers: { openrouter: { apiKey: OPENROUTER_KEY } } })

  it('chat (google/gemini-2.0-flash-001)', async () => {
    const res = await jisr.chat('openrouter/google/gemini-2.0-flash-001', SIMPLE_PROMPT, { maxTokens: 20 })
    expect(res.content).toBeTruthy()
    expect(res.provider).toBe('openrouter')
    expect(res.usage.promptTokens).toBeGreaterThan(0)
    expect(res.timing.totalMs).toBeGreaterThan(0)
  }, 30_000)

  it('streaming (google/gemini-2.0-flash-001)', async () => {
    const stream = await jisr.stream('openrouter/google/gemini-2.0-flash-001', SIMPLE_PROMPT, { maxTokens: 20 })
    const chunks: JisrStreamChunk[] = []
    for await (const chunk of stream) { chunks.push(chunk) }

    const contentChunks = chunks.filter(c => c.type === 'content')
    expect(contentChunks.length).toBeGreaterThan(0)

    const final = await stream.finalResponse()
    expect(final.content).toBeTruthy()
  }, 30_000)
})

// ============================================================
// Cross-provider usage tracking
// ============================================================
describe.runIf(!!OPENAI_KEY && !!GEMINI_KEY)('E2E: Usage tracking', () => {
  it('tracks costs and tokens across providers', async () => {
    const jisr = createJisr({
      providers: {
        openai: { apiKey: OPENAI_KEY },
        gemini: { apiKey: GEMINI_KEY },
      },
    })

    await jisr.chat('openai/gpt-4o-mini', SIMPLE_PROMPT, { maxTokens: 10 })
    await jisr.chat('gemini/gemini-2.5-flash', SIMPLE_PROMPT, { maxTokens: 100 })

    const usage = jisr.getUsage()
    expect(usage.requestCount).toBe(2)
    expect(usage.totalTokens).toBeGreaterThan(0)
    expect(usage.totalCost).toBeGreaterThan(0)
    expect(usage.byProvider['openai']).toBeDefined()
    expect(usage.byProvider['gemini']).toBeDefined()
    expect(usage.averageTtft).toBeGreaterThan(0)
    expect(usage.averageTokensPerSecond).toBeGreaterThan(0)
  }, 60_000)
})
