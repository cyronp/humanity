import { HumanityRpcs } from "@humanity/contracts"
import { Schema } from "effect"
import { RpcSchema } from "effect/rpc"

export type MockReply =
  | { readonly _tag: "value"; readonly value: unknown; readonly afterMs?: number }
  | {
      readonly _tag: "stream"
      readonly values: ReadonlyArray<unknown>
      readonly ends?: boolean
      readonly listen?: (push: (value: unknown) => void) => void
    }
  | { readonly _tag: "pending" }
  | { readonly _tag: "failure"; readonly error: unknown }

export type MockHandler = (payload: never) => MockReply

export type MockHandlers = Readonly<Record<string, MockHandler>>

export const value = (value: unknown): MockReply => ({ _tag: "value", value })
export const stream = (...values: ReadonlyArray<unknown>): MockReply => ({ _tag: "stream", values })
export const endedStream = (...values: ReadonlyArray<unknown>): MockReply => ({
  _tag: "stream",
  values,
  ends: true,
})
export const pushedStream = (first: () => unknown) => {
  const listeners = new Set<(value: unknown) => void>()
  return {
    handler: (): MockReply => ({
      _tag: "stream",
      values: [first()],
      listen: (push) => void listeners.add(push),
    }),
    push: (value: unknown) => {
      for (const listener of listeners) listener(value)
    },
  }
}
export const pending: MockReply = { _tag: "pending" }
export const failure = (error: unknown): MockReply => ({ _tag: "failure", error })

const rpcs = HumanityRpcs.requests as ReadonlyMap<
  string,
  {
    readonly successSchema: Schema.Top
    readonly payloadSchema: Schema.Top
    readonly errorSchema: Schema.Top
  }
>

const encoderFor = (tag: string): ((value: unknown) => unknown) => {
  const rpc = rpcs.get(tag)
  if (rpc === undefined) throw new Error(`No RPC named ${tag}`)
  const success = RpcSchema.isStreamSchema(rpc.successSchema)
    ? rpc.successSchema.success
    : rpc.successSchema
  return Schema.encodeUnknownSync(success as Schema.Codec<unknown, unknown>)
}

const errorEncoderFor = (tag: string): ((value: unknown) => unknown) => {
  const rpc = rpcs.get(tag)
  if (rpc === undefined) throw new Error(`No RPC named ${tag}`)
  return Schema.encodeUnknownSync(rpc.errorSchema as Schema.Codec<unknown, unknown>)
}

const decoderFor = (tag: string): ((value: unknown) => unknown) => {
  const rpc = rpcs.get(tag)
  if (rpc === undefined) return (value) => value
  return Schema.decodeUnknownSync(rpc.payloadSchema as Schema.Codec<unknown, unknown>)
}

export const unmockedCalls = new Set<string>()
export const calls: Array<readonly [tag: string, payload: unknown]> = []

const sockets = new Set<{ close: () => void }>()
let refusing = false

export const dropSocket = (): void => {
  refusing = true
  for (const socket of sockets) socket.close()
}

const pushers = new Map<string, Set<(value: unknown) => void>>()
const shown = new Map<string, unknown>()
const answers = new Map<string, MockReply>()

export const pushTo = (tag: string, next: (last: never) => unknown): void => {
  const value = next(shown.get(tag) as never)
  shown.set(tag, value)
  for (const push of pushers.get(tag) ?? []) push(value)
}

export const answerWith = (tag: string, reply: MockReply): void => {
  answers.set(tag, reply)
}

export const installMockSocket = (handlers: MockHandlers): void => {
  class MockWebSocket extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readonly CONNECTING = 0
    readonly OPEN = 1
    readonly CLOSING = 2
    readonly CLOSED = 3
    readyState = 0
    binaryType: BinaryType = "blob"
    readonly protocol = ""
    readonly extensions = ""
    readonly bufferedAmount = 0
    readonly url: string
    onopen: ((event: Event) => void) | null = null
    onmessage: ((event: MessageEvent) => void) | null = null
    onclose: ((event: CloseEvent) => void) | null = null
    onerror: ((event: Event) => void) | null = null

    constructor(url: string | URL) {
      super()
      this.url = String(url)
      sockets.add(this)
      setTimeout(() => {
        if (refusing) return this.close()
        this.readyState = 1
        this.emit(new Event("open"))
      }, 0)
    }

    private emit(event: Event) {
      this.dispatchEvent(event)
      const handler = (this as unknown as Record<string, unknown>)[`on${event.type}`]
      if (typeof handler === "function") (handler as (event: Event) => void).call(this, event)
    }

    private reply(message: unknown, afterMs = 0) {
      setTimeout(() => {
        if (this.readyState !== 1) return
        this.emit(new MessageEvent("message", { data: JSON.stringify(message) }))
      }, afterMs)
    }

    send(data: string) {
      const messages = JSON.parse(data) as unknown
      for (const message of Array.isArray(messages) ? messages : [messages]) {
        this.answer(message as Record<string, unknown>)
      }
    }

    private answer(message: Record<string, unknown>) {
      if (message["_tag"] === "Ping") {
        this.reply({ _tag: "Pong" })
        return
      }
      if (message["_tag"] !== "Request") return
      const tag = String(message["tag"])
      const requestId = message["id"] as string | number
      calls.push([tag, message["payload"]])
      const handler = handlers[tag]
      if (handler === undefined) {
        if (!unmockedCalls.has(tag)) console.warn(`[mock] not mocked: ${tag}`)
        unmockedCalls.add(tag)
        return
      }
      let said: MockReply
      try {
        said = answers.get(tag) ?? handler(decoderFor(tag)(message["payload"]) as never)
      } catch (cause) {
        console.warn(`[mock] ${tag} threw`, cause)
        return
      }
      const encode = encoderFor(tag)
      switch (said._tag) {
        case "pending":
          return
        case "failure":
          this.reply({
            _tag: "Exit",
            requestId,
            exit: {
              _tag: "Failure",
              cause: [{ _tag: "Fail", error: errorEncoderFor(tag)(said.error) }],
            },
          })
          return
        case "value":
          this.reply(
            {
              _tag: "Exit",
              requestId,
              exit: { _tag: "Success", value: encode(said.value) ?? null },
            },
            said.afterMs,
          )
          return
        case "stream":
          if (said.values.length > 0) {
            this.reply({ _tag: "Chunk", requestId, values: said.values.map(encode) })
          }
          said.listen?.((value) =>
            this.reply({ _tag: "Chunk", requestId, values: [encode(value)] }),
          )
          shown.set(tag, said.values.at(-1))
          pushers.set(
            tag,
            (pushers.get(tag) ?? new Set()).add((value) =>
              this.reply({ _tag: "Chunk", requestId, values: [encode(value)] }),
            ),
          )
          if (said.ends === true) {
            this.reply({ _tag: "Exit", requestId, exit: { _tag: "Success", value: null } })
          }
          return
      }
    }

    close() {
      this.readyState = 3
      this.emit(new CloseEvent("close", { code: 1000 }))
    }
  }
  globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket
}
