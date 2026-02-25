# Jisr Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build jisr — a lightweight TypeScript LLM transport layer with 4 provider adapters, streaming-first, automatic cost/speed tracking.

**Architecture:** Hybrid pattern — functional provider adapters (pure transform functions) behind a `createJisr()` client factory. Native `fetch` for HTTP, AWS SDK for Bedrock. Two entry points: full (`jisr`) and tree-shaken (`jisr/browser`).

**Tech Stack:** TypeScript 5.7+, native fetch, vitest, tsup, zod (optional peer dep), @aws-sdk/client-bedrock-runtime (optional peer dep)

**Design doc:** `docs/plans/2026-02-25-jisr-design.md`

---

## Phase 1: Foundation (Tasks 1-5)

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `src/index.ts` (empty placeholder)

**Step 1: Create package.json**

```json
{
  "name": "jisr",
  "version": "0.1.0",
  "description": "Lightweight multi-provider LLM transport layer",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./browser": {
      "types": "./dist/browser.d.ts",
      "import": "./dist/browser.js"
    },
    "./providers/*": {
      "types": "./dist/providers/*.d.ts",
      "import": "./dist/providers/*.js"
    }
  },
  "bin": {
    "jisr-bench": "./dist/benchmark/cli.js"
  },
  "files": ["dist"],
  "scripts": {
    "build": "tsup",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "lint": "tsc --noEmit"
  },
  "peerDependencies": {
    "@aws-sdk/client-bedrock-runtime": "^3.0.0",
    "zod": "^3.0.0 || ^4.0.0"
  },
  "peerDependenciesMeta": {
    "@aws-sdk/client-bedrock-runtime": { "optional": true },
    "zod": { "optional": true }
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "tsup": "^8.0.0",
    "zod": "^4.0.0",
    "zod-to-json-schema": "^3.24.0"
  },
  "engines": {
    "node": ">=18.0.0"
  },
  "license": "MIT"
}
```

**Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM"],
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "exactOptionalPropertyTypes": false
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "tests", "benchmark"]
}
```

**Step 3: Create vitest.config.ts**

```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/browser.ts']
    }
  }
})
```

**Step 4: Create .gitignore**

```
node_modules/
dist/
*.tsbuildinfo
.env
.env.*
```

**Step 5: Create src/index.ts placeholder**

```typescript
// jisr — lightweight multi-provider LLM transport layer
export {}
```

**Step 6: Install dependencies**

Run: `npm install`

**Step 7: Verify setup**

Run: `npx tsc --noEmit`
Expected: No errors (empty project compiles)

Run: `npx vitest run`
Expected: "No test files found" (no tests yet, but vitest works)

**Step 8: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore src/index.ts package-lock.json
git commit -m "chore: scaffold jisr project"
```

---

### Task 2: Shared Types

**Files:**
- Create: `src/types.ts`
- Create: `tests/types.test.ts`

**Step 1: Write the test**

```typescript
// tests/types.test.ts
import { describe, it, expectTypeOf } from 'vitest'
import type {
  Message, ContentPart, ImageSource,
  ChatParams, ImageParams, SpeechParams,
  JisrResponse, TokenUsage, Cost, Timing,
  JisrStreamChunk, JisrImageResponse, JisrSpeechResponse,
  JisrConfig, UsageSummary
} from '../src/types.js'

describe('types', () => {
  it('Message accepts string content', () => {
    const msg: Message = { role: 'user', content: 'hello' }
    expectTypeOf(msg.role).toEqualTypeOf<'system' | 'user' | 'assistant'>()
    expectTypeOf(msg.content).toEqualTypeOf<string | ContentPart[]>()
  })

  it('Message accepts multimodal content', () => {
    const msg: Message = {
      role: 'user',
      content: [
        { type: 'text', text: 'describe this' },
        { type: 'image', source: { type: 'url', url: 'https://example.com/img.png' } }
      ]
    }
    expectTypeOf(msg.content).toEqualTypeOf<string | ContentPart[]>()
  })

  it('ChatParams has required and optional fields', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.7,
      maxTokens: 1000,
    }
    expectTypeOf(params.messages).toEqualTypeOf<Message[]>()
    expectTypeOf(params.temperature).toEqualTypeOf<number | undefined>()
  })

  it('JisrResponse has all required fields', () => {
    expectTypeOf<JisrResponse>().toHaveProperty('id')
    expectTypeOf<JisrResponse>().toHaveProperty('model')
    expectTypeOf<JisrResponse>().toHaveProperty('content')
    expectTypeOf<JisrResponse>().toHaveProperty('finishReason')
    expectTypeOf<JisrResponse>().toHaveProperty('usage')
    expectTypeOf<JisrResponse>().toHaveProperty('cost')
    expectTypeOf<JisrResponse>().toHaveProperty('timing')
    expectTypeOf<JisrResponse>().toHaveProperty('provider')
  })

  it('JisrStreamChunk discriminates by type', () => {
    const content: JisrStreamChunk = { type: 'content', content: 'hi' }
    const done: JisrStreamChunk = { type: 'done', usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } }
    expectTypeOf(content.type).toEqualTypeOf<'content' | 'done' | 'error'>()
  })

  it('Cost fields are numbers in USD', () => {
    expectTypeOf<Cost>().toHaveProperty('inputCost')
    expectTypeOf<Cost>().toHaveProperty('outputCost')
    expectTypeOf<Cost>().toHaveProperty('totalCost')
  })

  it('ImageSource accepts url or base64', () => {
    const urlSrc: ImageSource = { type: 'url', url: 'https://example.com/img.png' }
    const b64Src: ImageSource = { type: 'base64', mediaType: 'image/png', data: 'abc123' }
    expectTypeOf(urlSrc).toMatchTypeOf<ImageSource>()
    expectTypeOf(b64Src).toMatchTypeOf<ImageSource>()
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/types.test.ts`
Expected: FAIL — cannot resolve `../src/types.js`

**Step 3: Write the types**

```typescript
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
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/types.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/types.ts tests/types.test.ts
git commit -m "feat: add shared type definitions"
```

---

### Task 3: Error Hierarchy

**Files:**
- Create: `src/errors.ts`
- Create: `tests/errors.test.ts`

**Step 1: Write the test**

