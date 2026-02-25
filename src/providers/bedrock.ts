// src/providers/bedrock.ts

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
  InvalidRequestError,
  ProviderError,
} from '../errors.js'

// --- Helpers ---

function transformContentPart(part: ContentPart): Record<string, unknown> {
  if (part.type === 'text') {
    return { text: part.text }
  }
  // Image part — Bedrock expects bytes as Uint8Array
  const source = part.source
  if (source.type === 'base64') {
    const bytes = base64ToUint8Array(source.data)
    const format = mediaTypeToFormat(source.mediaType)
    return {
      image: {
        format,
        source: { bytes },
      },
    }
  }
  // URL images not directly supported by Bedrock Converse — pass as text fallback
  if (source.type === 'url') {
    return { text: `[Image: ${source.url}]` }
  }
  return { text: '[Unsupported content]' }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryStr = atob(base64)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes
}

function mediaTypeToFormat(mediaType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpeg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
  }
  return map[mediaType] ?? 'png'
}

function mapFinishReason(reason: string | null | undefined): JisrResponse['finishReason'] {
  switch (reason) {
    case 'end_turn': return 'stop'
    case 'max_tokens': return 'length'
    case 'stop_sequence': return 'stop'
    case 'content_filtered': return 'content_filter'
    default: return 'stop'
  }
}

function extractAwsErrorMessage(body: unknown): string {
  if (typeof body === 'object' && body !== null) {
    const b = body as Record<string, unknown>
    if (typeof b.message === 'string') return b.message
    if (typeof b.Message === 'string') return b.Message
    if (typeof b.name === 'string') return b.name
  }
  return 'Unknown error'
}

function awsErrorToStatusCode(errorName: string): number {
  const map: Record<string, number> = {
    AccessDeniedException: 401,
    ThrottlingException: 429,
    ValidationException: 400,
    ModelTimeoutException: 408,
    ServiceUnavailableException: 503,
    ResourceNotFoundException: 404,
    InternalServerException: 500,
  }
  return map[errorName] ?? 500
}

// --- Adapter ---

