import { describe, it, expect } from 'vitest'
import { translateSchema } from '../src/schema.js'
import type { JsonSchema } from '../src/types.js'

const testSchema: JsonSchema = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    confidence: { type: 'number' },
  },
  required: ['answer', 'confidence'],
  additionalProperties: false,
}

describe('translateSchema', () => {
  it('translates for openai-compatible', () => {
    const result = translateSchema(testSchema, 'openai-compatible')
    expect(result.requestParams).toEqual({
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'response',
          strict: true,
          schema: testSchema,
        },
      },
    })
    expect(result.systemSuffix).toBeUndefined()
  })

  it('translates for gemini', () => {
    const result = translateSchema(testSchema, 'gemini')
    expect(result.requestParams).toEqual({
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: testSchema,
      },
    })
    expect(result.systemSuffix).toBeUndefined()
  })

  it('translates for anthropic via system prompt', () => {
    const result = translateSchema(testSchema, 'anthropic')
    expect(result.requestParams).toEqual({})
    expect(result.systemSuffix).toContain('valid JSON')
    expect(result.systemSuffix).toContain('"answer"')
    expect(result.systemSuffix).toContain('"confidence"')
  })

  it('translates for bedrock via system prompt', () => {
    const result = translateSchema(testSchema, 'bedrock')
    expect(result.systemSuffix).toContain('valid JSON')
  })

  it('falls back to system prompt for unknown provider', () => {
    const result = translateSchema(testSchema, 'unknown-provider')
    expect(result.systemSuffix).toContain('valid JSON')
  })
})
