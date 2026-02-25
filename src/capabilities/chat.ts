// src/capabilities/chat.ts
import { resolveProvider } from '../providers/registry.js'
import { resolveApiKey } from '../utils/env.js'
import { withRetry } from '../retry.js'
import { calculateCost } from '../cost.js'
import { createJisrStream } from '../stream.js'
import type {
  ChatParams, JisrResponse, JisrStream, JisrConfig,
  ProviderConfig, Timing, RetryConfig
} from '../types.js'

export async function executeChat(
  model: string,
  messages: ChatParams['messages'],
  options: Omit<ChatParams, 'messages'> | undefined,
  config: JisrConfig,
  retryConfig?: RetryConfig,
): Promise<JisrResponse> {
  const { adapter, modelId, prefix, baseUrl } = resolveProvider(model)
  const providerConfig = getProviderConfig(prefix, config, baseUrl)

  const params: ChatParams = { messages, ...options, stream: false }
  const request = adapter.transformChatRequest(params, providerConfig, modelId)

  const startedAt = Date.now()

  const rawResponse = await withRetry(async () => {
    const res = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      throw adapter.mapError(res.status, body, model)
    }
    return res.json()
  }, retryConfig)

  const totalMs = Date.now() - startedAt
  const parsed = adapter.transformChatResponse(rawResponse, modelId)
  const cost = calculateCost(model, parsed.usage)
  const timing: Timing = {
    startedAt,
    ttft: totalMs,  // For non-streaming, TTFT = total time
    totalMs,
    tokensPerSecond: totalMs > 0 ? (parsed.usage.completionTokens / (totalMs / 1000)) : 0,
  }

  return {
    ...parsed,
    model,
    cost,
    timing,
    provider: prefix,
  }
}

export async function executeStream(
  model: string,
  messages: ChatParams['messages'],
  options: Omit<ChatParams, 'messages'> | undefined,
  config: JisrConfig,
  retryConfig?: RetryConfig,
): Promise<JisrStream> {
  const { adapter, modelId, prefix, baseUrl } = resolveProvider(model)
  const providerConfig = getProviderConfig(prefix, config, baseUrl)

  const params: ChatParams = { messages, ...options, stream: true }
  const request = adapter.transformChatRequest(params, providerConfig, modelId)

  const response = await withRetry(async () => {
    const res = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      throw adapter.mapError(res.status, body, model)
    }
    return res
  }, retryConfig)

  return createJisrStream(response, adapter, model, prefix)
}

function getProviderConfig(prefix: string, config: JisrConfig, baseUrl: string): ProviderConfig {
  const providers = config.providers ?? {}
  const providerEntry = (providers as Record<string, ProviderConfig | undefined>)[prefix]
  const apiKey = resolveApiKey(prefix, providerEntry?.apiKey, config.envResolver)
  return {
    ...providerEntry,
    apiKey,
    baseUrl: providerEntry?.baseUrl ?? (baseUrl || undefined),
  }
}