export const bedrockAdapter: ProviderAdapter = {
  id: 'bedrock',

  transformChatRequest(
    params: ChatParams,
    _config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    // Extract system messages
    const systemMessages = params.messages.filter(msg => msg.role === 'system')
    const nonSystemMessages = params.messages.filter(msg => msg.role !== 'system')

    const systemTexts = systemMessages
      .map(msg => {
        if (typeof msg.content === 'string') return msg.content
        return msg.content
          .filter((part): part is Extract<ContentPart, { type: 'text' }> => part.type === 'text')
          .map(part => part.text)
          .join('\n')
      })

    // Transform non-system messages into Bedrock Converse format
    const messages = nonSystemMessages.map(msg => {
      if (typeof msg.content === 'string') {
        return { role: msg.role, content: [{ text: msg.content }] }
      }
      return {
        role: msg.role,
        content: msg.content.map(transformContentPart),
      }
    })

    const body: Record<string, unknown> = {
      modelId: model,
      messages,
    }

    // Build system array (including schema injection if present)
    let systemParts = systemTexts.map(text => ({ text }))

    if (params.schema && this.transformSchema) {
      const schemaResult = this.transformSchema(params.schema, model)
      const instruction = schemaResult.systemInstruction as string
      systemParts = [...systemParts, { text: instruction }]
    }

    if (systemParts.length > 0) {
      body.system = systemParts
    }

    // Build inferenceConfig
    const inferenceConfig: Record<string, unknown> = {}
    if (params.maxTokens !== undefined) inferenceConfig.maxTokens = params.maxTokens
    if (params.temperature !== undefined) inferenceConfig.temperature = params.temperature
    if (params.topP !== undefined) inferenceConfig.topP = params.topP
    if (params.stop !== undefined) inferenceConfig.stopSequences = params.stop

    if (Object.keys(inferenceConfig).length > 0) {
      body.inferenceConfig = inferenceConfig
    }

    return {
      url: '',
      method: 'POST',
      headers: {},
      body,
      stream: params.stream,
    }
  },

  transformChatResponse(
    raw: unknown,
    _model: string,
  ): Pick<JisrResponse, 'id' | 'content' | 'finishReason' | 'usage' | 'raw'> {
    const data = raw as Record<string, unknown>
    const output = data.output as Record<string, unknown> | undefined
    const message = output?.message as Record<string, unknown> | undefined
    const contentBlocks = message?.content as Array<Record<string, unknown>> | undefined
    const usage = data.usage as Record<string, number> | undefined

    // Join all text blocks
    const content = (contentBlocks ?? [])
      .filter(block => block.text !== undefined)
      .map(block => block.text as string)
      .join('')

    const tokenUsage: TokenUsage = {
      promptTokens: usage?.inputTokens ?? 0,
      completionTokens: usage?.outputTokens ?? 0,
      totalTokens: (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0),
    }

    return {
      id: '',
      content,
      finishReason: mapFinishReason(data.stopReason as string | undefined),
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

    // contentBlockDelta — text content
    if (parsed.contentBlockDelta) {
      const block = parsed.contentBlockDelta as Record<string, unknown>
      const delta = block.delta as Record<string, unknown> | undefined
      if (delta?.text !== undefined) {
        return {
          type: 'content',
          content: delta.text as string,
        }
      }
      return null
    }

    // messageStop — end of message
    if (parsed.messageStop) {
      const stop = parsed.messageStop as Record<string, unknown>
      return {
        type: 'done',
        finishReason: mapFinishReason(stop.stopReason as string | undefined),
      }
    }

    // metadata — usage info
    if (parsed.metadata) {
      const meta = parsed.metadata as Record<string, unknown>
      const usage = meta.usage as Record<string, number> | undefined
      if (usage) {
        return {
          type: 'done',
          usage: {
            promptTokens: usage.inputTokens ?? 0,
            completionTokens: usage.outputTokens ?? 0,
            totalTokens: (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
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
      return parsed.messageStop !== undefined
    } catch {
      return false
    }
  },

  getHeaders(_config: ProviderConfig): Record<string, string> {
    // Bedrock uses AWS SDK for auth — no HTTP headers needed
    return {}
  },

  getEndpoint(
    _config: ProviderConfig,
    _capability: Capability,
    _model: string,
  ): string {
    // Bedrock uses AWS SDK — no HTTP endpoint needed
    return ''
  },

  mapError(statusCode: number, body: unknown, model: string): Error {
    const provider = 'bedrock'

    // Handle AWS SDK error objects (have a name property)
    if (typeof body === 'object' && body !== null) {
      const b = body as Record<string, unknown>
      const errorName = b.name as string | undefined

      if (errorName) {
        const inferredStatus = awsErrorToStatusCode(errorName)
        const message = extractAwsErrorMessage(body)

        if (errorName === 'AccessDeniedException') {
          return new AuthenticationError(message, provider, model, inferredStatus)
        }
        if (errorName === 'ThrottlingException') {
          return new RateLimitError(message, provider, model)
        }
        if (errorName === 'ValidationException') {
          return new InvalidRequestError(message, provider, model, inferredStatus)
        }
        if (errorName === 'ModelTimeoutException') {
          return new ProviderError(message, provider, model, inferredStatus)
        }
        if (errorName === 'ServiceUnavailableException' || errorName === 'InternalServerException') {
          return new ProviderError(message, provider, model, inferredStatus)
        }

        return new ProviderError(message, provider, model, inferredStatus)
      }
    }

    // Fallback: use statusCode like other adapters
    const message = extractAwsErrorMessage(body)

    if (statusCode === 401 || statusCode === 403) {
      return new AuthenticationError(message, provider, model, statusCode)
    }
    if (statusCode === 429) {
      return new RateLimitError(message, provider, model)
    }
    if (statusCode === 400) {
      const lowerMessage = message.toLowerCase()
      if (lowerMessage.includes('content') && lowerMessage.includes('filter')) {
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
    const schemaStr = JSON.stringify(jsonSchema)
    return {
      systemInstruction: `You must respond with valid JSON matching this schema: ${schemaStr}. Output ONLY the JSON object, no other text.`,
    }
  },
}
