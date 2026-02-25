import { describe, it, expect } from 'vitest'
import { UsageTracker } from '../src/tracking.js'
import type { UsageRecord } from '../src/types.js'

function makeRecord(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    provider: 'openai',
    model: 'openai/gpt-4o',
    cost: { inputCost: 0.01, outputCost: 0.02, totalCost: 0.03 },
    usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    timing: { startedAt: Date.now(), ttft: 200, totalMs: 1000, tokensPerSecond: 50 },
    ...overrides,
  }
}

describe('UsageTracker', () => {
  it('starts with empty usage', () => {
    const tracker = new UsageTracker()
    const usage = tracker.getUsage()
    expect(usage.totalCost).toBe(0)
    expect(usage.totalTokens).toBe(0)
    expect(usage.requestCount).toBe(0)
  })

  it('accumulates single record', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord())
    const usage = tracker.getUsage()
    expect(usage.totalCost).toBeCloseTo(0.03)
    expect(usage.totalTokens).toBe(150)
    expect(usage.requestCount).toBe(1)
  })

  it('accumulates multiple records', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord())
    tracker.record(makeRecord())
    const usage = tracker.getUsage()
    expect(usage.totalCost).toBeCloseTo(0.06)
    expect(usage.totalTokens).toBe(300)
    expect(usage.requestCount).toBe(2)
  })

  it('tracks by provider', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord({ provider: 'openai' }))
    tracker.record(makeRecord({ provider: 'anthropic' }))
    tracker.record(makeRecord({ provider: 'openai' }))
    const usage = tracker.getUsage()
    expect(usage.byProvider['openai'].requests).toBe(2)
    expect(usage.byProvider['anthropic'].requests).toBe(1)
  })

  it('tracks by model', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord({ model: 'openai/gpt-4o' }))
    tracker.record(makeRecord({ model: 'openai/gpt-4o-mini' }))
    tracker.record(makeRecord({ model: 'openai/gpt-4o' }))
    const usage = tracker.getUsage()
    expect(usage.byModel['openai/gpt-4o'].requests).toBe(2)
    expect(usage.byModel['openai/gpt-4o-mini'].requests).toBe(1)
  })

  it('calculates average TTFT', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord({ timing: { startedAt: 0, ttft: 100, totalMs: 500, tokensPerSecond: 50 } }))
    tracker.record(makeRecord({ timing: { startedAt: 0, ttft: 300, totalMs: 1500, tokensPerSecond: 30 } }))
    const usage = tracker.getUsage()
    expect(usage.averageTtft).toBe(200)
    expect(usage.averageTokensPerSecond).toBe(40)
  })

  it('resets usage', () => {
    const tracker = new UsageTracker()
    tracker.record(makeRecord())
    tracker.resetUsage()
    const usage = tracker.getUsage()
    expect(usage.requestCount).toBe(0)
    expect(usage.totalCost).toBe(0)
  })
})
