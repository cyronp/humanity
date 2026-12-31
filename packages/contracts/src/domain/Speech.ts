import { Schema } from "effect"

export const SPEECH_MODELS = {
  "en-ru-uk": { bytes: 33_400_935 },
  "en-es-it-pt": { bytes: 32_201_841 },
  "fr-de": { bytes: 32_274_593 },
  zh: { bytes: 37_248_428 },
  yue: { bytes: 39_728_127 },
  ja: { bytes: 38_764_152 },
  ko: { bytes: 37_771_646 },
  vi: { bytes: 36_794_068 },
  ar: { bytes: 31_288_180 },
  "hi-mr-ur": { bytes: 31_845_582 },
  bn: { bytes: 35_834_382 },
  "gu-bn-pa-si-or-as": { bytes: 38_290_793 },
  "ta-te-kn-ml": { bytes: 38_749_394 },
  "nl-sv-no-da-is-af": { bytes: 38_278_216 },
  "pl-cs-sk": { bytes: 31_813_763 },
  "bg-sr-hr-bs-sl-mk": { bytes: 36_792_910 },
  "hu-fi-et": { bytes: 37_774_766 },
  "ro-sq": { bytes: 36_809_390 },
  "lt-lv": { bytes: 36_807_639 },
  el: { bytes: 35_845_004 },
  "tr-az": { bytes: 31_313_496 },
  fa: { bytes: 35_815_690 },
  he: { bytes: 37_799_563 },
  "id-ms": { bytes: 31_307_736 },
  "th-lo": { bytes: 36_804_870 },
  my: { bytes: 35_838_550 },
  "en-km": { bytes: 30_127_841 },
  "ka-hy": { bytes: 36_813_389 },
  "kk-ky": { bytes: 37_766_858 },
  uz: { bytes: 34_192_838 },
  tg: { bytes: 36_742_394 },
  tk: { bytes: 36_778_359 },
  "tt-ba": { bytes: 37_754_681 },
  ku: { bytes: 36_787_158 },
  mn: { bytes: 36_715_471 },
  be: { bytes: 36_771_925 },
  am: { bytes: 36_730_123 },
} as const
export type SpeechModelId = keyof typeof SPEECH_MODELS

export const SpeechModelId = Schema.Literals(
  Object.keys(SPEECH_MODELS) as ReadonlyArray<SpeechModelId>,
)

export interface SpeechLanguage {
  readonly code: string
  readonly name: string
  readonly model: SpeechModelId
}

