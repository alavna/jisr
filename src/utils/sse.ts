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
      const parts = buffer.split('\n\n')
      buffer = parts.pop()!

      for (const part of parts) {
        const lines = part.split('\n')
        let data = ''

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            data = line.slice(6)
          } else if (line.startsWith('data:')) {
            data = line.slice(5)
          }
          // Skip event:, id:, comment (:), and empty lines
        }

        if (!data) continue
        if (data === '[DONE]') return
        yield data
      }
    }
  } finally {
    reader.releaseLock()
  }
}
