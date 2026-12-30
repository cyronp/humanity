import { assert, describe, it } from "@effect/vitest"
import { SPEECH_LANGUAGES, SPEECH_MODELS, speechModelFile } from "@humanity/contracts"
import { Effect, Layer, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { SpeechService } from "../src/speech/SpeechService.ts"
import { filesOfModel, SPEECH_SOURCES, type SpeechSource } from "../src/speech/speechSources.ts"
import { baseLayer, tempDir } from "./helpers.ts"

const bodyOf = (name: string) => `the bytes of ${name}`

const small: Readonly<Record<string, SpeechSource>> = Object.fromEntries(
  Object.keys(SPEECH_SOURCES).map((name) => [
    name,
    {
      url: `https://models.test/${name}`,
      bytes: bodyOf(name).length,
      sha256: createHash("sha256").update(bodyOf(name)).digest("hex"),
    },
  ]),
)

const fakeHost = (
  answer: (name: string) => { readonly status?: number; readonly body: string },
) => {
  const requests: Array<string> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const name = request.url.replace("https://models.test/", "")
      requests.push(name)
      const { status = 200, body } = answer(name)
      return HttpClientResponse.fromWeb(request, new Response(body, { status }))
    }),
  )
  return { client, requests }
}

const services = (home: string, client: HttpClient.HttpClient) =>
  SpeechService.layerWith(small).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provideMerge(baseLayer(home)),
  )

describe("speech sources", () => {
  it("pins every model a language needs", () => {
    for (const { model } of SPEECH_LANGUAGES) assert.property(SPEECH_MODELS, model)
    for (const source of Object.values(SPEECH_SOURCES)) {
      assert.match(source.sha256, /^[0-9a-f]{64}$/)
      assert.match(source.url, /\/[0-9a-f]{40}\//)
    }
    const codes = SPEECH_LANGUAGES.map(({ code }) => code)
    assert.strictEqual(new Set(codes).size, codes.length)
  })
})

describe("SpeechService", () => {
  it.live("downloads what a model needs once and reports how far it is", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const { client, requests } = fakeHost((name) => ({ body: bodyOf(name) }))
      yield* Effect.gen(function* () {
        const speech = yield* SpeechService
        assert.deepStrictEqual(yield* speech.installed, [])

        const progress = yield* Stream.runCollect(speech.install("en-ru-uk"))
        const last = progress.at(-1)
        assert.strictEqual(progress[0]?.receivedBytes, 0)
        assert.strictEqual(last?.receivedBytes, last?.totalBytes)
        assert.deepStrictEqual(yield* speech.installed, ["en-ru-uk"])
        assert.deepStrictEqual([...requests].sort(), [...filesOfModel("en-ru-uk")].sort())

        const name = speechModelFile("en-ru-uk")
        const path = yield* speech.file(name)
        assert.strictEqual(path, join(home, "speech", name))
        assert.strictEqual(readFileSync(path ?? "", "utf8"), bodyOf(name))

        yield* Stream.runDrain(speech.install("fr-de"))
        assert.strictEqual(requests.length, filesOfModel("en-ru-uk").length + 1)
      }).pipe(Effect.provide(services(home, client)))
    }),
  )

  it.live("keeps nothing of a download that is damaged or refused", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const model = speechModelFile("ko")
      let status = 200
      const { client } = fakeHost((name) =>
        name === model ? { status, body: bodyOf(name).toUpperCase() } : { body: bodyOf(name) },
      )
      yield* Effect.gen(function* () {
        const speech = yield* SpeechService
        const damaged = yield* Effect.flip(Stream.runDrain(speech.install("ko")))
        assert.include(damaged.message, "damaged")
        status = 503
        const refused = yield* Effect.flip(Stream.runDrain(speech.install("ko")))
        assert.include(refused.message, "could not be downloaded")
        assert.deepStrictEqual(yield* speech.installed, [])
        assert.isFalse(existsSync(join(home, "speech", model)))
        assert.isFalse(readdirSync(join(home, "speech")).some((name) => name.endsWith(".part")))
      }).pipe(Effect.provide(services(home, client)))
    }),
  )

  it.live("gives out only the files it knows", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const { client } = fakeHost((name) => ({ body: bodyOf(name) }))
      yield* Effect.gen(function* () {
        const speech = yield* SpeechService
        yield* Stream.runDrain(speech.install("ko"))
        for (const name of ["../humanity.db", "..%2Fauth-token", "constructor", "ja.tzf.gz"]) {
          assert.isUndefined(yield* speech.file(name), name)
        }
      }).pipe(Effect.provide(services(home, client)))
    }),
  )
})