export const SPEECH_LANGUAGES: ReadonlyArray<SpeechLanguage> = [
  { code: "af", name: "Afrikaans", model: "nl-sv-no-da-is-af" },
  { code: "sq", name: "Albanian", model: "ro-sq" },
  { code: "am", name: "Amharic", model: "am" },
  { code: "ar", name: "Arabic", model: "ar" },
  { code: "ar-DZ", name: "Arabic (Algeria)", model: "ar" },
  { code: "ar-EG", name: "Arabic (Egypt)", model: "ar" },
  { code: "ar-Gulf", name: "Arabic (Gulf)", model: "ar" },
  { code: "ar-IQ", name: "Arabic (Iraq)", model: "ar" },
  { code: "ar-Levantine", name: "Arabic (Levant)", model: "ar" },
  { code: "ar-LY", name: "Arabic (Libya)", model: "ar" },
  { code: "ar-MR", name: "Arabic (Mauritania)", model: "ar" },
  { code: "ar-MA", name: "Arabic (Morocco)", model: "ar" },
  { code: "ar-SD", name: "Arabic (Sudan)", model: "ar" },
  { code: "ar-TN", name: "Arabic (Tunisia)", model: "ar" },
  { code: "ar-YE", name: "Arabic (Yemen)", model: "ar" },
  { code: "hy", name: "Armenian", model: "ka-hy" },
  { code: "as", name: "Assamese", model: "gu-bn-pa-si-or-as" },
  { code: "az", name: "Azerbaijani", model: "tr-az" },
  { code: "ba", name: "Bashkir", model: "tt-ba" },
  { code: "be", name: "Belarusian", model: "be" },
  { code: "bn", name: "Bengali", model: "bn" },
  { code: "bs", name: "Bosnian", model: "bg-sr-hr-bs-sl-mk" },
  { code: "bg", name: "Bulgarian", model: "bg-sr-hr-bs-sl-mk" },
  { code: "my", name: "Burmese", model: "my" },
  { code: "yue", name: "Cantonese", model: "yue" },
  { code: "zh-Hans", name: "Chinese (Simplified)", model: "zh" },
  { code: "zh-Hant", name: "Chinese (Traditional)", model: "zh" },
  { code: "hr", name: "Croatian", model: "bg-sr-hr-bs-sl-mk" },
  { code: "cs", name: "Czech", model: "pl-cs-sk" },
  { code: "da", name: "Danish", model: "nl-sv-no-da-is-af" },
  { code: "nl", name: "Dutch", model: "nl-sv-no-da-is-af" },
  { code: "en", name: "English", model: "en-ru-uk" },
  { code: "et", name: "Estonian", model: "hu-fi-et" },
  { code: "fi", name: "Finnish", model: "hu-fi-et" },
  { code: "fr", name: "French", model: "fr-de" },
  { code: "ka", name: "Georgian", model: "ka-hy" },
  { code: "de", name: "German", model: "fr-de" },
  { code: "el", name: "Greek", model: "el" },
  { code: "gu", name: "Gujarati", model: "gu-bn-pa-si-or-as" },
  { code: "he", name: "Hebrew", model: "he" },
  { code: "hi", name: "Hindi", model: "hi-mr-ur" },
  { code: "hi-Deva", name: "Hindi (Devanagari only)", model: "hi-mr-ur" },
  { code: "hu", name: "Hungarian", model: "hu-fi-et" },
  { code: "is", name: "Icelandic", model: "nl-sv-no-da-is-af" },
  { code: "id", name: "Indonesian", model: "id-ms" },
  { code: "it", name: "Italian", model: "en-es-it-pt" },
  { code: "ja", name: "Japanese", model: "ja" },
  { code: "ja-Hira", name: "Japanese (Hiragana)", model: "ja" },
  { code: "ja-Kana", name: "Japanese (Katakana)", model: "ja" },
  { code: "kn", name: "Kannada", model: "ta-te-kn-ml" },
  { code: "kk", name: "Kazakh", model: "kk-ky" },
  { code: "km", name: "Khmer", model: "en-km" },
  { code: "ko", name: "Korean", model: "ko" },
  { code: "ku-Kurmanji", name: "Kurdish (Kurmanji)", model: "ku" },
  { code: "ku-Sorani", name: "Kurdish (Sorani)", model: "ku" },
  { code: "ky", name: "Kyrgyz", model: "kk-ky" },
  { code: "lo", name: "Lao", model: "th-lo" },
  { code: "lv", name: "Latvian", model: "lt-lv" },
  { code: "lt", name: "Lithuanian", model: "lt-lv" },
  { code: "mk", name: "Macedonian", model: "bg-sr-hr-bs-sl-mk" },
  { code: "ms", name: "Malay", model: "id-ms" },
  { code: "ml", name: "Malayalam", model: "ta-te-kn-ml" },
  { code: "mr", name: "Marathi", model: "hi-mr-ur" },
  { code: "mr-Deva", name: "Marathi (Devanagari only)", model: "hi-mr-ur" },
  { code: "mn", name: "Mongolian", model: "mn" },
  { code: "no-Bokmål", name: "Norwegian (Bokmål)", model: "nl-sv-no-da-is-af" },
  { code: "no-Nynorsk", name: "Norwegian (Nynorsk)", model: "nl-sv-no-da-is-af" },
  { code: "or", name: "Odia", model: "gu-bn-pa-si-or-as" },
  { code: "fa", name: "Persian", model: "fa" },
  { code: "pl", name: "Polish", model: "pl-cs-sk" },
  { code: "pt", name: "Portuguese", model: "en-es-it-pt" },
  { code: "pa", name: "Punjabi", model: "gu-bn-pa-si-or-as" },
  { code: "ro", name: "Romanian", model: "ro-sq" },
  { code: "ru", name: "Russian", model: "en-ru-uk" },
  { code: "sr", name: "Serbian (Cyrillic)", model: "bg-sr-hr-bs-sl-mk" },
  { code: "sr_latn", name: "Serbian (Latin)", model: "bg-sr-hr-bs-sl-mk" },
  { code: "si", name: "Sinhala", model: "gu-bn-pa-si-or-as" },
  { code: "sk", name: "Slovak", model: "pl-cs-sk" },
  { code: "sl", name: "Slovenian", model: "bg-sr-hr-bs-sl-mk" },
  { code: "es", name: "Spanish", model: "en-es-it-pt" },
  { code: "sv", name: "Swedish", model: "nl-sv-no-da-is-af" },
  { code: "tg", name: "Tajik", model: "tg" },
  { code: "ta", name: "Tamil", model: "ta-te-kn-ml" },
  { code: "tt", name: "Tatar", model: "tt-ba" },
  { code: "te", name: "Telugu", model: "ta-te-kn-ml" },
  { code: "th", name: "Thai", model: "th-lo" },
  { code: "tr", name: "Turkish", model: "tr-az" },
  { code: "tk", name: "Turkmen", model: "tk" },
  { code: "uk", name: "Ukrainian", model: "en-ru-uk" },
  { code: "ur", name: "Urdu", model: "hi-mr-ur" },
  { code: "uz-Cyrl", name: "Uzbek (Cyrillic)", model: "uz" },
  { code: "uz-Latn", name: "Uzbek (Latin)", model: "uz" },
  { code: "uz-Latin-Russian", name: "Uzbek (mixed with Russian)", model: "uz" },
  { code: "vi", name: "Vietnamese", model: "vi" },
]

