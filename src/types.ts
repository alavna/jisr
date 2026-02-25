// src/types.ts

// --- Message Types ---

export interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string | ContentPart[]
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; source: ImageSource }

export type ImageSource =
  | { type: 'url'; url: string }
  | { type: 'base64'; mediaType: string; data: string }

// --- Request Types ---

export interface ChatParams {
  messages: Message[]
  temperature?: number
  maxTokens?: number
  topP?: number
  stop?: string[]
  schema?: JsonSchema
  stream?: boolean
}

export interface JsonSchema {
  type: string
  properties?: Record<string, unknown>
  required?: string[]
  additionalProperties?: boolean
  [key: string]: unknown
}

export interface ImageParams {
  prompt: string
  n?: number
  size?: string
  quality?: string
}

export interface SpeechParams {
  input: string
  voice?: string
  speed?: number
  responseFormat?: string
}

// --- Response Types ---

export interface JisrResponse {
  id: string
  model: string
  content: string
  finishReason: 'stop' | 'length' | 'content_filter' | 'error'
  usage: TokenUsage
  cost: Cost
  timing: Timing
  provider: string
  raw?: unknown
}

export interface TokenUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface Cost {
  inputCost: number
  outputCost: number
  totalCost: number
}

export interface Timing {
  startedAt: number
  ttft: number
  totalMs: number
  tokensPerSecond: number
}

// --- Streaming Types ---

export interface JisrStreamChunk {
  type: 'content' | 'done' | 'error'
  content?: string
  finishReason?: string
  usage?: TokenUsage
  cost?: Cost
  timing?: Timing
  error?: string
}

export interface JisrStream extends AsyncIterable<JisrStreamChunk> {
  finalResponse(): Promise<JisrResponse>
}

// --- Media Response Types ---

export interface JisrImageResponse {
  images: Array<{ url?: string; base64?: string }>
  model: string
  usage?: TokenUsage
  cost: Cost
  timing: Timing
  provider: string
}

export interface JisrSpeechResponse {
  audio: ArrayBuffer
  contentType: string
  model: string
  cost: Cost
  timing: Timing
  provider: string
}

// --- Config Types ---

export interface ProviderConfig {
  apiKey?: string
  baseUrl?: string
  [key: string]: unknown
}

export interface BedrockConfig {
  accessKeyId?: string
  secretAccessKey?: string
  region?: string
}

export interface JisrConfig {
  providers?: {
    openai?: ProviderConfig
    anthropic?: ProviderConfig
    gemini?: ProviderConfig
    groq?: ProviderConfig
    cerebras?: ProviderConfig
    mistral?: ProviderConfig
    openrouter?: ProviderConfig
    bedrock?: BedrockConfig
  }
  defaults?: {
    temperature?: number
    maxTokens?: number
  }
  retry?: RetryConfig
  envResolver?: (key: string) => string | undefined
}

export interface RetryConfig {
  maxRetries?: number
  initialDelayMs?: number
  maxDelayMs?: number
  backoffMultiplier?: number
}

// --- Usage Tracking Types ---

export interface UsageRecord {
  provider: string
  model: string
  cost: Cost
  usage: TokenUsage
  timing: Timing
}

export interface UsageSummary {
  totalCost: number
  totalTokens: number
  requestCount: number
  byProvider: Record<string, { cost: number; tokens: number; requests: number }>
  byModel: Record<string, { cost: number; tokens: number; requests: number }>
  averageTtft: number
  averageTokensPerSecond: number
}

// --- Provider Adapter Types ---

export type Capability = 'chat' | 'image' | 'speech'

export interface TransformedRequest {
  url: string
  method: 'POST'
  headers: Record<string, string>
  body: Record<string, unknown>
  stream?: boolean
}
