#!/usr/bin/env node
// src/benchmark/cli.ts

import { createJisr } from '../client.js'
import type { JisrResponse } from '../types.js'

interface BenchResult {
  model: string
  ttft: number
  totalMs: number
  tokensPerSecond: number
  cost: number
  output: string
  error?: string
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const models = getArg(args, '--models')?.split(',').map(s => s.trim()) ?? []
  const prompt = getArg(args, '--prompt')
  const stream = args.includes('--stream')
  const runs = parseInt(getArg(args, '--runs') ?? '1', 10)

  if (models.length === 0) {
    console.error('Usage: jisr-bench --models "model1,model2" --prompt "your prompt" [--stream] [--runs N]')
    process.exit(1)
  }

  if (!prompt) {
    console.error('Error: --prompt is required')
    process.exit(1)
  }

  const jisr = createJisr()
  const results: BenchResult[] = []

  for (const model of models) {
    const runResults: BenchResult[] = []

    for (let i = 0; i < runs; i++) {
      try {
        let response: JisrResponse

        if (stream) {
          const s = await jisr.stream(model, [{ role: 'user', content: prompt }])
          response = await s.finalResponse()
        } else {
          response = await jisr.chat(model, [{ role: 'user', content: prompt }])
        }

        runResults.push({
          model,
          ttft: response.timing.ttft,
          totalMs: response.timing.totalMs,
          tokensPerSecond: response.timing.tokensPerSecond,
          cost: response.cost.totalCost,
          output: response.content.slice(0, 100),
        })
      } catch (error: unknown) {
        runResults.push({
          model,
          ttft: 0,
          totalMs: 0,
          tokensPerSecond: 0,
          cost: 0,
          output: '',
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    // Average the runs
    const successful = runResults.filter(r => !r.error)
    if (successful.length > 0) {
      results.push({
        model,
        ttft: avg(successful.map(r => r.ttft)),
        totalMs: avg(successful.map(r => r.totalMs)),
        tokensPerSecond: avg(successful.map(r => r.tokensPerSecond)),
        cost: avg(successful.map(r => r.cost)),
        output: successful[0].output,
      })
    } else {
      results.push(runResults[0])
    }
  }

  printTable(results)
}

function avg(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  return idx !== -1 ? args[idx + 1] : undefined
}

function printTable(results: BenchResult[]): void {
  const header = ['Model', 'TTFT', 'Total', 'Tok/sec', 'Cost', 'Status']
  const rows = results.map(r => {
    if (r.error) {
      return [r.model, '-', '-', '-', '-', `ERROR: ${r.error.slice(0, 40)}`]
    }
    return [
      r.model,
      `${Math.round(r.ttft)}ms`,
      `${(r.totalMs / 1000).toFixed(1)}s`,
      r.tokensPerSecond.toFixed(1),
      `$${r.cost.toFixed(4)}`,
      'OK',
    ]
  })

  // Calculate column widths
  const allRows = [header, ...rows]
  const widths = header.map((_, i) => Math.max(...allRows.map(r => r[i].length)))

  // Print
  const separator = widths.map(w => '\u2500'.repeat(w + 2)).join('\u253C')
  console.log('\u250C' + widths.map(w => '\u2500'.repeat(w + 2)).join('\u252C') + '\u2510')
  console.log('\u2502' + header.map((h, i) => ` ${h.padEnd(widths[i])} `).join('\u2502') + '\u2502')
  console.log('\u251C' + separator + '\u2524')
  for (const row of rows) {
    console.log('\u2502' + row.map((c, i) => ` ${c.padEnd(widths[i])} `).join('\u2502') + '\u2502')
  }
  console.log('\u2514' + widths.map(w => '\u2500'.repeat(w + 2)).join('\u2534') + '\u2518')
}

main().catch((err: unknown) => {
  console.error('Benchmark failed:', err)
  process.exit(1)
})