```typescript
// tests/errors.test.ts
import { describe, it, expect } from 'vitest'
import {
  JisrError, AuthenticationError, RateLimitError,
  ContentFilterError, ContextLengthError,
  InvalidRequestError, ProviderError, ModelNotFoundError,
  isRetryable
} from '../src/errors.js'

describe('JisrError', () => {
  it('creates base error with provider and model', () => {
    const err = new JisrError('something failed', 'openai', 'gpt-4o', 500)
    expect(err.message).toBe('something failed')
    expect(err.provider).toBe('openai')
    expect(err.model).toBe('gpt-4o')
    expect(err.statusCode).toBe(500)
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('JisrError')
  })
})

describe('error subclasses', () => {
  it('AuthenticationError is a JisrError', () => {
    const err = new AuthenticationError('bad key', 'anthropic', 'claude-sonnet-4-20250514', 401)
    expect(err).toBeInstanceOf(JisrError)
    expect(err.name).toBe('AuthenticationError')
    expect(err.statusCode).toBe(401)
  })

  it('RateLimitError includes retryAfter', () => {
    const err = new RateLimitError('rate limited', 'openai', 'gpt-4o', 30)
    expect(err.statusCode).toBe(429)
    expect(err.retryAfter).toBe(30)
  })

  it('ContextLengthError includes maxTokens', () => {
    const err = new ContextLengthError('too long', 'gemini', 'gemini-2.5-flash', 200000)
    expect(err.maxTokens).toBe(200000)
  })

  it('ModelNotFoundError has no statusCode', () => {
    const err = new ModelNotFoundError('unknown/model')
    expect(err.provider).toBe('unknown')
    expect(err.model).toBe('unknown/model')
    expect(err.statusCode).toBeUndefined()
  })
})

describe('isRetryable', () => {
  it('returns true for RateLimitError', () => {
    expect(isRetryable(new RateLimitError('rate limited', 'openai', 'gpt-4o'))).toBe(true)
  })

  it('returns true for ProviderError', () => {
    expect(isRetryable(new ProviderError('server error', 'openai', 'gpt-4o', 500))).toBe(true)
  })

  it('returns false for AuthenticationError', () => {
    expect(isRetryable(new AuthenticationError('bad key', 'openai', 'gpt-4o', 401))).toBe(false)
  })

  it('returns false for InvalidRequestError', () => {
    expect(isRetryable(new InvalidRequestError('bad params', 'openai', 'gpt-4o', 400))).toBe(false)
  })

  it('returns false for ContentFilterError', () => {
    expect(isRetryable(new ContentFilterError('blocked', 'openai', 'gpt-4o'))).toBe(false)
  })

  it('returns false for ContextLengthError', () => {
    expect(isRetryable(new ContextLengthError('too long', 'openai', 'gpt-4o', 128000))).toBe(false)
  })

  it('returns true for generic network errors', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true)
  })

  it('returns false for random errors', () => {
    expect(isRetryable(new Error('something else'))).toBe(false)
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/errors.test.ts`
Expected: FAIL — cannot resolve `../src/errors.js`

**Step 3: Write the implementation**

```typescript
// src/errors.ts

export class JisrError extends Error {
  readonly provider: string
  readonly model: string
  readonly statusCode?: number

  constructor(message: string, provider: string, model: string, statusCode?: number) {
    super(message)
    this.name = 'JisrError'
    this.provider = provider
    this.model = model
    this.statusCode = statusCode
  }
}

export class AuthenticationError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 401) {
    super(message, provider, model, statusCode)
    this.name = 'AuthenticationError'
  }
}

export class RateLimitError extends JisrError {
  readonly retryAfter?: number

  constructor(message: string, provider: string, model: string, retryAfter?: number) {
    super(message, provider, model, 429)
    this.name = 'RateLimitError'
    this.retryAfter = retryAfter
  }
}

export class ContentFilterError extends JisrError {
  constructor(message: string, provider: string, model: string) {
    super(message, provider, model, 400)
    this.name = 'ContentFilterError'
  }
}

export class ContextLengthError extends JisrError {
  readonly maxTokens: number

  constructor(message: string, provider: string, model: string, maxTokens: number) {
    super(message, provider, model, 400)
    this.name = 'ContextLengthError'
    this.maxTokens = maxTokens
  }
}

export class InvalidRequestError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 400) {
    super(message, provider, model, statusCode)
    this.name = 'InvalidRequestError'
  }
}

export class ProviderError extends JisrError {
  constructor(message: string, provider: string, model: string, statusCode: number = 500) {
    super(message, provider, model, statusCode)
    this.name = 'ProviderError'
  }
}

export class ModelNotFoundError extends JisrError {
  constructor(model: string) {
    super(`Unknown model or provider: ${model}`, 'unknown', model)
    this.name = 'ModelNotFoundError'
  }
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof RateLimitError) return true
  if (error instanceof ProviderError) return true
  if (error instanceof TypeError && error.message.includes('fetch')) return true
  return false
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/errors.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/errors.ts tests/errors.test.ts
git commit -m "feat: add unified error hierarchy"
```

---

### Task 4: Pricing Table & Cost Calculator

**Files:**
- Create: `src/pricing.json`
- Create: `src/cost.ts`
- Create: `tests/cost.test.ts`

**Step 1: Write the test**

```typescript
// tests/cost.test.ts
import { describe, it, expect } from 'vitest'
import { calculateCost, lookupPricing } from '../src/cost.js'
import type { TokenUsage } from '../src/types.js'

describe('lookupPricing', () => {
  it('finds pricing for known model', () => {
    const pricing = lookupPricing('openai/gpt-4o')
    expect(pricing).toBeDefined()
    expect(pricing!.inputCostPerMToken).toBeGreaterThan(0)
    expect(pricing!.outputCostPerMToken).toBeGreaterThan(0)
  })

  it('returns null for unknown model', () => {
    expect(lookupPricing('unknown/model-xyz')).toBeNull()
  })

  it('finds pricing for all major models', () => {
    const models = [
      'anthropic/claude-sonnet-4-20250514',
      'openai/gpt-4o',
      'gemini/gemini-2.5-flash',
      'groq/llama-3.3-70b-versatile',
    ]
    for (const model of models) {
      expect(lookupPricing(model), `missing pricing for ${model}`).not.toBeNull()
    }
  })
})

describe('calculateCost', () => {
  it('calculates cost for known model', () => {
    const usage: TokenUsage = { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 }
    const cost = calculateCost('openai/gpt-4o', usage)
    expect(cost.inputCost).toBeGreaterThan(0)
    expect(cost.outputCost).toBeGreaterThan(0)
    expect(cost.totalCost).toBeCloseTo(cost.inputCost + cost.outputCost, 10)
  })

  it('returns zero cost for unknown model', () => {
    const usage: TokenUsage = { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 }
    const cost = calculateCost('unknown/model', usage)
    expect(cost.totalCost).toBe(0)
  })

  it('calculates correctly with known values', () => {
    // gpt-4o: $2.50 input / $10.00 output per 1M tokens
    const usage: TokenUsage = { promptTokens: 1_000_000, completionTokens: 1_000_000, totalTokens: 2_000_000 }
    const cost = calculateCost('openai/gpt-4o', usage)
    expect(cost.inputCost).toBeCloseTo(2.5, 2)
    expect(cost.outputCost).toBeCloseTo(10.0, 2)
    expect(cost.totalCost).toBeCloseTo(12.5, 2)
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/cost.test.ts`
Expected: FAIL

