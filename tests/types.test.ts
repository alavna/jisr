// tests/types.test.ts
import { describe, it, expectTypeOf } from 'vitest'
import type {
  Message, ContentPart, ImageSource,
  ChatParams, ImageParams, SpeechParams,
  JisrResponse, TokenUsage, Cost, Timing,
  JisrStreamChunk, JisrImageResponse, JisrSpeechResponse,
  JisrConfig, UsageSummary
} from '../src/types.js'

describe('types', () => {
  it('Message accepts string content', () => {
    const msg: Message = { role: 'user', content: 'hello' }
    expectTypeOf(msg.role).toEqualTypeOf<'system' | 'user' | 'assistant'>()
    expectTypeOf(msg.content).toEqualTypeOf<string | ContentPart[]>()
  })

  it('Message accepts multimodal content', () => {
    const msg: Message = {
      role: 'user',
      content: [
        { type: 'text', text: 'describe this' },
        { type: 'image', source: { type: 'url', url: 'https://example.com/img.png' } }
      ]
    }
    expectTypeOf(msg.content).toEqualTypeOf<string | ContentPart[]>()
  })

  it('ChatParams has required and optional fields', () => {
    const params: ChatParams = {
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.7,
      maxTokens: 1000,
    }
    expectTypeOf(params.messages).toEqualTypeOf<Message[]>()
    expectTypeOf(params.temperature).toEqualTypeOf<number | undefined>()
  })

  it('JisrResponse has all required fields', () => {
    expectTypeOf<JisrResponse>().toHaveProperty('id')
    expectTypeOf<JisrResponse>().toHaveProperty('model')
    expectTypeOf<JisrResponse>().toHaveProperty('content')
    expectTypeOf<JisrResponse>().toHaveProperty('finishReason')
    expectTypeOf<JisrResponse>().toHaveProperty('usage')
    expectTypeOf<JisrResponse>().toHaveProperty('cost')
    expectTypeOf<JisrResponse>().toHaveProperty('timing')
    expectTypeOf<JisrResponse>().toHaveProperty('provider')
  })

  it('JisrStreamChunk discriminates by type', () => {
    const content: JisrStreamChunk = { type: 'content', content: 'hi' }
    const done: JisrStreamChunk = { type: 'done', usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } }
    expectTypeOf(content.type).toEqualTypeOf<'content' | 'done' | 'error'>()
  })

  it('Cost fields are numbers in USD', () => {
    expectTypeOf<Cost>().toHaveProperty('inputCost')
    expectTypeOf<Cost>().toHaveProperty('outputCost')
    expectTypeOf<Cost>().toHaveProperty('totalCost')
  })

  it('ImageSource accepts url or base64', () => {
    const urlSrc: ImageSource = { type: 'url', url: 'https://example.com/img.png' }
    const b64Src: ImageSource = { type: 'base64', mediaType: 'image/png', data: 'abc123' }
    expectTypeOf(urlSrc).toMatchTypeOf<ImageSource>()
    expectTypeOf(b64Src).toMatchTypeOf<ImageSource>()
  })
})
