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
