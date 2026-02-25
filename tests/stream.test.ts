// tests/stream.test.ts
import { describe, it, expect } from 'vitest'
import { createJisrStream } from '../src/stream.js'
import type { ProviderAdapter } from '../src/providers/types.js'
import type { JisrStreamChunk, Capability } from '../src/types.js'

// Helper to create a mock Response with SSE data
function createMockResponse(sseData: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of sseData) {
        controller.enqueue(encoder.encode(`data: ${line}\n\n`))
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    }
  })
  return new Response(stream)
}

// Minimal mock adapter matching the full ProviderAdapter interface
const mockAdapter: ProviderAdapter = {
  id: 'mock',
  transformChatRequest: (_params, _config, _model) => ({
    url: '',
    method: 'POST' as const,
    headers: {},
    body: {},
  }),
  transformChatResponse: (_raw, _model) => ({
    id: '',
    content: '',
    finishReason: 'stop' as const,
    usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    raw: null,
  }),
  parseStreamChunk(raw: string): JisrStreamChunk | null {
    const data = JSON.parse(raw)
    if (data.content) return { type: 'content', content: data.content }
    if (data.done) return {
      type: 'done',
      finishReason: 'stop',
      usage: data.usage ?? undefined,
    }
    return null
  },
  isStreamDone: () => false,
  getHeaders: () => ({}),
  getEndpoint: (_config, _capability: Capability, _model: string) => '',
  mapError: () => new Error('mock'),
}

describe('createJisrStream', () => {
  it('yields content chunks', async () => {
    const response = createMockResponse([
      '{"content":"Hello"}',
      '{"content":" world"}',
      '{"done":true,"usage":{"promptTokens":5,"completionTokens":2,"totalTokens":7}}',
    ])

    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    const chunks: JisrStreamChunk[] = []
    for await (const chunk of stream) {
      chunks.push(chunk)
    }

    expect(chunks).toHaveLength(3)
    expect(chunks[0]).toEqual({ type: 'content', content: 'Hello' })
    expect(chunks[1]).toEqual({ type: 'content', content: ' world' })
    expect(chunks[2].type).toBe('done')
  })

  it('accumulates content in finalResponse', async () => {
    const response = createMockResponse([
      '{"content":"Hello"}',
      '{"content":" world"}',
      '{"done":true,"usage":{"promptTokens":5,"completionTokens":2,"totalTokens":7}}',
    ])

    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    const final = await stream.finalResponse()

    expect(final.content).toBe('Hello world')
    expect(final.model).toBe('mock/model')
    expect(final.provider).toBe('mock')
    expect(final.usage).toEqual({ promptTokens: 5, completionTokens: 2, totalTokens: 7 })
  })

  it('measures TTFT', async () => {
    const response = createMockResponse([
      '{"content":"Hi"}',
      '{"done":true}',
    ])

    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    const final = await stream.finalResponse()

    expect(final.timing.ttft).toBeGreaterThanOrEqual(0)
    expect(final.timing.totalMs).toBeGreaterThanOrEqual(0)
    expect(final.timing.startedAt).toBeGreaterThan(0)
  })

  it('handles empty stream', async () => {
    const response = createMockResponse([])
    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    const final = await stream.finalResponse()

    expect(final.content).toBe('')
  })

  it('can iterate then call finalResponse', async () => {
    const response = createMockResponse([
      '{"content":"A"}',
      '{"content":"B"}',
      '{"done":true}',
    ])

    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    const chunks: string[] = []
    for await (const chunk of stream) {
      if (chunk.type === 'content' && chunk.content) {
        chunks.push(chunk.content)
      }
    }
    const final = await stream.finalResponse()

    expect(chunks).toEqual(['A', 'B'])
    expect(final.content).toBe('AB')
  })

  it('finalResponse drains stream if not consumed', async () => {
    const response = createMockResponse([
      '{"content":"Hello"}',
      '{"done":true}',
    ])

    const stream = await createJisrStream(response, mockAdapter, 'mock/model', 'mock')
    // Don't iterate — just call finalResponse directly
    const final = await stream.finalResponse()

    expect(final.content).toBe('Hello')
  })
})