**Step 3: Create pricing.json**

Create `src/pricing.json` with current model pricing. Include at minimum these models:

```json
{
  "openai/gpt-4o": {
    "inputCostPerMToken": 2.5,
    "outputCostPerMToken": 10.0,
    "maxInputTokens": 128000,
    "maxOutputTokens": 16384,
    "capabilities": ["chat", "vision", "image"]
  },
  "openai/gpt-4o-mini": {
    "inputCostPerMToken": 0.15,
    "outputCostPerMToken": 0.6,
    "maxInputTokens": 128000,
    "maxOutputTokens": 16384,
    "capabilities": ["chat", "vision"]
  },
  "openai/gpt-4.1": {
    "inputCostPerMToken": 2.0,
    "outputCostPerMToken": 8.0,
    "maxInputTokens": 1047576,
    "maxOutputTokens": 32768,
    "capabilities": ["chat", "vision"]
  },
  "openai/gpt-4.1-mini": {
    "inputCostPerMToken": 0.4,
    "outputCostPerMToken": 1.6,
    "maxInputTokens": 1047576,
    "maxOutputTokens": 32768,
    "capabilities": ["chat", "vision"]
  },
  "openai/gpt-4.1-nano": {
    "inputCostPerMToken": 0.1,
    "outputCostPerMToken": 0.4,
    "maxInputTokens": 1047576,
    "maxOutputTokens": 32768,
    "capabilities": ["chat", "vision"]
  },
  "openai/o3": {
    "inputCostPerMToken": 2.0,
    "outputCostPerMToken": 8.0,
    "maxInputTokens": 200000,
    "maxOutputTokens": 100000,
    "capabilities": ["chat", "vision"]
  },
  "openai/o4-mini": {
    "inputCostPerMToken": 1.1,
    "outputCostPerMToken": 4.4,
    "maxInputTokens": 200000,
    "maxOutputTokens": 100000,
    "capabilities": ["chat", "vision"]
  },
  "openai/gpt-image-1": {
    "inputCostPerMToken": 0,
    "outputCostPerMToken": 0,
    "capabilities": ["image"],
    "imagePricing": {
      "low": { "1024x1024": 0.011, "1024x1536": 0.016, "1536x1024": 0.016 },
      "medium": { "1024x1024": 0.042, "1024x1536": 0.063, "1536x1024": 0.063 },
      "high": { "1024x1024": 0.167, "1024x1536": 0.25, "1536x1024": 0.25 }
    }
  },
  "openai/tts-1": {
    "inputCostPerMToken": 0,
    "outputCostPerMToken": 0,
    "capabilities": ["speech"],
    "speechCostPer1MChars": 15.0
  },
  "openai/tts-1-hd": {
    "inputCostPerMToken": 0,
    "outputCostPerMToken": 0,
    "capabilities": ["speech"],
    "speechCostPer1MChars": 30.0
  },
  "openai/gpt-4o-mini-tts": {
    "inputCostPerMToken": 0,
    "outputCostPerMToken": 0,
    "capabilities": ["speech"],
    "speechCostPer1MChars": 0.6
  },
  "anthropic/claude-opus-4-20250514": {
    "inputCostPerMToken": 15.0,
    "outputCostPerMToken": 75.0,
    "maxInputTokens": 200000,
    "maxOutputTokens": 32000,
    "capabilities": ["chat", "vision"]
  },
  "anthropic/claude-sonnet-4-20250514": {
    "inputCostPerMToken": 3.0,
    "outputCostPerMToken": 15.0,
    "maxInputTokens": 200000,
    "maxOutputTokens": 64000,
    "capabilities": ["chat", "vision"]
  },
  "anthropic/claude-3-5-haiku-20241022": {
    "inputCostPerMToken": 0.8,
    "outputCostPerMToken": 4.0,
    "maxInputTokens": 200000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat", "vision"]
  },
  "gemini/gemini-2.5-pro": {
    "inputCostPerMToken": 1.25,
    "outputCostPerMToken": 10.0,
    "maxInputTokens": 1048576,
    "maxOutputTokens": 65536,
    "capabilities": ["chat", "vision"]
  },
  "gemini/gemini-2.5-flash": {
    "inputCostPerMToken": 0.15,
    "outputCostPerMToken": 0.6,
    "maxInputTokens": 1048576,
    "maxOutputTokens": 65536,
    "capabilities": ["chat", "vision"]
  },
  "gemini/gemini-2.0-flash": {
    "inputCostPerMToken": 0.1,
    "outputCostPerMToken": 0.4,
    "maxInputTokens": 1048576,
    "maxOutputTokens": 8192,
    "capabilities": ["chat", "vision"]
  },
  "gemini/gemini-2.5-flash-preview-tts": {
    "inputCostPerMToken": 0.15,
    "outputCostPerMToken": 0.6,
    "capabilities": ["speech"]
  },
  "groq/llama-3.3-70b-versatile": {
    "inputCostPerMToken": 0.59,
    "outputCostPerMToken": 0.79,
    "maxInputTokens": 128000,
    "maxOutputTokens": 32768,
    "capabilities": ["chat"]
  },
  "groq/llama-3.1-8b-instant": {
    "inputCostPerMToken": 0.05,
    "outputCostPerMToken": 0.08,
    "maxInputTokens": 128000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat"]
  },
  "cerebras/llama-3.3-70b": {
    "inputCostPerMToken": 0.85,
    "outputCostPerMToken": 1.2,
    "maxInputTokens": 128000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat"]
  },
  "mistral/mistral-large-latest": {
    "inputCostPerMToken": 2.0,
    "outputCostPerMToken": 6.0,
    "maxInputTokens": 128000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat", "vision"]
  },
  "mistral/mistral-small-latest": {
    "inputCostPerMToken": 0.1,
    "outputCostPerMToken": 0.3,
    "maxInputTokens": 128000,
    "maxOutputTokens": 8192,
    "capabilities": ["chat", "vision"]
  }
}
```

