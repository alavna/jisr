// src/providers/gemini.ts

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
    return { text: part.text }
  }
  // Image part — map to Gemini's inlineData format
  const source = part.source
  if (source.type === 'base64') {
    return {
      inlineData: {
        mimeType: source.mediaType,
        data: source.data,
      },
    }
  }
  // URL images: Gemini doesn't directly support URL images in the same way,
  // but we can pass them as fileData for Google Cloud Storage URIs or
  // inline them. For now, use fileData with fileUri.
  return {
    fileData: {
      mimeType: 'image/jpeg',
      fileUri: source.url,
    },
  }
}

function mapRole(role: string): string {
  if (role === 'assistant') return 'model'
  return role
}

function mapFinishReason(reason: string | null | undefined): JisrResponse['finishReason'] {
  switch (reason) {
    case 'STOP': return 'stop'
    case 'MAX_TOKENS': return 'length'
    case 'SAFETY': return 'content_filter'
    case 'RECITATION': return 'content_filter'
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

export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',

  transformChatRequest(
    params: ChatParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    const apiKey = config.apiKey ?? ''
    const action = params.stream ? 'streamGenerateContent' : 'generateContent'
    const streamParam = params.stream ? '&alt=sse' : ''
    const url = `${baseUrl}/models/${model}:${action}?key=${apiKey}${streamParam}`

    // Extract system messages into systemInstruction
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

    // Transform non-system messages into Gemini contents format
    const contents = nonSystemMessages.map(msg => {
      if (typeof msg.content === 'string') {
        return {
          role: mapRole(msg.role),
          parts: [{ text: msg.content }],
        }
      }
      return {
        role: mapRole(msg.role),
        parts: msg.content.map(transformContentPart),
      }
    })

    const body: Record<string, unknown> = { contents }

    // Add systemInstruction
    let finalSystemText = systemText
    if (params.schema && this.transformSchema) {
      const schemaResult = this.transformSchema(params.schema, model)
      // For Gemini, schema sets generationConfig fields directly
      const genConfig = (body.generationConfig ?? {}) as Record<string, unknown>
      if (schemaResult.responseMimeType) {
        genConfig.responseMimeType = schemaResult.responseMimeType
      }
      if (schemaResult.responseSchema) {
        genConfig.responseSchema = schemaResult.responseSchema
      }
      body.generationConfig = genConfig
    }

    if (finalSystemText) {
      body.systemInstruction = {
        parts: [{ text: finalSystemText }],
      }
    }

    // Build generationConfig
    const generationConfig = (body.generationConfig ?? {}) as Record<string, unknown>
    if (params.temperature !== undefined) generationConfig.temperature = params.temperature
    if (params.topP !== undefined) generationConfig.topP = params.topP
    if (params.maxTokens !== undefined) generationConfig.maxOutputTokens = params.maxTokens
    if (params.stop !== undefined) generationConfig.stopSequences = params.stop

    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig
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
    const candidates = data.candidates as Array<Record<string, unknown>> | undefined
    const firstCandidate = candidates?.[0]
    const candidateContent = firstCandidate?.content as Record<string, unknown> | undefined
    const parts = candidateContent?.parts as Array<Record<string, unknown>> | undefined
    const usageMetadata = data.usageMetadata as Record<string, number> | undefined

    // Join all text parts
    const content = (parts ?? [])
      .filter(part => typeof part.text === 'string')
      .map(part => part.text as string)
      .join('')

    const tokenUsage: TokenUsage = {
      promptTokens: usageMetadata?.promptTokenCount ?? 0,
      completionTokens: usageMetadata?.candidatesTokenCount ?? 0,
      totalTokens: usageMetadata?.totalTokenCount ?? 0,
    }

    return {
      id: '',
      content,
      finishReason: mapFinishReason(firstCandidate?.finishReason as string | undefined),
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

    const candidates = parsed.candidates as Array<Record<string, unknown>> | undefined
    const firstCandidate = candidates?.[0]
    const candidateContent = firstCandidate?.content as Record<string, unknown> | undefined
    const parts = candidateContent?.parts as Array<Record<string, unknown>> | undefined
    const usageMetadata = parsed.usageMetadata as Record<string, number> | undefined

    const finishReason = firstCandidate?.finishReason as string | undefined

    // Extract text from parts
    const text = (parts ?? [])
      .filter(part => typeof part.text === 'string')
      .map(part => part.text as string)
      .join('')

    // If there's a finishReason, this is the final chunk
    if (finishReason) {
      const usage: TokenUsage | undefined = usageMetadata ? {
        promptTokens: usageMetadata.promptTokenCount ?? 0,
        completionTokens: usageMetadata.candidatesTokenCount ?? 0,
        totalTokens: usageMetadata.totalTokenCount ?? 0,
      } : undefined

      return {
        type: 'done',
        content: text || undefined,
        finishReason: mapFinishReason(finishReason),
        usage,
      }
    }

    // Content chunk
    if (text) {
      return {
        type: 'content',
        content: text,
      }
    }

    // No text and no finishReason — empty/unknown chunk
    return null
  },

  isStreamDone(_chunk: string): boolean {
    // Gemini streams end by closing the connection — no [DONE] signal.
    // We rely on finishReason in parseStreamChunk to detect completion.
    return false
  },

  getHeaders(config: ProviderConfig): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    // API key can also be sent as header instead of query param
    if (config.apiKey) {
      headers['x-goog-api-key'] = config.apiKey
    }
    return headers
  },

  getEndpoint(
    config: ProviderConfig,
    capability: Capability,
    model: string,
    stream?: boolean,
  ): string {
    const baseUrl = config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    const apiKey = config.apiKey ?? ''

    switch (capability) {
      case 'chat': {
        const action = stream ? 'streamGenerateContent' : 'generateContent'
        const streamParam = stream ? '&alt=sse' : ''
        return `${baseUrl}/models/${model}:${action}?key=${apiKey}${streamParam}`
      }
      case 'image': {
        return `${baseUrl}/models/${model}:generateContent?key=${apiKey}`
      }
      case 'speech': {
        return `${baseUrl}/models/${model}:generateContent?key=${apiKey}`
      }
    }
  },

  mapError(statusCode: number, body: unknown, model: string): Error {
    const message = extractErrorMessage(body)
    const provider = 'gemini'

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
      if (lowerMessage.includes('context') || lowerMessage.includes('token')) {
        return new ContextLengthError(message, provider, model, 0)
      }
      if (lowerMessage.includes('safety') || lowerMessage.includes('blocked')) {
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
      responseMimeType: 'application/json',
      responseSchema: jsonSchema,
    }
  },

  transformImageRequest(
    params: ImageParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    const apiKey = config.apiKey ?? ''
    const url = `${baseUrl}/models/${model}:generateContent?key=${apiKey}`

    const body: Record<string, unknown> = {
      contents: [
        {
          parts: [{ text: params.prompt }],
        },
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
      },
    }

    return {
      url,
      method: 'POST',
      headers: this.getHeaders(config),
      body,
    }
  },

  transformImageResponse(raw: unknown): Pick<JisrImageResponse, 'images' | 'usage'> {
    const data = raw as Record<string, unknown>
    const candidates = data.candidates as Array<Record<string, unknown>> | undefined
    const firstCandidate = candidates?.[0]
    const candidateContent = firstCandidate?.content as Record<string, unknown> | undefined
    const parts = candidateContent?.parts as Array<Record<string, unknown>> | undefined
    const usageMetadata = data.usageMetadata as Record<string, number> | undefined

    const images = (parts ?? [])
      .filter(part => part.inlineData)
      .map(part => {
        const inlineData = part.inlineData as Record<string, string>
        return { base64: inlineData.data }
      })

    const usage: TokenUsage | undefined = usageMetadata ? {
      promptTokens: usageMetadata.promptTokenCount ?? 0,
      completionTokens: usageMetadata.candidatesTokenCount ?? 0,
      totalTokens: usageMetadata.totalTokenCount ?? 0,
    } : undefined

    return { images, usage }
  },

  transformSpeechRequest(
    params: SpeechParams,
    config: ProviderConfig,
    model: string,
  ): TransformedRequest {
    const baseUrl = config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    const apiKey = config.apiKey ?? ''
    const url = `${baseUrl}/models/${model}:generateContent?key=${apiKey}`

    const generationConfig: Record<string, unknown> = {
      responseModalities: ['AUDIO'],
    }

    if (params.voice) {
      generationConfig.speechConfig = {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voice,
          },
        },
      }
    }

    const body: Record<string, unknown> = {
      contents: [
        {
          parts: [{ text: params.input }],
        },
      ],
      generationConfig,
    }

    return {
      url,
      method: 'POST',
      headers: this.getHeaders(config),
      body,
    }
  },

  async transformSpeechResponse(raw: Response): Promise<Pick<JisrSpeechResponse, 'audio' | 'contentType'>> {
    const json = await raw.json() as Record<string, unknown>
    const candidates = json.candidates as Array<Record<string, unknown>> | undefined
    const firstCandidate = candidates?.[0]
    const candidateContent = firstCandidate?.content as Record<string, unknown> | undefined
    const parts = candidateContent?.parts as Array<Record<string, unknown>> | undefined
    const firstPart = parts?.[0]
    const inlineData = firstPart?.inlineData as Record<string, string> | undefined

    const base64Audio = inlineData?.data ?? ''
    const mimeType = inlineData?.mimeType ?? 'audio/L16'

    // Decode base64 to ArrayBuffer
    const binaryStr = atob(base64Audio)
    const bytes = new Uint8Array(binaryStr.length)
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i)
    }

    return {
      audio: bytes.buffer as ArrayBuffer,
      contentType: mimeType,
    }
  },
}
