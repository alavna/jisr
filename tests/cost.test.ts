// tests/cost.test.ts
import { describe, it, expect } from 'vitest'
import { calculateCost, calculateImageCost, calculateSpeechCost, lookupPricing } from '../src/cost.js'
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

describe('calculateImageCost', () => {
  it('calculates image cost for known model', () => {
    const cost = calculateImageCost('openai/gpt-image-1', 'medium', '1024x1024', 1)
    expect(cost.totalCost).toBeCloseTo(0.042, 3)
  })

  it('scales with number of images', () => {
    const cost = calculateImageCost('openai/gpt-image-1', 'medium', '1024x1024', 3)
    expect(cost.totalCost).toBeCloseTo(0.126, 3)
  })

  it('returns zero for unknown model', () => {
    const cost = calculateImageCost('unknown/model')
    expect(cost.totalCost).toBe(0)
  })
})

describe('calculateSpeechCost', () => {
  it('calculates speech cost for known model', () => {
    // tts-1: $15 per 1M chars
    const cost = calculateSpeechCost('openai/tts-1', 1_000_000)
    expect(cost.totalCost).toBeCloseTo(15.0, 2)
  })

  it('returns zero for unknown model', () => {
    const cost = calculateSpeechCost('unknown/model', 1000)
    expect(cost.totalCost).toBe(0)
  })
})