**Step 4: Write cost.ts**

```typescript
// src/cost.ts
import pricingData from './pricing.json' with { type: 'json' }
import type { TokenUsage, Cost } from './types.js'

interface ModelPricing {
  inputCostPerMToken: number
  outputCostPerMToken: number
  maxInputTokens?: number
  maxOutputTokens?: number
  capabilities?: string[]
  imagePricing?: Record<string, Record<string, number>>
  speechCostPer1MChars?: number
}

const pricing: Record<string, ModelPricing> = pricingData

export function lookupPricing(model: string): ModelPricing | null {
  return pricing[model] ?? null
}

export function calculateCost(model: string, usage: TokenUsage): Cost {
  const p = lookupPricing(model)
  if (!p) {
    return { inputCost: 0, outputCost: 0, totalCost: 0 }
  }
  const inputCost = (usage.promptTokens / 1_000_000) * p.inputCostPerMToken
  const outputCost = (usage.completionTokens / 1_000_000) * p.outputCostPerMToken
  return {
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
  }
}

export function calculateImageCost(
  model: string,
  quality: string = 'medium',
  size: string = '1024x1024',
  n: number = 1
): Cost {
  const p = lookupPricing(model)
  const perImage = p?.imagePricing?.[quality]?.[size] ?? 0
  const totalCost = perImage * n
  return { inputCost: 0, outputCost: totalCost, totalCost }
}

export function calculateSpeechCost(model: string, charCount: number): Cost {
  const p = lookupPricing(model)
  const totalCost = p?.speechCostPer1MChars
    ? (charCount / 1_000_000) * p.speechCostPer1MChars
    : 0
  return { inputCost: 0, outputCost: totalCost, totalCost }
}
```

**Step 5: Run test to verify it passes**

Run: `npx vitest run tests/cost.test.ts`
Expected: PASS

**Step 6: Commit**

```bash
git add src/pricing.json src/cost.ts tests/cost.test.ts
git commit -m "feat: add pricing table and cost calculator"
```

---

### Task 5: Retry Logic

**Files:**
- Create: `src/retry.ts`
- Create: `tests/retry.test.ts`

**Step 1: Write the test**

```typescript
// tests/retry.test.ts
import { describe, it, expect, vi } from 'vitest'
import { withRetry } from '../src/retry.js'
import { RateLimitError, ProviderError, AuthenticationError } from '../src/errors.js'

describe('withRetry', () => {
  it('returns result on first success', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('retries on ProviderError and succeeds', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('retries on RateLimitError and succeeds', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new RateLimitError('rate limited', 'openai', 'gpt-4o'))
      .mockResolvedValue('ok')
    const result = await withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('does not retry AuthenticationError', async () => {
    const fn = vi.fn()
      .mockRejectedValue(new AuthenticationError('bad key', 'openai', 'gpt-4o', 401))
    await expect(withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })).rejects.toThrow(AuthenticationError)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('throws after max retries exhausted', async () => {
    const fn = vi.fn()
      .mockRejectedValue(new ProviderError('down', 'openai', 'gpt-4o', 500))
    await expect(withRetry(fn, { maxRetries: 2, initialDelayMs: 1 })).rejects.toThrow(ProviderError)
    expect(fn).toHaveBeenCalledTimes(3) // 1 initial + 2 retries
  })

  it('uses exponential backoff', async () => {
    const delays: number[] = []
    const originalSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      delays.push(ms)
      return originalSetTimeout(fn, 0) // execute immediately in test
    }) as typeof setTimeout)

    const fnMock = vi.fn()
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockRejectedValueOnce(new ProviderError('down', 'openai', 'gpt-4o', 500))
      .mockResolvedValue('ok')

    await withRetry(fnMock, { maxRetries: 3, initialDelayMs: 100, backoffMultiplier: 2 })
    expect(delays[0]).toBe(100)
    expect(delays[1]).toBe(200)
    vi.restoreAllMocks()
  })

  it('respects retryAfter on RateLimitError', async () => {
    const delays: number[] = []
    const originalSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      delays.push(ms)
      return originalSetTimeout(fn, 0)
    }) as typeof setTimeout)

    const fnMock = vi.fn()
      .mockRejectedValueOnce(new RateLimitError('rate limited', 'openai', 'gpt-4o', 5))
      .mockResolvedValue('ok')

    await withRetry(fnMock, { maxRetries: 2, initialDelayMs: 100 })
    expect(delays[0]).toBe(5000) // 5 seconds from retryAfter
    vi.restoreAllMocks()
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/retry.test.ts`
Expected: FAIL

**Step 3: Write the implementation**

```typescript
// src/retry.ts
import { isRetryable, RateLimitError } from './errors.js'
import type { RetryConfig } from './types.js'

const DEFAULT_RETRY: Required<RetryConfig> = {
  maxRetries: 2,
  initialDelayMs: 500,
  maxDelayMs: 8000,
  backoffMultiplier: 2,
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  config?: RetryConfig
): Promise<T> {
  const opts = { ...DEFAULT_RETRY, ...config }
  let lastError: unknown

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (!isRetryable(error) || attempt === opts.maxRetries) {
        throw error
      }
      const delay = error instanceof RateLimitError && error.retryAfter
        ? error.retryAfter * 1000
        : Math.min(opts.initialDelayMs * opts.backoffMultiplier ** attempt, opts.maxDelayMs)
      await sleep(delay)
    }
  }

  throw lastError
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/retry.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/retry.ts tests/retry.test.ts
git commit -m "feat: add retry with exponential backoff"
```

---

## Phase 2: Provider Adapters (Tasks 6-11)

### Task 6: SSE Parser

**Files:**
- Create: `src/utils/sse.ts`
- Create: `tests/sse.test.ts`

**Step 1: Write the test**

