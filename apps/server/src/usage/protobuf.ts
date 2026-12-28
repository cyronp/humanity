export type ProtobufValue = number | Uint8Array

const VARINT = 0
const FIXED_64 = 1
const BYTES = 2
const FIXED_32 = 5

export const protobufFields = (
  bytes: Uint8Array,
): ReadonlyArray<readonly [field: number, value: ProtobufValue]> => {
  const fields: Array<readonly [number, ProtobufValue]> = []
  let at = 0
  const varint = (): number => {
    let value = 0
    let scale = 1
    for (;;) {
      const byte = bytes[at++]
      if (byte === undefined) throw new Error("The protobuf message is cut short.")
      value += (byte & 0x7f) * scale
      if (byte < 0x80) return value
      scale *= 128
    }
  }
  while (at < bytes.length) {
    const key = varint()
    const field = Math.floor(key / 8)
    const wire = key % 8
    if (wire === VARINT) fields.push([field, varint()])
    else if (wire === FIXED_64) at += 8
    else if (wire === FIXED_32) at += 4
    else if (wire === BYTES) {
      const length = varint()
      if (at + length > bytes.length) throw new Error("The protobuf message is cut short.")
      fields.push([field, bytes.subarray(at, at + length)])
      at += length
    } else throw new Error(`Unknown protobuf wire type ${wire}.`)
  }
  return fields
}

const valueAt = (bytes: Uint8Array, path: ReadonlyArray<number>): ProtobufValue | undefined => {
  let current: ProtobufValue | undefined = bytes
  for (const field of path) {
    if (!(current instanceof Uint8Array)) return undefined
    current = protobufFields(current).find(([each]) => each === field)?.[1]
  }
  return current
}

export const numberAt = (bytes: Uint8Array, ...path: ReadonlyArray<number>): number | undefined => {
  const value = valueAt(bytes, path)
  return typeof value === "number" ? value : undefined
}

export const bytesAt = (
  bytes: Uint8Array,
  ...path: ReadonlyArray<number>
): Uint8Array | undefined => {
  const value = valueAt(bytes, path)
  return value instanceof Uint8Array ? value : undefined
}

export const textAt = (bytes: Uint8Array, ...path: ReadonlyArray<number>): string | undefined => {
  const value = bytesAt(bytes, ...path)
  return value === undefined ? undefined : Buffer.from(value).toString("utf8")
}