export const SPEECH_ENGINE_FILES = [
  "tinyasr-relaxed.wasm",
  "tinyasr.wasm",
  "silero_vad.onnx.gz",
] as const
export type SpeechEngineFile = (typeof SPEECH_ENGINE_FILES)[number]

export type SpeechFile = SpeechEngineFile | `${SpeechModelId}.tzf.gz`

export const speechModelFile = (model: SpeechModelId): SpeechFile => `${model}.tzf.gz`

export const SPEECH_PATH = "/api/speech"
export const SPEECH_TRANSCRIBE_PATH = "/api/speech/transcribe"

export const SpeechDownload = Schema.Struct({
  receivedBytes: Schema.Number,
  totalBytes: Schema.Number,
})
export type SpeechDownload = typeof SpeechDownload.Type

export * from "./SpeechCatalog.ts"
import {
  TINYASR_VOICE_MODEL_ID,
  VOICE_CATALOG_MODELS,
  type VoiceCatalogModel,
} from "./SpeechCatalog.ts"

export type VoiceRecommendationRole = "recommended" | "faster" | "accurate"
export type SpeechBenchmarkTier = "cpu" | "accelerated"

export const VoiceCatalogModelId = Schema.Literals(
  VOICE_CATALOG_MODELS.map((model) => model.id) as [string, ...Array<string>],
)
export type VoiceCatalogModelId = typeof VoiceCatalogModelId.Type

export const VoiceModelChoiceId = Schema.Union([
  Schema.Literal(TINYASR_VOICE_MODEL_ID),
  VoiceCatalogModelId,
])
export type VoiceModelChoiceId = typeof VoiceModelChoiceId.Type

export const VoiceModelsStatus = Schema.Struct({
  installed: Schema.Array(Schema.String),
  nativeAvailable: Schema.Boolean,
  accelerated: Schema.Boolean,
})
export type VoiceModelsStatus = typeof VoiceModelsStatus.Type

export const voiceCatalogModelById = (id: string): VoiceCatalogModel | undefined =>
  VOICE_CATALOG_MODELS.find((model) => model.id === id)

export const voiceCatalogDownloadUrl = (model: VoiceCatalogModel): string =>
  `https://huggingface.co/${model.id}/resolve/${model.revision}/${model.filename}`

const RECOMMENDATION_POLICY = {
  speedTradeErrorShare: 0.2,
  errorOffsetPercent: 3,
  instantWaitSeconds: 1.5,
  worstLanguageWeight: 0.5,
  streamingErrorDiscount: 0.05,
  overallMaxWaitSeconds: 5,
  maxLanguageErrorPercent: 20,
  accurateMaxWaitSeconds: 10,
  fastMaxWaitSeconds: 4,
} as const

