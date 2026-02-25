// src/client.ts
import { registerAdapter } from './providers/registry.js'
import { openaiCompatibleAdapter } from './providers/openai-compatible.js'
import { anthropicAdapter } from './providers/anthropic.js'
import { geminiAdapter } from './providers/gemini.js'
import { bedrockAdapter } from './providers/bedrock.js'
import { executeChat, executeStream } from './capabilities/chat.js'
import { executeImageGeneration } from './capabilities/image.js'
import { executeSpeech } from './capabilities/speech.js'
import { UsageTracker } from './tracking.js'
import type {
  JisrConfig, Message, ChatParams, JisrResponse, JisrStream,
  ImageParams, JisrImageResponse, SpeechParams, JisrSpeechResponse,
  UsageSummary
} from './types.js'

// Register all adapters
registerAdapter('openai-compatible', openaiCompatibleAdapter)
registerAdapter('anthropic', anthropicAdapter)
registerAdapter('gemini', geminiAdapter)
registerAdapter('bedrock', bedrockAdapter)

export interface Jisr {
  chat(model: string, messages: Message[], options?: Omit<ChatParams, 'messages'>): Promise<JisrResponse>
  stream(model: string, messages: Message[], options?: Omit<ChatParams, 'messages'>): Promise<JisrStream>
  generateImage(model: string, params: ImageParams): Promise<JisrImageResponse>
  speak(model: string, params: SpeechParams): Promise<JisrSpeechResponse>
  getUsage(): UsageSummary
  resetUsage(): void
}

export function createJisr(config: JisrConfig = {}): Jisr {
  const tracker = new UsageTracker()

  return {
    async chat(model, messages, options) {
      const response = await executeChat(model, messages, options, config, config.retry)
      tracker.record({
        provider: response.provider,
        model: response.model,
        cost: response.cost,
        usage: response.usage,
        timing: response.timing,
      })
      return response
    },

    async stream(model, messages, options) {
      const jisrStream = await executeStream(model, messages, options, config, config.retry)

      // Wrap to track usage after stream completes
      const originalFinalResponse = jisrStream.finalResponse.bind(jisrStream)
      jisrStream.finalResponse = async () => {
        const response = await originalFinalResponse()
        tracker.record({
          provider: response.provider,
          model: response.model,
          cost: response.cost,
          usage: response.usage,
          timing: response.timing,
        })
        return response
      }

      return jisrStream
    },

    async generateImage(model, params) {
      const response = await executeImageGeneration(model, params, config, config.retry)
      tracker.record({
        provider: response.provider,
        model: response.model,
        cost: response.cost,
        usage: response.usage ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        timing: response.timing,
      })
      return response
    },

    async speak(model, params) {
      const response = await executeSpeech(model, params, config, config.retry)
      tracker.record({
        provider: response.provider,
        model: response.model,
        cost: response.cost,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        timing: response.timing,
      })
      return response
    },

    getUsage() {
      return tracker.getUsage()
    },

    resetUsage() {
      tracker.resetUsage()
    },
  }
}
