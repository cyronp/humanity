import {
  SPEECH_MODELS,
  type SpeechDownload,
  SpeechDownloadFailed,
  type SpeechModelId,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Queue, Semaphore, Stream } from "effect"
import { HttpClient } from "effect/http"
import { createHash, randomUUID } from "node:crypto"
import { join } from "node:path"
import { ServerConfig } from "../ServerConfig.ts"
import { filesOfModel, SPEECH_SOURCES, type SpeechSource } from "./speechSources.ts"

const UNREACHABLE = "The speech model could not be downloaded. Check your connection and try again."
const DAMAGED = "The download was damaged. Try again."
const NOT_SAVED = "The speech model could not be saved on this computer."
const REPORT_EVERY = 0.01
const STALLED_AFTER = "30 seconds"

const failed = (reason: string) => () => new SpeechDownloadFailed({ reason })

export class SpeechService extends Context.Service<
  SpeechService,
  {
    readonly installed: Effect.Effect<ReadonlyArray<SpeechModelId>>
    readonly install: (model: SpeechModelId) => Stream.Stream<SpeechDownload, SpeechDownloadFailed>
    readonly file: (name: string) => Effect.Effect<string | undefined>
  }
>()("humanity/SpeechService") {
  static readonly layerWith = (sources: Readonly<Record<string, SpeechSource>>) =>
    Layer.effect(
      SpeechService,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const { speechDir } = yield* ServerConfig
        const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
        const lock = yield* Semaphore.make(1)

        const file = Effect.fn("SpeechService.file")(function* (name: string) {
          const source = Object.hasOwn(sources, name) ? sources[name] : undefined
          if (source === undefined) return undefined
          const path = join(speechDir, name)
          const size = yield* fs.stat(path).pipe(
            Effect.map((info) => Number(info.size)),
            Effect.orElseSucceed(() => undefined),
          )
          return size === source.bytes ? path : undefined
        })

        const missing = (model: SpeechModelId) =>
          Effect.filter(filesOfModel(model), (name) =>
            Effect.map(file(name), (path) => path === undefined),
          )

        const installed = Effect.filter(
          Object.keys(SPEECH_MODELS) as ReadonlyArray<SpeechModelId>,
          (model) => Effect.map(missing(model), (names) => names.length === 0),
        )

        const download = (
          name: string,
          source: SpeechSource,
          received: (bytes: number) => Effect.Effect<void>,
        ) =>
          Effect.gen(function* () {
            const partial = join(speechDir, `${name}.${randomUUID()}.part`)
            yield* Effect.addFinalizer(() =>
              fs.remove(partial, { force: true }).pipe(Effect.ignore),
            )
            const hash = createHash("sha256")
            yield* Effect.scoped(
              Effect.gen(function* () {
                const out = yield* fs
                  .open(partial, { flag: "w" })
                  .pipe(Effect.mapError(failed(NOT_SAVED)))
                const response = yield* http
                  .get(source.url)
                  .pipe(Effect.timeout(STALLED_AFTER), Effect.mapError(failed(UNREACHABLE)))
                yield* response.stream.pipe(
                  Stream.timeoutOrElse({
                    duration: STALLED_AFTER,
                    orElse: () => Stream.fail(failed(UNREACHABLE)()),
                  }),
                  Stream.mapError(failed(UNREACHABLE)),
                  Stream.runForEach((chunk) =>
                    Effect.gen(function* () {
                      hash.update(chunk)
                      yield* out.writeAll(chunk).pipe(Effect.mapError(failed(NOT_SAVED)))
                      yield* received(chunk.byteLength)
                    }),
                  ),
                )
              }),
            )
            if (hash.digest("hex") !== source.sha256) return yield* failed(DAMAGED)()
            yield* fs
              .rename(partial, join(speechDir, name))
              .pipe(Effect.mapError(failed(NOT_SAVED)))
          }).pipe(Effect.scoped)

        const install = (
          model: SpeechModelId,
        ): Stream.Stream<SpeechDownload, SpeechDownloadFailed> =>
          Stream.callback((queue) =>
            Effect.gen(function* () {
              yield* fs
                .makeDirectory(speechDir, { recursive: true })
                .pipe(Effect.mapError(failed(NOT_SAVED)))
              const wanted = (yield* missing(model)).flatMap((name) => {
                const source = sources[name]
                return source === undefined ? [] : [{ name, source }]
              })
              const totalBytes = wanted.reduce((sum, { source }) => sum + source.bytes, 0)
              let receivedBytes = 0
              let reported = 0
              const received = (bytes: number) => {
                receivedBytes += bytes
                if (
                  receivedBytes < totalBytes &&
                  receivedBytes - reported < totalBytes * REPORT_EVERY
                ) {
                  return Effect.void
                }
                reported = receivedBytes
                return Effect.asVoid(Queue.offer(queue, { receivedBytes, totalBytes }))
              }
              yield* Queue.offer(queue, { receivedBytes, totalBytes })
              for (const { name, source } of wanted) yield* download(name, source, received)
            }).pipe(
              lock.withPermit,
              Effect.matchCauseEffect({
                onFailure: (cause) => Queue.failCause(queue, cause),
                onSuccess: () => Queue.end(queue),
              }),
            ),
          )

        return SpeechService.of({ installed, install, file })
      }),
    )

  static readonly layer = SpeechService.layerWith(SPEECH_SOURCES)
}
