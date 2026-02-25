# Jisr — Design Document

> Lightweight TypeScript LLM transport layer for Qawaid.
> Raw `fetch` to providers, unified request/response shapes, streaming-first.

## Context

Qawaid is a writing assistant app with a 1293-line `aiService.ts` that hand-rolls HTTP calls to 4 LLM providers (Gemini, OpenAI, Bedrock, OpenRouter). Each provider has its own `call*()` function with duplicated retry logic, response parsing, and usage tracking.

Jisr ("bridge" in Arabic) replaces this with a clean transport layer that normalizes requests/responses across all providers. Qawaid's app-specific logic (prompt construction, Zod validation, orchestration) stays in `aiService.ts` — jisr handles everything below that.

## Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Language | TypeScript | Native Qawaid integration (browser + Node) |
| HTTP | Native `fetch` | Zero deps, works in browser + Node 18+ |
| Architecture | Hybrid (functional adapters, class facade) | Tree-shakeable internals, clean user API |
| Bedrock | AWS SDK exception | Practical over pure — SigV4 auth doesn't fit raw fetch |
| Structured output | jisr normalizes | Biggest pain point in current aiService.ts |
| Scope | Transport layer only | Qawaid keeps prompts, Zod validation, orchestration |
| Package | Separate npm package | Reusable beyond Qawaid |
| Testing | Vitest | Matches Qawaid's test runner |

## Two Usage Contexts

1. **Server-side (Firebase Functions):** Admin-configured models. Jisr connects to all providers with API keys from env vars.
2. **Client-side (browser):** Users bring their own OpenRouter key. Tree-shaken `jisr/browser` entry includes only the OpenAI-compatible adapter.

## Architecture

### Hybrid Pattern

Provider logic is functional (pure transform functions). The user-facing API is a configured client:

```typescript
const jisr = createJisr({
  providers: {
    anthropic: { apiKey: process.env.ANTHROPIC_API_KEY },
    gemini: { apiKey: process.env.GEMINI_API_KEY },
  }
})

const response = await jisr.chat("anthropic/claude-sonnet-4-20250514", messages)
const stream = await jisr.stream("gemini/gemini-2.5-flash", messages)
```

### Project Structure

```
jisr/
├── src/
│   ├── index.ts                  # Public API: createJisr, types
│   ├── client.ts                 # Jisr client factory + routing logic
│   ├── types.ts                  # All shared types
│   ├── errors.ts                 # Unified error hierarchy
│   ├── stream.ts                 # SSE parser + stream normalization
│   ├── schema.ts                 # Zod→provider JSON schema translation
│   ├── cost.ts                   # Cost calculator
│   ├── tracking.ts               # Speed/latency tracker
│   ├── retry.ts                  # Exponential backoff
│   ├── pricing.json              # Flat pricing table (all models)
│   ├── models.ts                 # Model registry: capabilities, limits
│   ├── providers/
│   │   ├── types.ts              # Provider adapter interface
│   │   ├── openai-compatible.ts  # OpenAI, Groq, Cerebras, Mistral, OpenRouter
│   │   ├── gemini.ts             # Google Gemini
│   │   ├── anthropic.ts          # Anthropic Claude
│   │   └── bedrock.ts            # AWS Bedrock (optional peer dep)
│   ├── capabilities/
│   │   ├── chat.ts               # Text chat + streaming orchestration
│   │   ├── vision.ts             # Image-in-message handling
│   │   ├── image.ts              # Image generation (OpenAI, Gemini)
│   │   └── speech.ts             # TTS (OpenAI, Gemini)
│   └── utils/
│       ├── sse.ts                # Low-level SSE line parser
│       └── env.ts                # API key resolution from env vars
├── tests/
├── benchmark/
│   └── cli.ts                    # Benchmark CLI tool
├── package.json
├── tsconfig.json
└── README.md
```

## Provider Adapters

### 4 Adapters, All Providers

| Adapter | Providers | Auth |
|---------|-----------|------|
| OpenAI-compatible | OpenAI, Groq, Cerebras, Mistral, OpenRouter | `Bearer` token, configurable base URL |
| Gemini | Google Gemini | API key in URL query param |
| Anthropic | Claude | `x-api-key` header |
| Bedrock | AWS models (Claude, Llama, Mistral on AWS) | AWS SDK SigV4 |

