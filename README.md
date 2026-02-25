# jisr

Lightweight TypeScript LLM transport layer. One interface for chat, streaming, structured output, image generation, and text-to-speech across OpenAI, Anthropic, Gemini, Groq, Cerebras, Mistral, OpenRouter, and AWS Bedrock. Includes automatic cost tracking, retry with exponential backoff, and a benchmark CLI. Zero runtime dependencies.

## Install

```bash
npm install jisr
```

Requires Node.js >= 18.

## Quick Start

```ts
import { createJisr } from 'jisr'

const jisr = createJisr()

// Basic chat
const res = await jisr.chat('openai/gpt-4o', [
  { role: 'user', content: 'Explain TCP in one sentence.' }
])
console.log(res.content)
console.log(res.cost)   // { inputCost, outputCost, totalCost }
console.log(res.timing) // { ttft, totalMs, tokensPerSecond }

// Streaming
const stream = await jisr.stream('anthropic/claude-sonnet-4-20250514', [
  { role: 'user', content: 'Write a haiku about TypeScript.' }
])
for await (const chunk of stream) {
  if (chunk.type === 'content') process.stdout.write(chunk.content!)
}
const final = await stream.finalResponse()
console.log(final.usage) // { promptTokens, completionTokens, totalTokens }

// Structured output
const res2 = await jisr.chat('gemini/gemini-2.0-flash', [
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
```

## Supported Providers

| Prefix       | Provider    | Adapter           | Env Var(s)                                      |
|--------------|-------------|-------------------|-------------------------------------------------|
| `openai`     | OpenAI      | openai-compatible | `JISR_OPENAI_API_KEY`, `OPENAI_API_KEY`         |
| `anthropic`  | Anthropic   | anthropic         | `JISR_ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY`   |
| `gemini`     | Google      | gemini            | `JISR_GEMINI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY` |
| `groq`       | Groq        | openai-compatible | `JISR_GROQ_API_KEY`, `GROQ_API_KEY`             |
| `cerebras`   | Cerebras    | openai-compatible | `JISR_CEREBRAS_API_KEY`, `CEREBRAS_API_KEY`     |
| `mistral`    | Mistral     | openai-compatible | `JISR_MISTRAL_API_KEY`, `MISTRAL_API_KEY`       |
| `openrouter` | OpenRouter  | openai-compatible | `JISR_OPENROUTER_API_KEY`, `OPENROUTER_API_KEY` |
| `bedrock`    | AWS Bedrock | bedrock           | AWS SDK credentials                              |

## Model Routing

Models use `provider/model-id` format. The prefix determines which adapter and base URL to use:

```ts
'openai/gpt-4o'                    // OpenAI
'anthropic/claude-sonnet-4-20250514'       // Anthropic
'gemini/gemini-2.0-flash'          // Google Gemini
'groq/llama-3.3-70b-versatile'    // Groq
'cerebras/llama-3.3-70b'          // Cerebras
'mistral/mistral-large-latest'    // Mistral
'openrouter/meta-llama/llama-3-70b' // OpenRouter
'bedrock/anthropic.claude-3-5-sonnet' // AWS Bedrock
```

## Streaming

```ts
const stream = await jisr.stream('openai/gpt-4o', [
  { role: 'user', content: 'Tell me a story.' }
])

// Iterate over chunks
for await (const chunk of stream) {
  if (chunk.type === 'content') {
    process.stdout.write(chunk.content!)
  }
}

// Get final response with usage/cost/timing after stream completes
const response = await stream.finalResponse()
console.log(response.usage)
console.log(response.cost)
```

Calling `finalResponse()` without iterating first will automatically drain the stream.

## Structured Output

Pass a JSON schema via `schema`. jisr translates it to each provider's native format:

- **OpenAI/Groq/Mistral/OpenRouter**: `response_format.json_schema`
- **Gemini**: `generationConfig.responseSchema`
- **Anthropic/Bedrock**: System prompt injection (no native JSON mode)

```ts
const res = await jisr.chat('openai/gpt-4o', [
  { role: 'user', content: 'Extract: John is 30 and lives in NYC' }
], {
  schema: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      age: { type: 'number' },
      city: { type: 'string' }
    },
    required: ['name', 'age', 'city']
  }
})

const person = JSON.parse(res.content)
// { name: "John", age: 30, city: "NYC" }
```

## Image Generation

```ts
// OpenAI
const result = await jisr.generateImage('openai/dall-e-3', {
  prompt: 'A cat astronaut on Mars',
  size: '1024x1024',
  quality: 'hd',
})
console.log(result.images[0].url)
console.log(result.cost)

// Gemini
const result2 = await jisr.generateImage('gemini/imagen-3', {
  prompt: 'Watercolor painting of a forest',
  n: 2,
})
for (const img of result2.images) {
  console.log(img.base64 ? 'Got base64 data' : img.url)
}
```

## Text-to-Speech

```ts
// OpenAI
const speech = await jisr.speak('openai/tts-1-hd', {
  input: 'Hello from jisr!',
  voice: 'nova',
  speed: 1.0,
})
// speech.audio is an ArrayBuffer
// speech.contentType is 'audio/mpeg' etc.
console.log(speech.cost)

// Gemini
const speech2 = await jisr.speak('gemini/gemini-2.0-flash', {
  input: 'Hello from jisr!',
  voice: 'Kore',
})
```

