// src/schema.ts
import type { JsonSchema } from './types.js'

export interface SchemaTranslation {
  /** Provider-specific params to merge into the request body */
  requestParams: Record<string, unknown>
  /** Optional system message suffix for providers without native JSON mode */
  systemSuffix?: string
}

export function translateSchema(
  schema: JsonSchema,
  providerId: string,
): SchemaTranslation {
  switch (providerId) {
    case 'openai-compatible':
      return {
        requestParams: {
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'response',
              strict: true,
              schema,
            },
          },
        },
      }

    case 'gemini':
      return {
        requestParams: {
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: schema,
          },
        },
      }

    case 'anthropic':
    case 'bedrock':
      return {
        requestParams: {},
        systemSuffix: `You must respond with valid JSON matching this schema: ${JSON.stringify(schema)}. Output ONLY the JSON object, no other text.`,
      }

    default:
      // Unknown provider — fall back to system prompt injection
      return {
        requestParams: {},
        systemSuffix: `You must respond with valid JSON matching this schema: ${JSON.stringify(schema)}. Output ONLY the JSON object, no other text.`,
      }
  }
}
