// src/providers/openai-compatible.ts

import type { ProviderAdapter } from './types.js'
import type {
  ChatParams, TransformedRequest, JisrResponse,
  JisrStreamChunk, ProviderConfig, JsonSchema,
  ImageParams, JisrImageResponse,
  SpeechParams, JisrSpeechResponse, Capability,
  ContentPart, TokenUsage,
} from '../types.js'
import {
  AuthenticationError,
  RateLimitError,
  ContentFilterError,
  ContextLengthError,
  InvalidRequestError,
  ProviderError,
} from '../errors.js'

// --- Helpers ---

function transformContentPart(part: ContentPart): Record<string, unknown> {
  if (part.type === 'text') {
    return { type: 'text', text: part.text }
  }
  // Image part
  const source = part.source
  const url = source.type === 'url'
    ? source.url
    : `data:${source.mediaType};base64,${source.data}`
  return { type: 'image_url', image_url: { url } }
}

function mapFinishReason(reason: string | null | undefined): JisrResponse['finishReason'] {
  switch (reason) {
    case 'stop': return 'stop'
    case 'length': return 'length'
    case 'content_filter': return 'content_filter'
    default: return 'stop'
  }
}

function extractUsage(raw: Record<string, unknown>): TokenUsage {
  const usage = raw as Record<string, number>
  return {
    promptTokens: usage.prompt_tokens ?? 0,
    completionTokens: usage.completion_tokens ?? 0,
    totalTokens: usage.total_tokens ?? 0,
  }
}

function extractErrorMessage(body: unknown): string {
  if (typeof body === 'object' && body !== null) {
    const b = body as Record<string, unknown>
    if (b.error && typeof b.error === 'object') {
      const err = b.error as Record<string, unknown>
      if (typeof err.message === 'string') return err.message
    }
    if (typeof b.message === 'string') return b.message
  }
  return 'Unknown error'
}

// --- Adapter ---

