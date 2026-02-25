import type {
  ChatParams, TransformedRequest, JisrResponse,
  JisrStreamChunk, ProviderConfig, JsonSchema,
  ImageParams, JisrImageResponse,
  SpeechParams, JisrSpeechResponse, Capability
} from '../types.js'

export interface ProviderAdapter {
  id: string
  transformChatRequest(params: ChatParams, config: ProviderConfig, model: string): TransformedRequest
  transformChatResponse(raw: unknown, model: string): Pick<JisrResponse, 'id' | 'content' | 'finishReason' | 'usage' | 'raw'>
  parseStreamChunk(chunk: string): JisrStreamChunk | null
  isStreamDone(chunk: string): boolean
  getHeaders(config: ProviderConfig): Record<string, string>
  getEndpoint(config: ProviderConfig, capability: Capability, model: string, stream?: boolean): string
  mapError(statusCode: number, body: unknown, model: string): Error
  transformSchema?(jsonSchema: JsonSchema, model: string): Record<string, unknown>
  transformImageRequest?(params: ImageParams, config: ProviderConfig, model: string): TransformedRequest
  transformImageResponse?(raw: unknown): Pick<JisrImageResponse, 'images' | 'usage'>
  transformSpeechRequest?(params: SpeechParams, config: ProviderConfig, model: string): TransformedRequest
  transformSpeechResponse?(raw: Response): Promise<Pick<JisrSpeechResponse, 'audio' | 'contentType'>>
}