## Cost & Usage Tracking

Every request is tracked automatically. Call `getUsage()` for a session summary:

```ts
const jisr = createJisr()

await jisr.chat('openai/gpt-4o', [{ role: 'user', content: 'Hi' }])
await jisr.chat('anthropic/claude-sonnet-4-20250514', [{ role: 'user', content: 'Hi' }])

const usage = jisr.getUsage()
console.log(usage.totalCost)               // Total $ across all requests
console.log(usage.totalTokens)             // Total tokens
console.log(usage.requestCount)            // 2
console.log(usage.byProvider)              // { openai: { cost, tokens, requests }, anthropic: { ... } }
console.log(usage.byModel)                 // { 'openai/gpt-4o': { ... }, ... }
console.log(usage.averageTtft)             // Average time-to-first-token (ms)
console.log(usage.averageTokensPerSecond)  // Average throughput

jisr.resetUsage() // Clear tracking
```

## Error Handling

All errors extend `JisrError` and include `provider`, `model`, and `statusCode`:

```ts
import {
  JisrError, AuthenticationError, RateLimitError,
  ContentFilterError, ContextLengthError,
  InvalidRequestError, ProviderError, ModelNotFoundError,
  isRetryable,
} from 'jisr'

try {
  await jisr.chat('openai/gpt-4o', messages)
} catch (err) {
  if (err instanceof RateLimitError) {
    console.log(`Rate limited by ${err.provider}, retry after ${err.retryAfter}s`)
  }
  if (err instanceof ContextLengthError) {
    console.log(`Max tokens: ${err.maxTokens}`)
  }
  if (isRetryable(err)) {
    // RateLimitError, ProviderError, network errors
    // (these are already retried automatically per RetryConfig)
  }
}
```

| Error                | Status | Retryable |
|----------------------|--------|-----------|
| `AuthenticationError`| 401    | No        |
| `RateLimitError`     | 429    | Yes       |
| `ContentFilterError` | 400    | No        |
| `ContextLengthError` | 400    | No        |
| `InvalidRequestError`| 400    | No        |
| `ProviderError`      | 5xx    | Yes       |
| `ModelNotFoundError` | -      | No        |

Retry defaults: 2 retries, 500ms initial delay, 2x backoff, 8s max delay.

## Configuration

```ts
import { createJisr } from 'jisr'

const jisr = createJisr({
  // Provider-specific config
  providers: {
    openai: {
      apiKey: 'sk-...',          // Explicit key (highest priority)
      baseUrl: 'https://...',    // Override base URL
    },
    anthropic: { apiKey: '...' },
    bedrock: {
      region: 'us-east-1',
      accessKeyId: '...',
      secretAccessKey: '...',
    },
  },

  // Default params for all chat requests
  defaults: {
    temperature: 0.7,
    maxTokens: 2048,
  },

  // Retry config
  retry: {
    maxRetries: 3,
    initialDelayMs: 1000,
    maxDelayMs: 10000,
    backoffMultiplier: 2,
  },

  // Custom env resolver (useful in edge runtimes / browsers)
  envResolver: (key) => mySecretStore.get(key),
})
```

### API Key Resolution Order

1. Explicit `apiKey` in `providers.<name>.apiKey`
2. `JISR_<PROVIDER>_API_KEY` env var
3. `<PROVIDER>_API_KEY` env var (e.g. `OPENAI_API_KEY`)

## Browser Usage

Import from `jisr/browser` for a tree-shaken bundle suitable for client-side BYOK (bring your own key) use:

```ts
import { createJisr } from 'jisr/browser'

const jisr = createJisr({
  providers: {
    openai: { apiKey: userProvidedKey },
  },
  envResolver: () => undefined, // No process.env in browsers
})

const res = await jisr.chat('openai/gpt-4o-mini', [
  { role: 'user', content: 'Hello!' }
])
```

## Benchmark CLI

Compare models side-by-side:

```bash
# Basic comparison
jisr-bench --models "openai/gpt-4o,anthropic/claude-sonnet-4-20250514" --prompt "Explain monads"

# With streaming and multiple runs
jisr-bench --models "groq/llama-3.3-70b-versatile,cerebras/llama-3.3-70b" \
  --prompt "Write a quicksort in Python" \
  --stream --runs 3
```

Output:

```
┌─────────────────────────────┬──────┬───────┬─────────┬─────────┬────────┐
│ Model                       │ TTFT │ Total │ Tok/sec │ Cost    │ Status │
├─────────────────────────────┼──────┼───────┼─────────┼─────────┼────────┤
│ openai/gpt-4o               │ 312ms│ 1.2s  │ 85.3    │ $0.0021 │ OK     │
│ anthropic/claude-sonnet-4-20250514  │ 445ms│ 1.8s  │ 62.1    │ $0.0018 │ OK     │
└─────────────────────────────┴──────┴───────┴─────────┴─────────┴────────┘
```

## License

MIT