export const openaiCompatibleAdapter: ProviderAdapter = {
  id: 'openai-compatible',

  transformChatRequest(
    params: ChatParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://api.openai.com/v1'
    const url = `${baseUrl}/chat/completions`

    const messages = params.messages.map(msg => {
      if (typeof msg.content === 'string') {
        return { role: msg.role, content: msg.content }
      }
      return {
        role: msg.role,
        content: msg.content.map(transformContentPart),
      }
    })

    const body: Record<string, unknown> = {
      model,
      messages,
    }

    if (params.temperature !== undefined) body.temperature = params.temperature
    if (params.maxTokens !== undefined) body.max_completion_tokens = params.maxTokens
    if (params.topP !== undefined) body.top_p = params.topP
    if (params.stop !== undefined) body.stop = params.stop

    if (params.schema) {
      body.response_format = this.transformSchema
        ? this.transformSchema(params.schema, model)
        : params.schema
    }

    if (params.stream) {
      body.stream = true
      body.stream_options = { include_usage: true }
    }

    return {
      url,
      method: 'POST',
      headers: this.getHeaders(config),
      body,
      stream: params.stream,
    }
  },

  transformChatResponse(
    raw: unknown,
    _model: string,
  ): Pick<JisrResponse, 'id' | 'content' | 'finishReason' | 'usage' | 'raw'> {
    const data = raw as Record<string, unknown>
    const choices = data.choices as Array<Record<string, unknown>> | undefined
    const firstChoice = choices?.[0]
    const message = firstChoice?.message as Record<string, unknown> | undefined
    const usage = data.usage as Record<string, unknown> | undefined

    return {
      id: (data.id as string) ?? '',
      content: (message?.content as string) ?? '',
      finishReason: mapFinishReason(firstChoice?.finish_reason as string | undefined),
      usage: usage ? extractUsage(usage) : { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      raw: data,
    }
  },

  parseStreamChunk(chunk: string): JisrStreamChunk | null {
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(chunk) as Record<string, unknown>
    } catch {
      return null
    }

    const choices = parsed.choices as Array<Record<string, unknown>> | undefined
    const firstChoice = choices?.[0]

    // Check for usage in the chunk (final chunk with usage)
    const usage = parsed.usage as Record<string, unknown> | undefined
    if (usage) {
      const tokenUsage = extractUsage(usage)
      // If there's also a finish_reason, return done with usage
      if (firstChoice?.finish_reason) {
        return {
          type: 'done',
          finishReason: firstChoice.finish_reason as string,
          usage: tokenUsage,
        }
      }
      // Usage-only chunk (no choices or empty choices)
      return {
        type: 'done',
        usage: tokenUsage,
      }
    }

    if (!firstChoice) return null

    const delta = firstChoice.delta as Record<string, unknown> | undefined
    const finishReason = firstChoice.finish_reason as string | null | undefined

    if (finishReason) {
      return {
        type: 'done',
        finishReason,
      }
    }

    const content = delta?.content as string | undefined
    if (content) {
      return {
        type: 'content',
        content,
      }
    }

    // Empty delta (e.g., role-only chunk at start)
    return null
  },

  isStreamDone(chunk: string): boolean {
    return chunk.trim() === '[DONE]'
  },

  getHeaders(config: ProviderConfig): Record<string, string> {
    return {
      'Authorization': `Bearer ${config.apiKey ?? ''}`,
      'Content-Type': 'application/json',
    }
  },

  getEndpoint(
    config: ProviderConfig,
    capability: Capability,
    _model: string,
  ): string {
    const baseUrl = config.baseUrl ?? 'https://api.openai.com/v1'
    switch (capability) {
      case 'chat': return `${baseUrl}/chat/completions`
      case 'image': return `${baseUrl}/images/generations`
      case 'speech': return `${baseUrl}/audio/speech`
    }
  },

  mapError(statusCode: number, body: unknown, model: string): Error {
    const message = extractErrorMessage(body)
    const provider = 'openai-compatible'

    if (statusCode === 401 || statusCode === 403) {
      return new AuthenticationError(message, provider, model, statusCode)
    }

    if (statusCode === 429) {
      let retryAfter: number | undefined
      if (typeof body === 'object' && body !== null) {
        const b = body as Record<string, unknown>
        if (typeof b.retryAfter === 'number') {
          retryAfter = b.retryAfter
        }
      }
      return new RateLimitError(message, provider, model, retryAfter)
    }

    if (statusCode === 400) {
      const lowerMessage = message.toLowerCase()
      if (lowerMessage.includes('context_length') || lowerMessage.includes('maximum context length')) {
        return new ContextLengthError(message, provider, model, 0)
      }
      if (lowerMessage.includes('content_policy') || lowerMessage.includes('content management policy')) {
        return new ContentFilterError(message, provider, model)
      }
      return new InvalidRequestError(message, provider, model, 400)
    }

    if (statusCode >= 500) {
      return new ProviderError(message, provider, model, statusCode)
    }

    return new ProviderError(message, provider, model, statusCode)
  },

  transformSchema(jsonSchema: JsonSchema, _model: string): Record<string, unknown> {
    return {
      type: 'json_schema',
      json_schema: {
        name: 'response',
        strict: true,
        schema: addAdditionalPropertiesFalse(jsonSchema),
      },
    }
  },

  transformImageRequest(
    params: ImageParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://api.openai.com/v1'
    const url = `${baseUrl}/images/generations`

    const body: Record<string, unknown> = {
      model,
      prompt: params.prompt,
    }

    if (params.n !== undefined) body.n = params.n
    if (params.size !== undefined) body.size = params.size
    if (params.quality !== undefined) body.quality = params.quality

    return {
      url,
      method: 'POST',
      headers: this.getHeaders(config),
      body,
    }
  },

  transformImageResponse(raw: unknown): Pick<JisrImageResponse, 'images' | 'usage'> {
    const data = raw as Record<string, unknown>
    const items = (data.data as Array<Record<string, unknown>>) ?? []

    const images = items.map(item => ({
      url: item.url as string | undefined,
      base64: item.b64_json as string | undefined,
    }))

    return { images }
  },

  transformSpeechRequest(
    params: SpeechParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://api.openai.com/v1'
    const url = `${baseUrl}/audio/speech`

    const body: Record<string, unknown> = {
      model,
      input: params.input,
    }

    if (params.voice !== undefined) body.voice = params.voice
    if (params.speed !== undefined) body.speed = params.speed
    if (params.responseFormat !== undefined) body.response_format = params.responseFormat

    return {
      url,
      method: 'POST',
      headers: this.getHeaders(config),
      body,
    }
  },

  async transformSpeechResponse(raw: Response): Promise<Pick<JisrSpeechResponse, 'audio' | 'contentType'>> {
    const audio = await raw.arrayBuffer()
    const contentType = raw.headers.get('content-type') ?? 'audio/mpeg'
    return { audio, contentType }
  },
}

// OpenAI strict mode requires additionalProperties: false on all object schemas
function addAdditionalPropertiesFalse(schema: JsonSchema): JsonSchema {
  if (schema.type !== 'object') return schema

  const result = { ...schema, additionalProperties: false }
  if (result.properties) {
    const fixed: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(result.properties)) {
      if (typeof value === 'object' && value !== null && (value as JsonSchema).type === 'object') {
        fixed[key] = addAdditionalPropertiesFalse(value as JsonSchema)
      } else {
        fixed[key] = value
      }
    }
    result.properties = fixed
  }
  return result
}
