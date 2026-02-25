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
