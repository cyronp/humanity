import { createReadStream } from "node:fs"

const CHUNK_BYTES = 1024 * 1024
const NEWLINE = 10

const parsed = (line: Buffer): unknown => {
  try {
    return JSON.parse(line.toString("utf8"))
  } catch {
    return undefined
  }
}

export const readJsonLines = async (
  path: string,
  from: number,
  markers: ReadonlyArray<string>,
  onLine: (value: unknown) => void,
): Promise<number> => {
  const wanted = markers.map((marker) => Buffer.from(marker))
  const chunks: AsyncIterable<Buffer> = createReadStream(path, {
    start: from,
    highWaterMark: CHUNK_BYTES,
  })
  let readTo = from
  let pending: Array<Buffer> = []
  for await (const chunk of chunks) {
    let start = 0
    let end = chunk.indexOf(NEWLINE, start)
    while (end !== -1) {
      const tail = chunk.subarray(start, end)
      const line = pending.length === 0 ? tail : Buffer.concat([...pending, tail])
      pending = []
      readTo += line.length + 1
      if (wanted.some((marker) => line.includes(marker))) {
        const value = parsed(line)
        if (value !== undefined) onLine(value)
      }
      start = end + 1
      end = chunk.indexOf(NEWLINE, start)
    }
    if (start < chunk.length) pending.push(chunk.subarray(start))
  }
  return readTo
}
