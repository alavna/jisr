// src/stream.ts
import { parseSSE } from './utils/sse.js'
import { calculateCost } from './cost.js'
import type { ProviderAdapter } from './providers/types.js'
import type {
  JisrResponse, JisrStreamChunk, JisrStream,
  TokenUsage, Timing
} from './types.js'

export async function createJisrStream(
  response: Response,
  adapter: ProviderAdapter,
  fullModel: string,
  provider: string,
): Promise<JisrStream> {
  const startedAt = Date.now()
  let ttft = 0
  let fullContent = ''
  let finalUsage: TokenUsage | undefined
  let finalFinishReason: string = 'stop'

  async function* iterate(): AsyncGenerator<JisrStreamChunk> {
    if (!response.body) {
      throw new Error('Response body is null — streaming not supported')
    }

    for await (const raw of parseSSE(response.body)) {
      if (adapter.isStreamDone(raw)) break

      const chunk = adapter.parseStreamChunk(raw)
      if (!chunk) continue

      if (chunk.type === 'content' && chunk.content) {
        if (!ttft) ttft = Date.now() - startedAt
        fullContent += chunk.content
        yield chunk
      } else if (chunk.type === 'done') {
        if (chunk.content) {
          if (!ttft) ttft = Date.now() - startedAt
          fullContent += chunk.content
        }
        if (chunk.finishReason) finalFinishReason = chunk.finishReason
        if (chunk.usage) finalUsage = chunk.usage
        yield chunk
      } else if (chunk.type === 'error') {
        yield chunk
      }
    }
  }

  // Build the JisrStream wrapper
  const generator = iterate()
  let consumed = false
  let resolvedResponse: JisrResponse | undefined

  function buildFinalResponse(): JisrResponse {
    const totalMs = Date.now() - startedAt
    const usage = finalUsage ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
    const cost = calculateCost(fullModel, usage)
    const timing: Timing = {
      startedAt,
      ttft,
      totalMs,
      tokensPerSecond: totalMs > 0 ? (usage.completionTokens / (totalMs / 1000)) : 0,
    }
    return {
      id: '',  // streaming doesn't always provide an ID
      model: fullModel,
      content: fullContent,
      finishReason: finalFinishReason as JisrResponse['finishReason'],
      usage,
      cost,
      timing,
      provider,
    }
  }

  const stream: JisrStream = {
    [Symbol.asyncIterator]() {
      return {
        async next() {
          const result = await generator.next()
          if (result.done) {
            consumed = true
          }
          return result
        },
        async return(value?: unknown) {
          consumed = true
          return generator.return(value as JisrStreamChunk)
        },
        async throw(error?: unknown) {
          return generator.throw(error)
        }
      }
    },

    async finalResponse(): Promise<JisrResponse> {
      if (!consumed) {
        // Drain remaining chunks
        for await (const _ of stream) { /* consume */ }
      }
      if (!resolvedResponse) {
        resolvedResponse = buildFinalResponse()
      }
      return resolvedResponse
    },
  }

  return stream
}
