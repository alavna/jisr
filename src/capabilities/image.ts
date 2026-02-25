// src/capabilities/image.ts
import { resolveProvider } from '../providers/registry.js'
import { resolveApiKey } from '../utils/env.js'
import { withRetry } from '../retry.js'
import { calculateImageCost } from '../cost.js'
import type {
  ImageParams, JisrImageResponse, JisrConfig, ProviderConfig, Timing, RetryConfig,
} from '../types.js'

export async function executeImageGeneration(
  model: string,
  params: ImageParams,
  config: JisrConfig,
  retryConfig?: RetryConfig,
): Promise<JisrImageResponse> {
  const { adapter, modelId, prefix, baseUrl } = resolveProvider(model)

  if (!adapter.transformImageRequest) {
    throw new Error(`Provider ${prefix} does not support image generation`)
  }

  const providerConfig = getProviderConfig(prefix, config, baseUrl)
  const request = adapter.transformImageRequest(params, providerConfig, modelId)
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

  const parsed = adapter.transformImageResponse!(rawResponse)
  const totalMs = Date.now() - startedAt
  const cost = calculateImageCost(model, params.quality ?? 'medium', params.size ?? '1024x1024', params.n ?? 1)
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
