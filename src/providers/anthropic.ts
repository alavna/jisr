// src/providers/anthropic.ts

import type { ProviderAdapter } from './types.js'
import type {
  ChatParams, TransformedRequest, JisrResponse,
  JisrStreamChunk, ProviderConfig, JsonSchema,
  Capability, ContentPart, TokenUsage,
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
  // Image part — map to Anthropic's image format
  const source = part.source
  if (source.type === 'url') {
    return {
      type: 'image',
      source: { type: 'url', url: source.url },
    }
  }
  return {
    type: 'image',
    source: {
      type: 'base64',
      media_type: source.mediaType,
      data: source.data,
    },
  }
}

function mapFinishReason(reason: string | null | undefined): JisrResponse['finishReason'] {
  switch (reason) {
    case 'end_turn': return 'stop'
    case 'max_tokens': return 'length'
    case 'stop_sequence': return 'stop'
    default: return 'stop'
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

export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',

  transformChatRequest(
    params: ChatParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://api.anthropic.com'
    const url = `${baseUrl}/v1/messages`

    // Extract system messages and join their text content
    const systemMessages = params.messages.filter(msg => msg.role === 'system')
    const nonSystemMessages = params.messages.filter(msg => msg.role !== 'system')

    const systemText = systemMessages
      .map(msg => {
        if (typeof msg.content === 'string') return msg.content
        return msg.content
          .filter((part): part is Extract<ContentPart, { type: 'text' }> => part.type === 'text')
          .map(part => part.text)
          .join('\n')
      })
      .join('\n')

    // Transform non-system messages
    const messages = nonSystemMessages.map(msg => {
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
      max_tokens: params.maxTokens ?? 4096,
    }

    // Add system prompt (including schema injection if present)
    let finalSystem = systemText
    if (params.schema && this.transformSchema) {
      const schemaResult = this.transformSchema(params.schema, model)
      const instruction = schemaResult.systemInstruction as string
      finalSystem = finalSystem
        ? `${finalSystem}\n\n${instruction}`
        : instruction
    }

    if (finalSystem) {
      body.system = finalSystem
    }

    if (params.temperature !== undefined) body.temperature = params.temperature
    if (params.topP !== undefined) body.top_p = params.topP
    if (params.stop !== undefined) body.stop_sequences = params.stop

    if (params.stream) {
      body.stream = true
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
    const contentBlocks = data.content as Array<Record<string, unknown>> | undefined
    const usage = data.usage as Record<string, number> | undefined

    // Join all text blocks
    const content = (contentBlocks ?? [])
      .filter(block => block.type === 'text')
      .map(block => block.text as string)
      .join('')

    const tokenUsage: TokenUsage = {
      promptTokens: usage?.input_tokens ?? 0,
      completionTokens: usage?.output_tokens ?? 0,
      totalTokens: (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0),
    }

    return {
      id: (data.id as string) ?? '',
      content,
      finishReason: mapFinishReason(data.stop_reason as string | undefined),
      usage: tokenUsage,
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

    const type = parsed.type as string | undefined

    if (type === 'content_block_delta') {
      const delta = parsed.delta as Record<string, unknown> | undefined
      if (delta?.type === 'text_delta') {
        return {
          type: 'content',
          content: delta.text as string,
        }
      }
      return null
    }

    if (type === 'message_delta') {
      const delta = parsed.delta as Record<string, unknown> | undefined
      const usage = parsed.usage as Record<string, number> | undefined
      return {
        type: 'done',
        finishReason: mapFinishReason(delta?.stop_reason as string | undefined),
        usage: usage ? {
          promptTokens: 0,
          completionTokens: usage.output_tokens ?? 0,
          totalTokens: usage.output_tokens ?? 0,
        } : undefined,
      }
    }

    if (type === 'message_start') {
      const message = parsed.message as Record<string, unknown> | undefined
      const usage = message?.usage as Record<string, number> | undefined
      if (usage) {
        return {
          type: 'content',
          content: '',
          usage: {
            promptTokens: usage.input_tokens ?? 0,
            completionTokens: usage.output_tokens ?? 0,
            totalTokens: (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
          },
        }
      }
      return null
    }

    return null
  },

  isStreamDone(chunk: string): boolean {
    try {
      const parsed = JSON.parse(chunk) as Record<string, unknown>
      return parsed.type === 'message_stop'
    } catch {
      return false
    }
  },

  getHeaders(config: ProviderConfig): Record<string, string> {
    return {
      'x-api-key': config.apiKey ?? '',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    }
  },

  getEndpoint(
    config: ProviderConfig,
    _capability: Capability,
    _model: string,
  ): string {
    const baseUrl = config.baseUrl ?? 'https://api.anthropic.com'
    return `${baseUrl}/v1/messages`
  },

  mapError(statusCode: number, body: unknown, model: string): Error {
    const message = extractErrorMessage(body)
    const provider = 'anthropic'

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
      if (lowerMessage.includes('context length') || lowerMessage.includes('too many tokens')) {
        return new ContextLengthError(message, provider, model, 0)
      }
      if (lowerMessage.includes('content') || lowerMessage.includes('safety')) {
        return new ContentFilterError(message, provider, model)
      }
      return new InvalidRequestError(message, provider, model, 400)
    }

    if (statusCode >= 500 || statusCode === 529) {
      return new ProviderError(message, provider, model, statusCode)
    }

    return new ProviderError(message, provider, model, statusCode)
  },

  transformSchema(jsonSchema: JsonSchema, _model: string): Record<string, unknown> {
    const schemaStr = JSON.stringify(jsonSchema)
    return {
      systemInstruction: `You must respond with valid JSON matching this schema: ${schemaStr}. Output ONLY the JSON object, no other text.`,
    }
  },
}