### Adapter Interface

```typescript
interface ProviderAdapter {
  id: string
  transformChatRequest(params: ChatParams, config: ProviderConfig): TransformedRequest
  transformChatResponse(raw: unknown, model: string): JisrResponse
  parseStreamChunk(chunk: string): JisrStreamChunk | null
  isStreamDone(chunk: string): boolean
  getHeaders(config: ProviderConfig): Record<string, string>
  getEndpoint(config: ProviderConfig, capability: Capability): string
  transformSchema?(jsonSchema: JsonSchema, model: string): Record<string, unknown>
  transformImageRequest?(params: ImageParams, config: ProviderConfig): TransformedRequest
  transformImageResponse?(raw: unknown): JisrImageResponse
  transformSpeechRequest?(params: SpeechParams, config: ProviderConfig): TransformedRequest
  transformSpeechResponse?(raw: Response): JisrSpeechResponse
}
```

Bedrock extends this with AWS SDK command inputs instead of HTTP request details.

### Model Routing

Prefix-based split on first `/`:

```
"anthropic/claude-sonnet-4-20250514"  → AnthropicAdapter
"openai/gpt-4o"                → OpenAICompatibleAdapter (api.openai.com)
"gemini/gemini-2.5-flash"      → GeminiAdapter
"groq/llama-3.3-70b"           → OpenAICompatibleAdapter (api.groq.com)
"cerebras/llama-3.3-70b"       → OpenAICompatibleAdapter (api.cerebras.ai)
"mistral/mistral-large"        → OpenAICompatibleAdapter (api.mistral.ai)
"openrouter/google/gemini..."  → OpenAICompatibleAdapter (openrouter.ai)
"bedrock/anthropic.claude..."  → BedrockAdapter
```

OpenRouter preserves the nested path since OpenRouter models use `org/model` format.

## Unified Types

### Input

```typescript
interface ChatParams {
  model: string
  messages: Message[]
  temperature?: number
  maxTokens?: number
  topP?: number
  stop?: string[]
  schema?: ZodType | JsonSchema
  stream?: boolean
}

interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string | ContentPart[]
}

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; source: ImageSource }

type ImageSource =
  | { type: 'url'; url: string }
  | { type: 'base64'; mediaType: string; data: string }
```

### Output

```typescript
interface JisrResponse {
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

interface TokenUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

interface Cost {
  inputCost: number    // USD
  outputCost: number   // USD
  totalCost: number    // USD
}

interface Timing {
  startedAt: number       // Unix ms
  ttft: number            // Time to first token (ms)
  totalMs: number
  tokensPerSecond: number
}
```

### Streaming

```typescript
interface JisrStreamChunk {
  type: 'content' | 'done' | 'error'
  content?: string
  finishReason?: string
  usage?: TokenUsage
  cost?: Cost
  timing?: Timing
}

interface JisrStream extends AsyncIterable<JisrStreamChunk> {
  finalResponse(): Promise<JisrResponse>
}
```

### Media

```typescript
interface ImageParams {
  model: string
  prompt: string
  n?: number
  size?: string
  quality?: string
}

interface JisrImageResponse {
  images: Array<{ url?: string; base64?: string }>
  model: string
  usage?: TokenUsage
  cost: Cost
  timing: Timing
  provider: string
}

interface SpeechParams {
  model: string
  input: string
  voice?: string
  speed?: number
  responseFormat?: string
}

interface JisrSpeechResponse {
  audio: ArrayBuffer
  contentType: string
  model: string
  cost: Cost
  timing: Timing
  provider: string
}
```

## Client API

```typescript
interface JisrConfig {
  providers?: {
    openai?: { apiKey?: string }
    anthropic?: { apiKey?: string }
    gemini?: { apiKey?: string }
    groq?: { apiKey?: string }
    cerebras?: { apiKey?: string }
    mistral?: { apiKey?: string }
    openrouter?: { apiKey?: string }
    bedrock?: { accessKeyId?: string; secretAccessKey?: string; region?: string }
  }
  defaults?: {
    temperature?: number
    maxTokens?: number
  }
  retry?: RetryConfig
  envResolver?: (key: string) => string | undefined
}

function createJisr(config?: JisrConfig): Jisr

interface Jisr {
  chat(model: string, messages: Message[], options?: ChatOptions): Promise<JisrResponse>
  stream(model: string, messages: Message[], options?: StreamOptions): Promise<JisrStream>
  generateImage(model: string, params: ImageParams): Promise<JisrImageResponse>
  speak(model: string, params: SpeechParams): Promise<JisrSpeechResponse>
  getUsage(): UsageSummary
  resetUsage(): void
}
```

