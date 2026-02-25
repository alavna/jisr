// src/utils/sse.ts

export async function* parseSSE(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  const reader = stream.getReader()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      // Normalize \r\n to \n (Gemini uses \r\n line endings)
      buffer = buffer.replaceAll('\r\n', '\n')
      const parts = buffer.split('\n\n')
      buffer = parts.pop()!

      for (const part of parts) {
        const result = extractData(part)
        if (result === undefined) continue
        if (result === '[DONE]') return
        yield result
      }
    }

    // Process any remaining data in buffer after stream closes
    if (buffer.trim()) {
      const result = extractData(buffer)
      if (result !== undefined && result !== '[DONE]') {
        yield result
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function extractData(part: string): string | undefined {
  const lines = part.split('\n')
  let data = ''

  for (const line of lines) {
    if (line.startsWith('data: ')) {
      data = line.slice(6)
    } else if (line.startsWith('data:')) {
      data = line.slice(5)
    }
  }

  return data || undefined
}
