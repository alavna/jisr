// src/browser.ts — Tree-shaken entry for browser/BYOK usage
export { createJisr } from './client.js'
export type { Jisr } from './client.js'
export type {
  Message, ContentPart, ImageSource,
  ChatParams, JisrResponse, TokenUsage, Cost, Timing,
  JisrStreamChunk, JisrStream,
  JisrConfig, ProviderConfig,
  UsageSummary,
} from './types.js'
export {
  JisrError, AuthenticationError, RateLimitError,
  ProviderError,
} from './errors.js'