```typescript
// tests/sse.test.ts
import { describe, it, expect } from 'vitest'
import { parseSSE } from '../src/utils/sse.js'

function createReadableStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
}

describe('parseSSE', () => {
  it('parses single data lines', async () => {
    const stream = createReadableStream(['data: hello\n\n', 'data: world\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello', 'world'])
  })

  it('handles data split across chunks', async () => {
    const stream = createReadableStream(['da', 'ta: hel', 'lo\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('skips empty lines and comments', async () => {
    const stream = createReadableStream([': comment\n\ndata: hello\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('stops on [DONE]', async () => {
    const stream = createReadableStream(['data: hello\n\n', 'data: [DONE]\n\n', 'data: ignored\n\n'])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['hello'])
  })

  it('handles event: prefix lines (Anthropic format)', async () => {
    const stream = createReadableStream([
      'event: content_block_delta\ndata: {"type":"content_block_delta"}\n\n'
    ])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual(['{"type":"content_block_delta"}'])
  })

  it('handles empty stream', async () => {
    const stream = createReadableStream([])
    const events: string[] = []
    for await (const event of parseSSE(stream)) {
      events.push(event)
    }
    expect(events).toEqual([])
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/sse.test.ts`
Expected: FAIL

**Step 3: Write the implementation**

```typescript
// src/utils/sse.ts

export async function* parseSSE(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  const reader = stream.getReader()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop()!

      for (const part of parts) {
        const lines = part.split('\n')
        let data = ''

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            data = line.slice(6)
          } else if (line.startsWith('data:')) {
            data = line.slice(5)
          }
          // Skip event:, id:, comment (:), and empty lines
        }

        if (!data) continue
        if (data === '[DONE]') return
        yield data
      }
    }
  } finally {
    reader.releaseLock()
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/sse.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/utils/sse.ts tests/sse.test.ts
git commit -m "feat: add SSE parser"
```

---

### Task 7: Provider Adapter Interface & Routing

**Files:**
- Create: `src/providers/types.ts`
- Create: `src/providers/registry.ts`
- Create: `src/utils/env.ts`
- Create: `tests/registry.test.ts`

**Step 1: Write the test**

```typescript
// tests/registry.test.ts
import { describe, it, expect } from 'vitest'
import { resolveProvider, parseModelString } from '../src/providers/registry.js'

describe('parseModelString', () => {
  it('parses simple prefix/model', () => {
    expect(parseModelString('openai/gpt-4o')).toEqual({ prefix: 'openai', modelId: 'gpt-4o' })
  })

  it('parses anthropic model', () => {
    expect(parseModelString('anthropic/claude-sonnet-4-20250514')).toEqual({
      prefix: 'anthropic', modelId: 'claude-sonnet-4-20250514'
    })
  })

  it('parses openrouter with nested path', () => {
    expect(parseModelString('openrouter/google/gemini-2.5-flash')).toEqual({
      prefix: 'openrouter', modelId: 'google/gemini-2.5-flash'
    })
  })

  it('parses bedrock model', () => {
    expect(parseModelString('bedrock/anthropic.claude-v2')).toEqual({
      prefix: 'bedrock', modelId: 'anthropic.claude-v2'
    })
  })

  it('throws on model without prefix', () => {
    expect(() => parseModelString('gpt-4o')).toThrow()
  })
})

describe('resolveProvider', () => {
  it('resolves openai to openai-compatible', () => {
    const { adapter, modelId } = resolveProvider('openai/gpt-4o')
    expect(adapter.id).toBe('openai-compatible')
    expect(modelId).toBe('gpt-4o')
  })

  it('resolves groq to openai-compatible', () => {
    const { adapter } = resolveProvider('groq/llama-3.3-70b')
    expect(adapter.id).toBe('openai-compatible')
  })

  it('resolves anthropic to anthropic', () => {
    const { adapter } = resolveProvider('anthropic/claude-sonnet-4-20250514')
    expect(adapter.id).toBe('anthropic')
  })

  it('resolves gemini to gemini', () => {
    const { adapter } = resolveProvider('gemini/gemini-2.5-flash')
    expect(adapter.id).toBe('gemini')
  })

  it('throws ModelNotFoundError for unknown prefix', () => {
    expect(() => resolveProvider('fakeprovider/model')).toThrow('Unknown model or provider')
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/registry.test.ts`
Expected: FAIL

**Step 3: Write provider types**

```typescript
// src/providers/types.ts
import type {
  ChatParams, TransformedRequest, JisrResponse,
  JisrStreamChunk, ProviderConfig, JsonSchema,
  ImageParams, JisrImageResponse,
  SpeechParams, JisrSpeechResponse, Capability
} from '../types.js'

export interface ProviderAdapter {
  id: string
  transformChatRequest(params: ChatParams, config: ProviderConfig, model: string): TransformedRequest
  transformChatResponse(raw: unknown, model: string): Pick<JisrResponse, 'id' | 'content' | 'finishReason' | 'usage' | 'raw'>
  parseStreamChunk(chunk: string): JisrStreamChunk | null
  isStreamDone(chunk: string): boolean
  getHeaders(config: ProviderConfig): Record<string, string>
  getEndpoint(config: ProviderConfig, capability: Capability, model: string, stream?: boolean): string
  mapError(statusCode: number, body: unknown, model: string): Error
  transformSchema?(jsonSchema: JsonSchema, model: string): Record<string, unknown>
  transformImageRequest?(params: ImageParams, config: ProviderConfig, model: string): TransformedRequest
  transformImageResponse?(raw: unknown): Pick<JisrImageResponse, 'images' | 'usage'>
  transformSpeechRequest?(params: SpeechParams, config: ProviderConfig, model: string): TransformedRequest
  transformSpeechResponse?(raw: Response): Promise<Pick<JisrSpeechResponse, 'audio' | 'contentType'>>
}
```

**Step 4: Write env utility**

```typescript
// src/utils/env.ts

const ENV_PREFIXES: Record<string, string[]> = {
  openai: ['JISR_OPENAI_API_KEY', 'OPENAI_API_KEY'],
  anthropic: ['JISR_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY'],
  gemini: ['JISR_GEMINI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  groq: ['JISR_GROQ_API_KEY', 'GROQ_API_KEY'],
  cerebras: ['JISR_CEREBRAS_API_KEY', 'CEREBRAS_API_KEY'],
  mistral: ['JISR_MISTRAL_API_KEY', 'MISTRAL_API_KEY'],
  openrouter: ['JISR_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'],
}

export function resolveApiKey(
  provider: string,
  explicit?: string,
  envResolver?: (key: string) => string | undefined
): string | undefined {
  if (explicit) return explicit

  const resolve = envResolver ?? defaultEnvResolver
  const keys = ENV_PREFIXES[provider] ?? []
  for (const key of keys) {
    const value = resolve(key)
    if (value) return value
  }
  return undefined
}

function defaultEnvResolver(key: string): string | undefined {
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key]
  }
  return undefined
}
```

