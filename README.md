# jisr

> **jisr** (Arabic: bridge) — A lightweight TypeScript LLM transport layer. ~2,700 lines of source, zero runtime dependencies, one unified interface for everything.

## Why jisr?

I was using [litellm](https://github.com/BerriAI/litellm) and it's a great project — but it's a large Python library (~100K+ lines) with many dependencies, designed for server-side proxy deployments. For my TypeScript app ([Qawaid](https://github.com/alavna/qawaid)), I needed something much smaller:

- **TypeScript-native** — not a Python proxy sitting between my app and the API
- **Zero dependencies** — just `fetch()`, works in Node.js, Bun, edge runtimes, and browsers
- **All capabilities** — chat, streaming, structured output, image generation, and TTS through one interface
- **Built-in cost tracking** — know exactly what each request costs without a separate billing dashboard
- **Small enough to read** — the entire source is ~2,700 lines across 22 files. You can read it in an afternoon.

So I extracted the core idea — one interface, multiple providers — and rebuilt it from scratch in TypeScript.

### Size comparison

| | jisr | litellm |
|---|---|---|
| Language | TypeScript | Python |
| Source lines | ~2,700 | ~100,000+ |
| Runtime deps | 0 | 20+ |
| Bundle size | ~55 KB | n/a (server) |
| Files | 22 | 500+ |

## Features

- **8 providers**: OpenAI, Anthropic, Gemini, Groq, Cerebras, Mistral, OpenRouter, AWS Bedrock
- **5 capabilities**: Chat, streaming, structured output (JSON schema), image generation, text-to-speech
- **Cost tracking**: Automatic per-request cost calculation with session-level usage summaries
- **Performance metrics**: Time-to-first-token, tokens/second, total latency on every response
- **Retry with backoff**: Configurable exponential backoff for rate limits and transient errors
- **Typed errors**: `RateLimitError`, `AuthenticationError`, `ContextLengthError`, etc. — all with provider and model context
- **Browser support**: Tree-shaken `jisr/browser` entry point for client-side BYOK use cases
- **Benchmark CLI**: Compare models side-by-side with `jisr-bench`

## Install

```bash
npm install jisr
```

Requires Node.js >= 18 (uses native `fetch`).

## Quick Start

```ts
import { createJisr } from 'jisr'

const jisr = createJisr()

// Chat — just pick a provider/model
const res = await jisr.chat('openai/gpt-5-nano', [
  { role: 'user', content: 'Explain TCP in one sentence.' }
])
console.log(res.content)
console.log(res.cost)   // { inputCost, outputCost, totalCost }
console.log(res.timing) // { ttft, totalMs, tokensPerSecond }

// Streaming
const stream = await jisr.stream('anthropic/claude-sonnet-4-6', [
  { role: 'user', content: 'Write a haiku about TypeScript.' }
])
for await (const chunk of stream) {
  if (chunk.type === 'content') process.stdout.write(chunk.content!)
}
const final = await stream.finalResponse()
console.log(final.usage) // { promptTokens, completionTokens, totalTokens }

// Structured output — pass a JSON schema, jisr translates to each provider's format
const res2 = await jisr.chat('gemini/gemini-2.5-flash', [
  { role: 'user', content: 'List 3 planets with their diameter in km.' }
], {
  schema: {
    type: 'object',
    properties: {
      planets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            diameterKm: { type: 'number' }
          },
          required: ['name', 'diameterKm']
        }
      }
    },
    required: ['planets']
  }
})
const data = JSON.parse(res2.content)

// Image generation
const img = await jisr.generateImage('openai/gpt-image-1-mini', {
  prompt: 'A cat astronaut on Mars',
  size: '1024x1024',
})
console.log(img.images[0].base64 ? 'Got base64' : img.images[0].url)

// Text-to-speech
const speech = await jisr.speak('openai/gpt-4o-mini-tts', {
  input: 'Hello from jisr!',
  voice: 'nova',
})
// speech.audio is an ArrayBuffer, speech.contentType is 'audio/mpeg'
```

## Supported Providers

| Prefix | Provider | Capabilities | Env Var |
|---|---|---|---|
| `openai` | OpenAI | chat, stream, schema, image, tts | `OPENAI_API_KEY` |
| `anthropic` | Anthropic | chat, stream, schema | `ANTHROPIC_API_KEY` |
| `gemini` | Google Gemini | chat, stream, schema, image, tts | `GEMINI_API_KEY` |
| `groq` | Groq | chat, stream, schema | `GROQ_API_KEY` |
| `cerebras` | Cerebras | chat, stream | `CEREBRAS_API_KEY` |
| `mistral` | Mistral | chat, stream, schema | `MISTRAL_API_KEY` |
| `openrouter` | OpenRouter | chat, stream, schema | `OPENROUTER_API_KEY` |
| `bedrock` | AWS Bedrock | chat, stream | AWS SDK credentials |

### Model Routing

Models use `provider/model-id` format:

```ts
'openai/gpt-5-nano'                       // OpenAI
'anthropic/claude-haiku-4-5'              // Anthropic
'gemini/gemini-2.5-flash'                 // Google Gemini
'groq/llama-3.3-70b-versatile'            // Groq
'openrouter/deepseek/deepseek-v3.2'       // OpenRouter (nested provider/model)
'bedrock/anthropic.claude-3-5-sonnet'     // AWS Bedrock
```

### API Key Resolution

1. Explicit `apiKey` in config: `providers.openai.apiKey`
2. Prefixed env var: `JISR_OPENAI_API_KEY`
3. Standard env var: `OPENAI_API_KEY`

## Streaming

```ts
const stream = await jisr.stream('openai/gpt-5-nano', [
  { role: 'user', content: 'Tell me a story.' }
])

for await (const chunk of stream) {
  if (chunk.type === 'content') process.stdout.write(chunk.content!)
}

// Get final response with usage/cost/timing after stream completes
const response = await stream.finalResponse()
console.log(response.usage)
console.log(response.cost)
```

Calling `finalResponse()` without iterating first will automatically drain the stream.

## Structured Output

Pass a JSON schema via `schema`. jisr translates it to each provider's native format:

- **OpenAI/Groq/Mistral/OpenRouter**: `response_format.json_schema` (strict mode with `additionalProperties: false`)
- **Gemini**: `generationConfig.responseSchema`
- **Anthropic/Bedrock**: System prompt injection (no native JSON mode)

## Image Generation

```ts
// OpenAI
const result = await jisr.generateImage('openai/gpt-image-1-mini', {
  prompt: 'A solid blue square on white background',
  size: '1024x1024',
  quality: 'medium',
  n: 1,
})

// Gemini (Nano Banana)
const result2 = await jisr.generateImage('gemini/gemini-2.5-flash-image', {
  prompt: 'Watercolor painting of a forest',
})
```

## Text-to-Speech

```ts
// OpenAI
const speech = await jisr.speak('openai/gpt-4o-mini-tts', {
  input: 'Hello from jisr!',
  voice: 'nova',
})

// Gemini
const speech2 = await jisr.speak('gemini/gemini-2.5-flash-preview-tts', {
  input: 'Hello from jisr!',
})

// speech.audio is an ArrayBuffer
// speech.contentType is 'audio/mpeg', 'audio/wav', etc.
```

## Cost & Usage Tracking

Every request is tracked automatically:

```ts
const jisr = createJisr()

await jisr.chat('openai/gpt-5-nano', [{ role: 'user', content: 'Hi' }])
await jisr.chat('gemini/gemini-2.5-flash', [{ role: 'user', content: 'Hi' }])

const usage = jisr.getUsage()
console.log(usage.totalCost)               // Total $ across all requests
console.log(usage.totalTokens)             // Total tokens
console.log(usage.requestCount)            // 2
console.log(usage.byProvider)              // { openai: {...}, gemini: {...} }
console.log(usage.byModel)                 // { 'openai/gpt-5-nano': {...}, ... }
console.log(usage.averageTtft)             // Average time-to-first-token (ms)
console.log(usage.averageTokensPerSecond)  // Average throughput

jisr.resetUsage() // Clear tracking
```

## Error Handling

All errors extend `JisrError` with `provider`, `model`, and `statusCode`:

```ts
import {
  AuthenticationError, RateLimitError,
  ContentFilterError, ContextLengthError,
  InvalidRequestError, ProviderError, ModelNotFoundError,
  isRetryable,
} from 'jisr'

try {
  await jisr.chat('openai/gpt-5-nano', messages)
} catch (err) {
  if (err instanceof RateLimitError) {
    console.log(`Rate limited by ${err.provider}, retry after ${err.retryAfter}s`)
  }
  if (isRetryable(err)) {
    // RateLimitError, ProviderError — already retried per RetryConfig
  }
}
```

| Error | Status | Retryable |
|---|---|---|
| `AuthenticationError` | 401 | No |
| `RateLimitError` | 429 | Yes |
| `ContentFilterError` | 400 | No |
| `ContextLengthError` | 400 | No |
| `InvalidRequestError` | 400 | No |
| `ProviderError` | 5xx | Yes |
| `ModelNotFoundError` | — | No |

Retry defaults: 2 retries, 500ms initial delay, 2x backoff, 8s max delay.

## Configuration

```ts
const jisr = createJisr({
  providers: {
    openai: { apiKey: 'sk-...' },
    anthropic: { apiKey: '...' },
    bedrock: { region: 'us-east-1', accessKeyId: '...', secretAccessKey: '...' },
  },
  defaults: { temperature: 0.7, maxTokens: 2048 },
  retry: { maxRetries: 3, initialDelayMs: 1000, maxDelayMs: 10000, backoffMultiplier: 2 },
  envResolver: (key) => mySecretStore.get(key), // Custom env (edge/browser)
})
```

## Browser Usage

```ts
import { createJisr } from 'jisr/browser'

const jisr = createJisr({
  providers: { openai: { apiKey: userProvidedKey } },
  envResolver: () => undefined,
})
```

## Demo Playground

A self-contained demo server + UI for testing all providers and capabilities:

```bash
npx tsx demo/server.ts
# Open http://localhost:3456
```

Supports chat (with streaming), image generation, and TTS across 40+ models. Requires API keys in `.env`.

## Benchmark CLI

```bash
jisr-bench --models "openai/gpt-5-nano,gemini/gemini-2.5-flash" --prompt "Explain monads"
jisr-bench --models "groq/llama-3.3-70b-versatile,cerebras/llama-3.3-70b" \
  --prompt "Write a quicksort" --stream --runs 3
```

```
┌─────────────────────────┬──────┬───────┬─────────┬─────────┬────────┐
│ Model                   │ TTFT │ Total │ Tok/sec │ Cost    │ Status │
├─────────────────────────┼──────┼───────┼─────────┼─────────┼────────┤
│ openai/gpt-5-nano       │ 210ms│ 0.8s  │ 142.3   │ $0.0001 │ OK     │
│ gemini/gemini-2.5-flash │ 189ms│ 1.1s  │ 98.7    │ $0.0002 │ OK     │
└─────────────────────────┴──────┴───────┴─────────┴─────────┴────────┘
```

## Architecture

```
src/
├── client.ts            # createJisr() entry point
├── types.ts             # All TypeScript interfaces
├── cost.ts              # Cost calculation engine
├── pricing.json         # Model pricing database
├── errors.ts            # Typed error hierarchy
├── retry.ts             # Exponential backoff
├── stream.ts            # SSE stream normalizer
├── tracking.ts          # Usage tracking
├── capabilities/
│   ├── chat.ts          # Chat + streaming orchestration
│   ├── image.ts         # Image generation
│   └── speech.ts        # Text-to-speech
├── providers/
│   ├── registry.ts      # Provider routing
│   ├── types.ts         # Adapter interface
│   ├── openai-compatible.ts  # OpenAI, Groq, Cerebras, Mistral, OpenRouter
│   ├── anthropic.ts     # Anthropic
│   ├── gemini.ts        # Google Gemini
│   └── bedrock.ts       # AWS Bedrock
└── utils/
    ├── env.ts           # API key resolution
    └── sse.ts           # SSE parser
```

## License

MIT
