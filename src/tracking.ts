import type { UsageRecord, UsageSummary } from './types.js'

export class UsageTracker {
  private records: UsageRecord[] = []

  record(entry: UsageRecord): void {
    this.records.push(entry)
  }

  getUsage(): UsageSummary {
    const summary: UsageSummary = {
      totalCost: 0,
      totalTokens: 0,
      requestCount: this.records.length,
      byProvider: {},
      byModel: {},
      averageTtft: 0,
      averageTokensPerSecond: 0,
    }

    let totalTtft = 0
    let totalTps = 0
    let timingCount = 0

    for (const r of this.records) {
      summary.totalCost += r.cost.totalCost
      summary.totalTokens += r.usage.totalTokens

      // By provider
      if (!summary.byProvider[r.provider]) {
        summary.byProvider[r.provider] = { cost: 0, tokens: 0, requests: 0 }
      }
      summary.byProvider[r.provider].cost += r.cost.totalCost
      summary.byProvider[r.provider].tokens += r.usage.totalTokens
      summary.byProvider[r.provider].requests += 1

      // By model
      if (!summary.byModel[r.model]) {
        summary.byModel[r.model] = { cost: 0, tokens: 0, requests: 0 }
      }
      summary.byModel[r.model].cost += r.cost.totalCost
      summary.byModel[r.model].tokens += r.usage.totalTokens
      summary.byModel[r.model].requests += 1

      // Timing
      if (r.timing.ttft > 0 || r.timing.tokensPerSecond > 0) {
        totalTtft += r.timing.ttft
        totalTps += r.timing.tokensPerSecond
        timingCount++
      }
    }

    if (timingCount > 0) {
      summary.averageTtft = totalTtft / timingCount
      summary.averageTokensPerSecond = totalTps / timingCount
    }

    return summary
  }

  resetUsage(): void {
    this.records = []
  }
}
