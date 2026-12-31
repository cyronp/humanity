import {
  baseSpeechLanguageCode,
  SPEECH_MODELS,
  type SpeechDownload,
  SpeechDownloadFailed,
  type SpeechModelId,
  VOICE_CATALOG_MODELS,
  voiceCatalogDownloadUrl,
  voiceCatalogModelById,
  type VoiceModelsStatus,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Queue, Semaphore, Stream } from "effect"
import { HttpClient } from "effect/http"
import { createHash, randomUUID } from "node:crypto"
import { join } from "node:path"
import { ServerConfig } from "../ServerConfig.ts"
import {
  detectNativeSpeech,
  transcribeNativePcm,
  unloadNativeModelIfMatch,
} from "./NativeTranscriber.ts"
import { filesOfModel, SPEECH_SOURCES, type SpeechSource } from "./speechSources.ts"

const UNREACHABLE = "The speech model could not be downloaded. Check your connection and try again."
const DAMAGED = "The download was damaged. Try again."
const NOT_SAVED = "The speech model could not be saved on this computer."
const UNKNOWN_MODEL = "That voice model is not in the catalog."
const MODEL_NOT_INSTALLED = "That voice model is not downloaded yet."
const REPORT_EVERY = 0.005
const STALLED_AFTER = "60 seconds"

const failed = (reason: string) => () => new SpeechDownloadFailed({ reason })

export class SpeechService extends Context.Service<
  SpeechService,
  {
    readonly installed: Effect.Effect<ReadonlyArray<SpeechModelId>>
    readonly install: (model: SpeechModelId) => Stream.Stream<SpeechDownload, SpeechDownloadFailed>
    readonly file: (name: string) => Effect.Effect<string | undefined>
    readonly voiceModels: Effect.Effect<VoiceModelsStatus>
    readonly installVoiceModel: (
      modelId: string,
    ) => Stream.Stream<SpeechDownload, SpeechDownloadFailed>
    readonly removeVoiceModel: (modelId: string) => Effect.Effect<void, SpeechDownloadFailed>
    readonly transcribe: (options: {
      readonly modelId: string
      readonly language: string
      readonly pcm: Float32Array
    }) => Effect.Effect<string, SpeechDownloadFailed>
  }
>()("humanity/SpeechService") {
  static readonly layerWith = (sources: Readonly<Record<string, SpeechSource>>) =>
    Layer.effect(
      SpeechService,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const { speechDir } = yield* ServerConfig
        const ggufDir = join(speechDir, "gguf")
        const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
        const lock = yield* Semaphore.make(1)
        const transcribeLock = yield* Semaphore.make(1)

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

        const ggufFile = Effect.fn("SpeechService.ggufFile")(function* (modelId: string) {
          const entry = voiceCatalogModelById(modelId)
          if (entry === undefined) return undefined
          const path = join(ggufDir, entry.filename)
          const size = yield* fs.stat(path).pipe(
            Effect.map((info) => Number(info.size)),
            Effect.orElseSucceed(() => undefined),
          )
          return size === entry.size ? path : undefined
        })

        const missing = (model: SpeechModelId) =>
          Effect.filter(filesOfModel(model), (name) =>
            Effect.map(file(name), (path) => path === undefined),
          )

        const installed = Effect.filter(
          Object.keys(SPEECH_MODELS) as ReadonlyArray<SpeechModelId>,
          (model) => Effect.map(missing(model), (names) => names.length === 0),
        )

        const voiceModels: Effect.Effect<VoiceModelsStatus> = Effect.gen(function* () {
          const [installedIds, capabilities] = yield* Effect.all([
            Effect.filter(VOICE_CATALOG_MODELS, (entry) =>
              Effect.map(ggufFile(entry.id), (path) => path !== undefined),
            ).pipe(Effect.map((entries) => entries.map((entry) => entry.id))),
            Effect.promise(() => detectNativeSpeech()),
          ])
          return {
            installed: installedIds,
            nativeAvailable: capabilities.available,
            accelerated: capabilities.accelerated,
          }
        })

        const downloadTo = (
          targetDir: string,
          name: string,
          source: SpeechSource,
          received: (bytes: number) => Effect.Effect<void>,
        ) =>
          Effect.gen(function* () {
            const partial = join(targetDir, `${name}.${randomUUID()}.part`)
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
              .rename(partial, join(targetDir, name))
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
              for (const { name, source } of wanted) {
                yield* downloadTo(speechDir, name, source, received)
              }
            }).pipe(
              lock.withPermit,
              Effect.matchCauseEffect({
                onFailure: (cause) => Queue.failCause(queue, cause),
                onSuccess: () => Queue.end(queue),
              }),
            ),
          )

        const installVoiceModel = (
          modelId: string,
        ): Stream.Stream<SpeechDownload, SpeechDownloadFailed> =>
          Stream.callback((queue) =>
            Effect.gen(function* () {
              const entry = voiceCatalogModelById(modelId)
              if (entry === undefined) return yield* failed(UNKNOWN_MODEL)()
              yield* fs
                .makeDirectory(ggufDir, { recursive: true })
                .pipe(Effect.mapError(failed(NOT_SAVED)))
              const existing = yield* ggufFile(modelId)
              if (existing !== undefined) {
                yield* Queue.offer(queue, { receivedBytes: entry.size, totalBytes: entry.size })
                return
              }
              const totalBytes = entry.size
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
              yield* Queue.offer(queue, { receivedBytes: 0, totalBytes })
              yield* downloadTo(
                ggufDir,
                entry.filename,
                {
                  url: voiceCatalogDownloadUrl(entry),
                  bytes: entry.size,
                  sha256: entry.sha256,
                },
                received,
              )
            }).pipe(
              lock.withPermit,
              Effect.matchCauseEffect({
                onFailure: (cause) => Queue.failCause(queue, cause),
                onSuccess: () => Queue.end(queue),
              }),
            ),
          )

        const removeVoiceModel = (modelId: string): Effect.Effect<void, SpeechDownloadFailed> =>
          Effect.gen(function* () {
            const entry = voiceCatalogModelById(modelId)
            if (entry === undefined) return yield* failed(UNKNOWN_MODEL)()
            const path = join(ggufDir, entry.filename)
            unloadNativeModelIfMatch(path)
            yield* fs.remove(path, { force: true }).pipe(Effect.mapError(failed(NOT_SAVED)))
          }).pipe(lock.withPermit)

        const transcribe = (options: {
          readonly modelId: string
          readonly language: string
          readonly pcm: Float32Array
        }): Effect.Effect<string, SpeechDownloadFailed> =>
          Effect.gen(function* () {
            const path = yield* ggufFile(options.modelId)
            if (path === undefined) return yield* failed(MODEL_NOT_INSTALLED)()
            const entry = voiceCatalogModelById(options.modelId)
            const baseLang = baseSpeechLanguageCode(options.language)
            const language =
              entry !== undefined && entry.languages.includes(baseLang) ? baseLang : undefined
            return yield* Effect.tryPromise({
              try: () => transcribeNativePcm({ modelPath: path, pcm: options.pcm, language }),
              catch: (error) =>
                new SpeechDownloadFailed({
                  reason: error instanceof Error ? error.message : String(error),
                }),
            })
          }).pipe(transcribeLock.withPermit)

        return SpeechService.of({
          installed,
          install,
          file,
          voiceModels,
          installVoiceModel,
          removeVoiceModel,
          transcribe,
        })
      }),
    )

  static readonly layer = SpeechService.layerWith(SPEECH_SOURCES)
}
