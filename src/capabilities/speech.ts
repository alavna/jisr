// src/capabilities/speech.ts
import { resolveProvider } from '../providers/registry.js'
import { resolveApiKey } from '../utils/env.js'
import { withRetry } from '../retry.js'
import { calculateSpeechCost } from '../cost.js'
import type {
  SpeechParams, JisrSpeechResponse, JisrConfig, ProviderConfig, Timing, RetryConfig,
} from '../types.js'

export async function executeSpeech(
  model: string,
  params: SpeechParams,
  config: JisrConfig,
  retryConfig?: RetryConfig,
): Promise<JisrSpeechResponse> {
  const { adapter, modelId, prefix, baseUrl } = resolveProvider(model)

  if (!adapter.transformSpeechRequest) {
    throw new Error(`Provider ${prefix} does not support text-to-speech`)
  }

  const providerConfig = getProviderConfig(prefix, config, baseUrl)
  const request = adapter.transformSpeechRequest(params, providerConfig, modelId)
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
    return res
  }, retryConfig)

  const parsed = await adapter.transformSpeechResponse!(rawResponse)
  const totalMs = Date.now() - startedAt
  const cost = calculateSpeechCost(model, params.input.length)
  const timing: Timing = { startedAt, ttft: totalMs, totalMs, tokensPerSecond: 0 }

  return {
    ...parsed,
    model,
    cost,
    timing,
    provider: prefix,
  }
}

function getProviderConfig(prefix: string, config: JisrConfig, baseUrl: string): ProviderConfig {
  const providers = config.providers ?? {}
  const providerEntry = (providers as Record<string, ProviderConfig | undefined>)[prefix]
  const apiKey = resolveApiKey(prefix, providerEntry?.apiKey, config.envResolver)
  return { ...providerEntry, apiKey, baseUrl: providerEntry?.baseUrl ?? (baseUrl || undefined) }
}