### API Key Resolution Order

1. Explicit in `config.providers.{name}.apiKey`
2. `JISR_ANTHROPIC_API_KEY`, `JISR_OPENAI_API_KEY`, etc.
3. `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, etc.

## Streaming Architecture

Two layers:

1. **SSE Parser (`utils/sse.ts`)** — provider-agnostic. Takes `ReadableStream<Uint8Array>`, yields raw SSE event strings. Handles line buffering, `data:` prefix stripping, `[DONE]` detection.

2. **Stream Normalizer (`stream.ts`)** — takes SSE strings + provider adapter, produces `JisrStreamChunk` objects. Measures TTFT, accumulates content, emits final chunk with usage/cost/timing.

Bedrock exception: uses `ConverseStreamCommand` async iterable instead of SSE, wrapped into the same `AsyncGenerator<JisrStreamChunk>` interface.

`JisrStream` wrapper allows both iteration (for real-time UI) and `finalResponse()` (for aggregated result).

## Structured Output

| Provider | Mechanism |
|----------|-----------|
| OpenAI | `response_format: { type: "json_schema", json_schema: { name, schema, strict } }` |
| Gemini | `generationConfig: { responseMimeType: "application/json", responseSchema }` |
| Anthropic | System prompt suffix + stop sequences (no native JSON mode) |
| Bedrock | Model-dependent (Claude gets Anthropic treatment) |
| Groq/Cerebras/Mistral | OpenAI-compatible `response_format` |
| OpenRouter | Passthrough to underlying model |

Zod schemas are converted via `zod-to-json-schema` (optional peer dep). Plain JSON Schema works without Zod.

Jisr gets the provider to return JSON. Qawaid validates the shape with its existing Zod `.safeParse()`.

## Cost & Speed Tracking

### Pricing Table (`pricing.json`)

Flat dictionary, costs per million tokens:

```json
{
  "anthropic/claude-sonnet-4-20250514": {
    "inputCostPerMToken": 3.0,
    "outputCostPerMToken": 15.0,
    "maxInputTokens": 200000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat", "vision"]
  }
}
```

### Session Tracking

```typescript
interface UsageSummary {
  totalCost: number
  totalTokens: number
  requestCount: number
  byProvider: Record<string, { cost: number; tokens: number; requests: number }>
  byModel: Record<string, { cost: number; tokens: number; requests: number }>
  averageTtft: number
  averageTokensPerSecond: number
}
```

Every call automatically records cost and timing. `getUsage()` returns session summary.

## Error Handling & Retries

### Error Hierarchy

```
JisrError
├── AuthenticationError        (401, 403)
├── RateLimitError             (429) — includes retryAfter
├── ContentFilterError         (content policy)
├── ContextLengthError         (input too long) — includes maxTokens
├── InvalidRequestError        (400)
├── ProviderError              (500, 503)
└── ModelNotFoundError         (unknown prefix)
```

### Retry Policy

- **Retried:** RateLimitError (respects Retry-After), ProviderError (500/502/503), network errors
- **Not retried:** AuthenticationError, InvalidRequestError, ContentFilterError, ContextLengthError
- **Defaults:** 2 retries, 500ms initial delay, 8s max, 2x backoff

## Benchmark CLI

```bash
npx jisr-bench --models "anthropic/claude-sonnet-4-20250514,gemini/gemini-2.5-flash" \
               --prompt "Rewrite this paragraph..." --stream
```

Outputs table: Model, TTFT, Total time, Tok/sec, Cost.

## Package Configuration

- **Build:** tsup (ESM output)
- **Entry points:** `jisr` (full), `jisr/browser` (OpenAI-compatible only)
- **Runtime deps:** none
- **Optional peer deps:** `@aws-sdk/client-bedrock-runtime`, `zod`
- **Dev deps:** typescript, vitest, tsup, zod, zod-to-json-schema
- **Bin:** `jisr-bench`