/** Base ISO-639 code of a Humanity speech language code (e.g. "zh-Hans" -> "zh", "no-Bokmål" -> "no"). */
export const baseSpeechLanguageCode = (code: string): string => {
  const lower = code.toLowerCase()
  if (lower.startsWith("zh")) return "zh"
  if (lower.startsWith("sr")) return "sr"
  const [head] = lower.split(/[-_]/)
  return head ?? lower
}

/**
 * Recommends the best overall ("recommended"), quicker ("faster"), and highest-accuracy ("accurate")
 * local voice models for the selected languages and hardware tier, using T3 Code's scoring policy.
 */
export const recommendVoiceModels = (
  models: ReadonlyArray<VoiceCatalogModel>,
  languages: ReadonlyArray<string>,
  tier: SpeechBenchmarkTier,
): ReadonlyMap<string, VoiceRecommendationRole> => {
  const wanted = [...new Set(languages.map(baseSpeechLanguageCode).filter((code) => code !== ""))]
  const roles = new Map<string, VoiceRecommendationRole>()
  if (wanted.length === 0) return roles
  const policy = RECOMMENDATION_POLICY
  const scored = models.flatMap((model) => {
    if (!wanted.every((language) => model.languages.includes(language))) return []
    const errors = wanted.map((language) => model.benchmark.accuracy[language]?.errorPercent)
    const wait = model.benchmark.secondsPer30s[tier]
    if (
      wait == null ||
      !Number.isFinite(wait) ||
      wait < 0 ||
      errors.some((error) => error === undefined || !Number.isFinite(error) || error < 0)
    ) {
      return []
    }
    const measured = errors as Array<number>
    const error = Math.exp(
      measured.reduce((sum, value) => sum + Math.log(Math.max(value, 0.01)), 0) / measured.length,
    )
    const worst = Math.max(...measured)
    const blended = (1 - policy.worstLanguageWeight) * error + policy.worstLanguageWeight * worst
    const accuracy = model.supportsStreaming
      ? blended * (1 - policy.streamingErrorDiscount)
      : blended
    const speedWeight = Math.log(1 / (1 - policy.speedTradeErrorShare)) / Math.log(3)
    return [
      {
        id: model.id,
        error,
        worst,
        wait,
        cost:
          Math.log(accuracy + policy.errorOffsetPercent) +
          speedWeight * Math.log(Math.max(wait, policy.instantWaitSeconds)),
      },
    ]
  })
  if (scored.length === 0) return roles
  const useful = scored.filter((model) => model.worst < policy.maxLanguageErrorPercent)
  const pool = useful.length > 0 ? useful : scored
  const lowest = (
    items: ReadonlyArray<(typeof scored)[number]>,
    score: (item: (typeof scored)[number]) => number,
  ) =>
    items.reduce<(typeof scored)[number] | undefined>(
      (best, item) => (best === undefined || score(item) < score(best) ? item : best),
      undefined,
    )
  const withinBudget = pool.filter((model) => model.wait <= policy.overallMaxWaitSeconds)
  const withinAccurateBudget = pool.filter((model) => model.wait <= policy.accurateMaxWaitSeconds)
  const best = (
    useful.length > 0
      ? (lowest(withinBudget, (model) => model.cost) ??
        lowest(withinAccurateBudget, (model) => model.cost) ??
        lowest(pool, (model) => model.wait + model.error / 1000))
      : lowest(pool, (model) => model.worst + model.error / 1000)
  )!
  const quicker = pool.filter((model) => model.wait < best.wait)
  const fast =
    useful.length > 0
      ? (lowest(
          quicker.filter((model) => model.wait <= policy.fastMaxWaitSeconds),
          (model) => model.error,
        ) ?? lowest(quicker, (model) => model.wait + model.error / 1000))
      : undefined
  const accurate =
    useful.length > 0
      ? lowest(
          pool.filter(
            (model) => model.error < best.error && model.wait <= policy.accurateMaxWaitSeconds,
          ),
          (model) => model.error,
        )
      : undefined
  for (const [model, role] of [
    [best, "recommended"],
    [fast, "faster"],
    [accurate, "accurate"],
  ] as const) {
    if (model !== undefined && !roles.has(model.id)) roles.set(model.id, role)
  }
  return roles
}