**Step 5: Write registry with stub adapters**

```typescript
// src/providers/registry.ts
import type { ProviderAdapter } from './types.js'
import type { ProviderConfig } from '../types.js'
import { ModelNotFoundError } from '../errors.js'

// Stub adapters — will be replaced with real implementations in Tasks 8-11
const stubAdapter = (id: string): ProviderAdapter => ({
  id,
  transformChatRequest: () => { throw new Error(`${id} not implemented`) },
  transformChatResponse: () => { throw new Error(`${id} not implemented`) },
  parseStreamChunk: () => null,
  isStreamDone: () => false,
  getHeaders: () => ({}),
  getEndpoint: () => '',
  mapError: () => new Error('not implemented'),
})

const adapters: Record<string, ProviderAdapter> = {
  'openai-compatible': stubAdapter('openai-compatible'),
  anthropic: stubAdapter('anthropic'),
  gemini: stubAdapter('gemini'),
  bedrock: stubAdapter('bedrock'),
}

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
  if (!adapterKey) {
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
```

**Step 6: Run test to verify it passes**

Run: `npx vitest run tests/registry.test.ts`
Expected: PASS

**Step 7: Commit**

```bash
git add src/providers/types.ts src/providers/registry.ts src/utils/env.ts tests/registry.test.ts
git commit -m "feat: add provider adapter interface and routing registry"
```

---

### Task 8: OpenAI-Compatible Adapter

**Files:**
- Create: `src/providers/openai-compatible.ts`
- Create: `tests/providers/openai-compatible.test.ts`

**Step 1: Write the test**

```typescript
// tests/providers/openai-compatible.test.ts
import { describe, it, expect } from 'vitest'
import { openaiCompatibleAdapter } from '../src/providers/openai-compatible.js'
import type { ChatParams, ImageParams, SpeechParams } from '../src/types.js'

const adapter = openaiCompatibleAdapter

describe('openai-compatible: transformChatRequest', () => {
  const baseConfig = { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1' }

  it('transforms basic chat request', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 0.7,
      maxTokens: 100,
    }
    const req = adapter.transformChatRequest(params, baseConfig, 'gpt-4o')
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(req.method).toBe('POST')
    expect(req.body.model).toBe('gpt-4o')
    expect(req.body.messages).toEqual([{ role: 'user', content: 'hello' }])
    expect(req.body.temperature).toBe(0.7)
    expect(req.body.max_completion_tokens).toBe(100)
  })

  it('includes stream flag when set', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'hello' }],
      stream: true,
    }
    const req = adapter.transformChatRequest(params, baseConfig, 'gpt-4o')
    expect(req.body.stream).toBe(true)
    expect(req.body.stream_options).toEqual({ include_usage: true })
  })

  it('transforms multimodal messages', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'describe this' },
          { type: 'image', source: { type: 'url', url: 'https://example.com/img.png' } }
        ]
      }],
    }
    const req = adapter.transformChatRequest(params, baseConfig, 'gpt-4o')
    const content = (req.body.messages as any[])[0].content
    expect(content[0]).toEqual({ type: 'text', text: 'describe this' })
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'https://example.com/img.png' } })
  })

  it('transforms base64 image messages', () => {
    const params: ChatParams = {
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'abc123' } }
        ]
      }],
    }
    const req = adapter.transformChatRequest(params, baseConfig, 'gpt-4o')
    const content = (req.body.messages as any[])[0].content
    expect(content[0]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,abc123' }
    })
  })

  it('transforms schema into response_format', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'hello' }],
      schema: {
        type: 'object',
        properties: { answer: { type: 'string' } },
        required: ['answer'],
        additionalProperties: false,
      },
    }
    const req = adapter.transformChatRequest(params, baseConfig, 'gpt-4o')
    expect(req.body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        strict: true,
        schema: params.schema,
      },
    })
  })
})

describe('openai-compatible: transformChatResponse', () => {
  it('transforms standard response', () => {
    const raw = {
      id: 'chatcmpl-abc123',
      choices: [{
        index: 0,
        message: { role: 'assistant', content: 'Hello!' },
        finish_reason: 'stop',
      }],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
      },
    }
    const result = adapter.transformChatResponse(raw, 'gpt-4o')
    expect(result.id).toBe('chatcmpl-abc123')
    expect(result.content).toBe('Hello!')
    expect(result.finishReason).toBe('stop')
    expect(result.usage.promptTokens).toBe(10)
    expect(result.usage.completionTokens).toBe(5)
  })

  it('maps content_filter finish reason', () => {
    const raw = {
      id: 'chatcmpl-abc',
      choices: [{ message: { content: '' }, finish_reason: 'content_filter' }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    }
    expect(adapter.transformChatResponse(raw, 'gpt-4o').finishReason).toBe('content_filter')
  })
})

describe('openai-compatible: streaming', () => {
  it('parses content chunk', () => {
    const raw = JSON.stringify({
      choices: [{ delta: { content: 'Hello' }, finish_reason: null }],
    })
    const chunk = adapter.parseStreamChunk(raw)
    expect(chunk).toEqual({ type: 'content', content: 'Hello' })
  })

  it('parses final chunk with finish_reason', () => {
    const raw = JSON.stringify({
      choices: [{ delta: {}, finish_reason: 'stop' }],
    })
    const chunk = adapter.parseStreamChunk(raw)
    expect(chunk).toEqual({ type: 'done', finishReason: 'stop' })
  })

  it('parses usage chunk', () => {
    const raw = JSON.stringify({
      choices: [],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })
    const chunk = adapter.parseStreamChunk(raw)
    expect(chunk?.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 })
  })

  it('detects [DONE]', () => {
    expect(adapter.isStreamDone('[DONE]')).toBe(true)
    expect(adapter.isStreamDone('{"choices":[]}')).toBe(false)
  })
})

describe('openai-compatible: getHeaders', () => {
  it('returns Bearer auth header', () => {
    const headers = adapter.getHeaders({ apiKey: 'sk-test' })
    expect(headers['Authorization']).toBe('Bearer sk-test')
    expect(headers['Content-Type']).toBe('application/json')
  })
})
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/providers/openai-compatible.test.ts`
Expected: FAIL

