// demo/server.ts — Lightweight demo server for jisr playground
// Run with: npx tsx demo/server.ts
import { createServer, IncomingMessage, ServerResponse } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createJisr } from '../src/index.js'
import type { JisrConfig, Message } from '../src/index.js'

// --- Load .env ---
function loadEnv(): Record<string, string> {
  const envPath = resolve(import.meta.dirname, '..', '.env')
  if (!existsSync(envPath)) return {}
  const env: Record<string, string> = {}
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    if (value) env[key] = value
  }
  return env
}

const env = loadEnv()

const config: JisrConfig = {
  providers: {
    openai: { apiKey: env['OPENAI_API_KEY'] },
    anthropic: { apiKey: env['CLAUDE_API_KEY'] },
    gemini: { apiKey: env['GEMINI_API_KEY'] },
    openrouter: { apiKey: env['OPENROUTER_API_KEY'] },
  },
  retry: { maxRetries: 0 },
}

const jisr = createJisr(config)

// --- Models catalog ---
const MODELS = {
  chat: [
    // OpenAI — Frontier
    { id: 'openai/gpt-5.2', label: 'GPT-5.2', provider: 'openai' },
    { id: 'openai/gpt-5.2-pro', label: 'GPT-5.2 Pro', provider: 'openai' },
    { id: 'openai/gpt-5', label: 'GPT-5', provider: 'openai' },
    { id: 'openai/gpt-5-mini', label: 'GPT-5 Mini', provider: 'openai' },
    { id: 'openai/gpt-5-nano', label: 'GPT-5 Nano', provider: 'openai' },
    { id: 'openai/gpt-4.1', label: 'GPT-4.1', provider: 'openai' },
    { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini', provider: 'openai' },
    // OpenAI — Open-weight
    { id: 'openai/gpt-oss-120b', label: 'GPT OSS 120B', provider: 'openai' },
    { id: 'openai/gpt-oss-20b', label: 'GPT OSS 20B', provider: 'openai' },
    // Anthropic
    { id: 'anthropic/claude-opus-4-6', label: 'Claude Opus 4.6', provider: 'anthropic' },
    { id: 'anthropic/claude-sonnet-4-6', label: 'Claude Sonnet 4.6', provider: 'anthropic' },
    { id: 'anthropic/claude-haiku-4-5', label: 'Claude Haiku 4.5', provider: 'anthropic' },
    // Gemini 3
    { id: 'gemini/gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro', provider: 'gemini' },
    { id: 'gemini/gemini-3-pro-preview', label: 'Gemini 3 Pro', provider: 'gemini' },
    { id: 'gemini/gemini-3-flash-preview', label: 'Gemini 3 Flash', provider: 'gemini' },
    // Gemini 2.5
    { id: 'gemini/gemini-2.5-pro', label: 'Gemini 2.5 Pro', provider: 'gemini' },
    { id: 'gemini/gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'gemini' },
    { id: 'gemini/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', provider: 'gemini' },
    // OpenRouter — OpenAI
    { id: 'openrouter/openai/gpt-5-nano', label: 'GPT-5 Nano ($0.05)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-5-mini', label: 'GPT-5 Mini ($0.25)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-4o-mini', label: 'GPT-4o Mini ($0.15)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-4.1-nano', label: 'GPT-4.1 Nano ($0.10)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-oss-120b', label: 'GPT OSS 120B ($0.04)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-oss-20b', label: 'GPT OSS 20B ($0.03)', provider: 'openrouter' },
    { id: 'openrouter/openai/gpt-oss-120b:free', label: 'GPT OSS 120B (free)', provider: 'openrouter' },
    // OpenRouter — Google
    { id: 'openrouter/google/gemini-3-flash-preview', label: 'Gemini 3 Flash ($0.50)', provider: 'openrouter' },
    { id: 'openrouter/google/gemini-2.5-flash', label: 'Gemini 2.5 Flash ($0.30)', provider: 'openrouter' },
    { id: 'openrouter/google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite ($0.10)', provider: 'openrouter' },
    { id: 'openrouter/google/gemini-2.0-flash-001', label: 'Gemini 2.0 Flash ($0.10)', provider: 'openrouter' },
    // OpenRouter — Meta Llama
    { id: 'openrouter/meta-llama/llama-4-maverick', label: 'Llama 4 Maverick ($0.15)', provider: 'openrouter' },
    { id: 'openrouter/meta-llama/llama-4-scout', label: 'Llama 4 Scout ($0.08)', provider: 'openrouter' },
    { id: 'openrouter/meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B ($0.10)', provider: 'openrouter' },
    // OpenRouter — DeepSeek
    { id: 'openrouter/deepseek/deepseek-v3.2', label: 'DeepSeek V3.2 ($0.25)', provider: 'openrouter' },
    { id: 'openrouter/deepseek/deepseek-r1', label: 'DeepSeek R1 ($0.70)', provider: 'openrouter' },
    { id: 'openrouter/deepseek/deepseek-chat-v3.1', label: 'DeepSeek Chat V3.1 ($0.15)', provider: 'openrouter' },
    // OpenRouter — Qwen
    { id: 'openrouter/qwen/qwen3-235b-a22b', label: 'Qwen3 235B ($0.46)', provider: 'openrouter' },
    { id: 'openrouter/qwen/qwen3-30b-a3b', label: 'Qwen3 30B ($0.08)', provider: 'openrouter' },
    { id: 'openrouter/qwen/qwen3-coder', label: 'Qwen3 Coder ($0.22)', provider: 'openrouter' },
    // OpenRouter — Mistral
    { id: 'openrouter/mistralai/mistral-small-3.2-24b-instruct', label: 'Mistral Small 3.2 ($0.06)', provider: 'openrouter' },
    { id: 'openrouter/mistralai/codestral-2508', label: 'Codestral ($0.30)', provider: 'openrouter' },
  ],
  image: [
    // OpenAI
    { id: 'openai/gpt-image-1.5', label: 'GPT Image 1.5', provider: 'openai' },
    { id: 'openai/gpt-image-1', label: 'GPT Image 1', provider: 'openai' },
    { id: 'openai/gpt-image-1-mini', label: 'GPT Image 1 Mini', provider: 'openai' },
    // Gemini
    { id: 'gemini/gemini-3-pro-image-preview', label: 'Nano Banana Pro', provider: 'gemini' },
    { id: 'gemini/gemini-2.5-flash-image', label: 'Nano Banana', provider: 'gemini' },
  ],
  tts: [
    // OpenAI
    { id: 'openai/gpt-4o-mini-tts', label: 'GPT-4o Mini TTS', provider: 'openai' },
    // Gemini
    { id: 'gemini/gemini-2.5-pro-preview-tts', label: 'Gemini 2.5 Pro TTS', provider: 'gemini' },
    { id: 'gemini/gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash TTS', provider: 'gemini' },
  ],
}

// --- Helpers ---
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString()
}

function json(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  res.end(JSON.stringify(data))
}

function cors(res: ServerResponse): void {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end()
}

// --- Routes ---
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, `http://${req.headers.host}`)

  if (req.method === 'OPTIONS') return cors(res)

  // Serve index.html
  if (url.pathname === '/' || url.pathname === '/index.html') {
    const html = readFileSync(resolve(import.meta.dirname, 'index.html'), 'utf-8')
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end(html)
  }

  // Models catalog
  if (url.pathname === '/api/models' && req.method === 'GET') {
    return json(res, 200, MODELS)
  }

  // Chat (non-streaming)
  if (url.pathname === '/api/chat' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req))
      const messages: Message[] = body.messages
      const result = await jisr.chat(body.model, messages, {
        maxTokens: body.maxTokens ?? 2000,
        temperature: body.temperature,
      })
      return json(res, 200, result)
    } catch (e: any) {
      return json(res, e.statusCode ?? 500, { error: e.message })
    }
  }

  // Chat (streaming)
  if (url.pathname === '/api/stream' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req))
      const messages: Message[] = body.messages
      const stream = await jisr.stream(body.model, messages, {
        maxTokens: body.maxTokens ?? 2000,
        temperature: body.temperature,
      })

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      })

      for await (const chunk of stream) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`)
      }

      const final = await stream.finalResponse()
      res.write(`data: ${JSON.stringify({ type: 'final', ...final })}\n\n`)
      res.write('data: [DONE]\n\n')
      res.end()
    } catch (e: any) {
      if (!res.headersSent) {
        return json(res, e.statusCode ?? 500, { error: e.message })
      }
      res.write(`data: ${JSON.stringify({ type: 'error', error: e.message })}\n\n`)
      res.end()
    }
    return
  }

  // Image generation
  if (url.pathname === '/api/image' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req))
      const result = await jisr.generateImage(body.model, {
        prompt: body.prompt,
        size: body.size,
        n: body.n ?? 1,
      })
      return json(res, 200, result)
    } catch (e: any) {
      return json(res, e.statusCode ?? 500, { error: e.message })
    }
  }

  // TTS
  if (url.pathname === '/api/tts' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req))
      const result = await jisr.speak(body.model, {
        input: body.input,
        voice: body.voice,
      })

      const base64 = Buffer.from(result.audio).toString('base64')
      return json(res, 200, {
        audio: base64,
        contentType: result.contentType,
        model: result.model,
        cost: result.cost,
        timing: result.timing,
        provider: result.provider,
      })
    } catch (e: any) {
      return json(res, e.statusCode ?? 500, { error: e.message })
    }
  }

  // Usage
  if (url.pathname === '/api/usage' && req.method === 'GET') {
    return json(res, 200, jisr.getUsage())
  }

  json(res, 404, { error: 'Not found' })
})

const PORT = Number(process.env.PORT) || 3456
server.listen(PORT, () => {
  console.log(`Jisr demo running at http://localhost:${PORT}`)
})
