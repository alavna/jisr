import type { ProviderAdapter } from './types.js'
import { ModelNotFoundError } from '../errors.js'

const adapters: Record<string, ProviderAdapter> = {}

const PROVIDER_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  mistral: 'https://api.mistral.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
}

const PREFIX_TO_ADAPTER: Record<string, string> = {
  openai: 'openai-compatible',
  groq: 'openai-compatible',
  cerebras: 'openai-compatible',
  mistral: 'openai-compatible',
  openrouter: 'openai-compatible',
  anthropic: 'anthropic',
  gemini: 'gemini',
  bedrock: 'bedrock',
}

export interface ParsedModel {
  prefix: string
  modelId: string
}

export function parseModelString(model: string): ParsedModel {
  const slashIndex = model.indexOf('/')
  if (slashIndex === -1) {
    throw new ModelNotFoundError(model)
  }
  const prefix = model.slice(0, slashIndex)
  const modelId = model.slice(slashIndex + 1)
  return { prefix, modelId }
}

export interface ResolvedProvider {
  adapter: ProviderAdapter
  modelId: string
  prefix: string
  baseUrl: string
}

export function resolveProvider(model: string): ResolvedProvider {
  const { prefix, modelId } = parseModelString(model)
  const adapterKey = PREFIX_TO_ADAPTER[prefix]
  if (!adapterKey || !adapters[adapterKey]) {
    throw new ModelNotFoundError(model)
  }
  const adapter = adapters[adapterKey]
  const baseUrl = PROVIDER_BASE_URLS[prefix] ?? ''
  return { adapter, modelId, prefix, baseUrl }
}

export function registerAdapter(key: string, adapter: ProviderAdapter): void {
  adapters[key] = adapter
}

export function getBaseUrl(prefix: string): string {
  return PROVIDER_BASE_URLS[prefix] ?? ''
}
