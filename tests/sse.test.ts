// tests/sse.test.ts
import { describe, it, expect } from 'vitest'
import { parseSSE } from '../src/utils/sse.js'

function createReadableStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
}

describe('parseSSE', () => {
  it('parses single data lines', async () => {
    const stream = createReadableStream(['data: hello\n\n', 'data: world\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello', 'world'])
  })

  it('handles data split across chunks', async () => {
    const stream = createReadableStream(['da', 'ta: hel', 'lo\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('skips empty lines and comments', async () => {
    const stream = createReadableStream([': comment\n\ndata: hello\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('stops on [DONE]', async () => {
    const stream = createReadableStream(['data: hello\n\n', 'data: [DONE]\n\n', 'data: ignored\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('handles event: prefix lines (Anthropic format)', async () => {
    const stream = createReadableStream([
      'event: content_block_delta\ndata: {"type":"content_block_delta"}\n\n'
    ])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['{"type":"content_block_delta"}'])
  })

  it('handles empty stream', async () => {
    const stream = createReadableStream([])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual([])
  })
})