**Step 3: Implement the adapter**

This is a meaningful implementation — see `src/providers/openai-compatible.ts` in the design doc for the adapter interface. The adapter must:

- Transform `ChatParams` → OpenAI request body (map `maxTokens` → `max_completion_tokens`, convert `ContentPart[]` → OpenAI image format, add `stream_options` when streaming)
- Transform OpenAI response → `JisrResponse` fields (map `finish_reason` values, extract usage)
- Parse streaming chunks (extract `delta.content`, detect `finish_reason`, extract usage from final chunk)
- Map errors (status codes + message patterns → error hierarchy)
- Transform schema → `response_format`
- Transform image generation request/response
- Transform TTS request/response

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/providers/openai-compatible.test.ts`
Expected: PASS

**Step 5: Register the adapter**

Update `src/providers/registry.ts` to import and register the real adapter instead of the stub.

**Step 6: Commit**

```bash
git add src/providers/openai-compatible.ts tests/providers/openai-compatible.test.ts src/providers/registry.ts
git commit -m "feat: add OpenAI-compatible provider adapter"
```

---

### Task 9: Anthropic Adapter

**Files:**
- Create: `src/providers/anthropic.ts`
- Create: `tests/providers/anthropic.test.ts`

**Step 1: Write the test**

Tests should cover:
- `transformChatRequest`: system message extracted to `system` field, `maxTokens` → `max_tokens` (required), messages converted (no `system` role in messages array), multimodal content → Anthropic's `{ type: "image", source: { type: "base64", ... } }` format, streaming adds `stream: true`
- `transformChatResponse`: extract text from `content[0].text`, map `stop_reason` (`end_turn` → `stop`, `max_tokens` → `length`), extract `input_tokens`/`output_tokens` from usage
- `parseStreamChunk`: handle `content_block_delta` with `text_delta`, handle `message_delta` with `stop_reason`, handle `message_start` for usage
- `isStreamDone`: detect `{"type":"message_stop"}`
- `getHeaders`: `x-api-key` + `anthropic-version` + `content-type`
- `transformSchema`: convert to system prompt suffix (Anthropic has no native JSON mode)
- `mapError`: 401 → `AuthenticationError`, 429 → `RateLimitError`, message pattern for context length

**Step 2-6:** Same TDD pattern as Task 8.

Key implementation details:
- Anthropic requires `max_tokens` — if not provided, default to a sensible value (4096)
- System messages go into `system` top-level field, NOT in `messages` array
- Anthropic role is `"assistant"` (same as jisr), but content is `content[]` blocks not a string
- Streaming uses named events (`event: content_block_delta`) — the SSE parser already strips `event:` lines and yields `data:` content, so `parseStreamChunk` receives the JSON string
- For structured output without native JSON mode: inject into system prompt `"You must respond with valid JSON matching this schema: {schema}. Output ONLY the JSON object, no other text."` and set `stop_sequences` if appropriate

**Commit:**
```bash
git add src/providers/anthropic.ts tests/providers/anthropic.test.ts src/providers/registry.ts
git commit -m "feat: add Anthropic provider adapter"
```

---

### Task 10: Gemini Adapter

**Files:**
- Create: `src/providers/gemini.ts`
- Create: `tests/providers/gemini.test.ts`

**Step 1: Write the test**

Tests should cover:
- `transformChatRequest`: messages → `contents[]` with `parts[]`, role `assistant` → `model`, system message → `systemInstruction` field, `maxTokens` → `generationConfig.maxOutputTokens`, image content → `inlineData` format, streaming endpoint uses `:streamGenerateContent?alt=sse`
- `transformChatResponse`: extract text from `candidates[0].content.parts[0].text`, map `finishReason` (`STOP` → `stop`, `MAX_TOKENS` → `length`, `SAFETY` → `content_filter`), extract `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`)
- `parseStreamChunk`: Gemini chunks are complete `GenerateContentResponse` objects — extract `candidates[0].content.parts[0].text`
- `isStreamDone`: Gemini has no explicit `[DONE]` — detect `finishReason` in chunk
- `getHeaders`: `x-goog-api-key` header OR `?key=` in URL
- `getEndpoint`: non-streaming uses `:generateContent`, streaming uses `:streamGenerateContent?alt=sse`
- `transformSchema`: `generationConfig.responseMimeType: "application/json"` + `generationConfig.responseSchema`
- Image generation: `responseModalities: ["TEXT", "IMAGE"]` for native Gemini image gen
- TTS: `responseModalities: ["AUDIO"]` + `speechConfig`

**Step 2-6:** Same TDD pattern.

Key implementation details:
- Gemini uses `role: "model"` instead of `"assistant"`
- System messages go in `systemInstruction`, not `contents`
- API key can go in URL query param (`?key=`) or header (`x-goog-api-key`)
- Gemini's base URL includes the model: `models/{model}:generateContent`
- Streaming uses a different endpoint path (`:streamGenerateContent?alt=sse`)
- Gemini streaming chunks are full response objects, not deltas — each chunk's text is new text only

**Commit:**
```bash
git add src/providers/gemini.ts tests/providers/gemini.test.ts src/providers/registry.ts
git commit -m "feat: add Gemini provider adapter"
```

---

### Task 11: Bedrock Adapter

**Files:**
- Create: `src/providers/bedrock.ts`
- Create: `tests/providers/bedrock.test.ts`

**Step 1: Write the test**

Tests should cover:
- `transformChatRequest`: produces `ConverseCommand` input shape (not `TransformedRequest`) with `modelId`, `messages`, `system`, `inferenceConfig` — test with mock
- `transformChatResponse`: extract text from Converse response `output.message.content[0].text`, map `stopReason` (`end_turn` → `stop`, `max_tokens` → `length`), extract `usage` (`inputTokens`, `outputTokens`)
- `parseStreamChunk`: handle Bedrock stream events (`contentBlockDelta` with `delta.text`)
- Schema support: for Claude models on Bedrock, use the Anthropic system prompt approach
- Adapter should throw a clear error if `@aws-sdk/client-bedrock-runtime` is not installed

**Step 2-6:** Same TDD pattern.

Key implementation details:
- Bedrock uses AWS SDK, NOT raw fetch — the adapter interface has a special path for this
- Import `@aws-sdk/client-bedrock-runtime` dynamically to avoid hard dependency
- The chat capability module (Task 13) will detect Bedrock adapter and use SDK instead of fetch
- Bedrock Converse API uses `system` as array of `{ text: string }` blocks
- Bedrock streaming uses `ConverseStreamCommand` returning async iterable events

**Commit:**
```bash
git add src/providers/bedrock.ts tests/providers/bedrock.test.ts src/providers/registry.ts
git commit -m "feat: add Bedrock provider adapter"
```

---

## Phase 3: Capabilities & Client (Tasks 12-17)

### Task 12: Schema Translation

**Files:**
- Create: `src/schema.ts`
- Create: `tests/schema.test.ts`

Tests: Verify `translateSchema()` produces correct provider-specific params for openai (response_format), gemini (responseMimeType + responseSchema), anthropic (system prompt suffix). Test with plain JSON Schema input. If zod is available, test Zod→JSON Schema conversion.

**Commit:**
```bash
git add src/schema.ts tests/schema.test.ts
git commit -m "feat: add schema translation for structured output"
```

---

### Task 13: Stream Normalizer & JisrStream

**Files:**
- Create: `src/stream.ts`
- Create: `tests/stream.test.ts`

Tests: Verify `createJisrStream()` yields normalized `JisrStreamChunk` objects, measures TTFT, accumulates content, emits final `done` chunk with usage/cost/timing. Test `JisrStreamImpl.finalResponse()` returns aggregated response. Test with mock provider adapters.

**Commit:**
```bash
git add src/stream.ts tests/stream.test.ts
git commit -m "feat: add stream normalizer and JisrStream"
```

---

### Task 14: Session Usage Tracker

**Files:**
- Create: `src/tracking.ts`
- Create: `tests/tracking.test.ts`

Tests: Verify `UsageTracker.record()` accumulates usage, `getUsage()` returns correct `UsageSummary` with byProvider/byModel breakdowns, averages for TTFT and tokensPerSecond. Test `resetUsage()` clears state.

**Commit:**
```bash
git add src/tracking.ts tests/tracking.test.ts
git commit -m "feat: add session usage tracker"
```

---

### Task 15: Chat Capability & Client Factory

**Files:**
- Create: `src/capabilities/chat.ts`
- Create: `src/client.ts`
- Modify: `src/index.ts`
- Create: `tests/client.test.ts`

This is the main integration task. The client factory wires everything together:

Tests: Verify `createJisr()` returns a `Jisr` instance. Test `jisr.chat()` with mocked fetch — verify it resolves provider, transforms request, calls fetch, transforms response, tracks cost/timing. Test `jisr.stream()` with mocked fetch returning SSE stream. Test `getUsage()` / `resetUsage()`. Test error handling (bad key → AuthenticationError, etc.).

Update `src/index.ts` to export `createJisr` and all public types.

**Commit:**
```bash
git add src/capabilities/chat.ts src/client.ts src/index.ts tests/client.test.ts
git commit -m "feat: add chat capability and client factory"
```

---

### Task 16: Image Generation Capability

**Files:**
- Create: `src/capabilities/image.ts`
- Create: `tests/capabilities/image.test.ts`

Tests: Verify image generation for OpenAI (gpt-image-1) and Gemini models with mocked fetch. Verify cost calculation uses image pricing.

**Commit:**
```bash
git add src/capabilities/image.ts tests/capabilities/image.test.ts
git commit -m "feat: add image generation capability"
```

---

### Task 17: Speech/TTS Capability

**Files:**
- Create: `src/capabilities/speech.ts`
- Create: `tests/capabilities/speech.test.ts`

Tests: Verify TTS for OpenAI (tts-1) and Gemini models with mocked fetch. Verify response includes audio ArrayBuffer and correct contentType.

**Commit:**
```bash
git add src/capabilities/speech.ts tests/capabilities/speech.test.ts
git commit -m "feat: add text-to-speech capability"
```

---

## Phase 4: Polish & Ship (Tasks 18-21)

### Task 18: Browser Entry Point

**Files:**
- Create: `src/browser.ts`
- Create: `tsup.config.ts`
- Create: `tests/browser.test.ts`

The browser entry re-exports only `createJisr` + OpenAI-compatible adapter. Configure tsup with two entry points: `src/index.ts` (full) and `src/browser.ts` (minimal).

**Commit:**
```bash
git add src/browser.ts tsup.config.ts tests/browser.test.ts
git commit -m "feat: add tree-shaken browser entry point"
```

---

### Task 19: Benchmark CLI

**Files:**
- Create: `src/benchmark/cli.ts`

CLI that accepts `--models`, `--prompt`, `--file`, `--stream`, `--runs` flags. Runs jisr.stream() for each model, collects timing/cost, outputs formatted table.

**Commit:**
```bash
git add src/benchmark/cli.ts
git commit -m "feat: add benchmark CLI tool"
```

---

### Task 20: README

**Files:**
- Create: `README.md`

Include: what jisr is, install instructions, quick start (chat, streaming, structured output, image gen, TTS), provider setup (env vars), model routing format, cost tracking, benchmark CLI usage, browser usage, API reference summary.

**Commit:**
```bash
git add README.md
git commit -m "docs: add README with usage examples"
```

---

### Task 21: Final Integration Test & Build Verification

**Files:**
- Create: `tests/integration.test.ts`
- Modify: `package.json` (verify all scripts work)

Run full test suite, build with tsup, verify dist output has both entry points, verify types are exported correctly.

Run:
```bash
npm run build
npm run test
npm run typecheck
```

**Commit:**
```bash
git add tests/integration.test.ts
git commit -m "test: add integration tests and verify build"
```

---

## Task Dependency Graph

```
Phase 1 (Foundation):
  Task 1 (scaffold) → Task 2 (types) → Task 3 (errors) → Task 4 (pricing) → Task 5 (retry)

Phase 2 (Adapters):
  Task 6 (SSE parser) → Task 7 (registry)
  Task 7 → Task 8 (OpenAI) → Task 9 (Anthropic) → Task 10 (Gemini) → Task 11 (Bedrock)

Phase 3 (Capabilities):
  Task 12 (schema) — depends on Task 7
  Task 13 (stream) — depends on Tasks 6, 7
  Task 14 (tracking) — depends on Task 4
  Task 15 (client) — depends on Tasks 5, 8-11, 12, 13, 14
  Task 16 (image) — depends on Task 15
  Task 17 (speech) — depends on Task 15

Phase 4 (Polish):
  Tasks 18-21 — depend on Task 17
```

Total: 21 tasks across 4 phases.
