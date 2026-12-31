import {
  baseSpeechLanguageCode,
  recommendVoiceModels,
  SPEECH_LANGUAGES,
  SPEECH_MODELS,
  TINYASR_VOICE_MODEL_ID,
  VOICE_CATALOG_MODELS,
  type VoiceCatalogModel,
  type VoiceRecommendationRole,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import {
  AudioLines,
  Check,
  Cpu,
  Download,
  Mic,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react"
import { useEffect, useEffectEvent, useId, useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Hint } from "@/components/Hint"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { formatBytes } from "@/features/system/atoms"
import { speechLanguage } from "@/features/voice/languages"
import { openMicrophone } from "@/features/voice/microphone"
import { useMicrophones, useVoiceOptions } from "@/features/voice/useVoiceOptions"
import { describeCause } from "@/lib/errors"
import {
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"

const SYSTEM_DEFAULT = "default"

type ModelFilter = "all" | "recommended" | "installed" | "streaming"

const ROLE_META: Record<
  VoiceRecommendationRole,
  { readonly label: string; readonly className: string }
> = {
  recommended: {
    label: "Recommended",
    className: "border-primary/40 bg-primary/12 text-primary",
  },
  faster: {
    label: "Faster",
    className: "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  },
  accurate: {
    label: "Accurate",
    className: "border-violet-500/35 bg-violet-500/12 text-violet-600 dark:text-violet-400",
  },
}

const ROLE_ORDER: Record<VoiceRecommendationRole, number> = {
  recommended: 0,
  faster: 1,
  accurate: 2,
}

const formatSeconds = (seconds: number): string =>
  seconds < 10 ? `${seconds.toFixed(1)} s` : `${Math.round(seconds)} s`

export function VoiceSettings() {
  const options = useVoiceOptions()
  const microphones = useMicrophones()
  const languageId = useId()
  const microphoneId = useId()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<ModelFilter>("all")
  const [removeError, setRemoveError] = useState<string>()
  const [removingId, setRemovingId] = useState<string>()
  const [testingMic, setTestingMic] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [micError, setMicError] = useState<string>()

  const { language } = options
  const baseLang = baseSpeechLanguageCode(language.code)
  const tier = options.accelerated ? "accelerated" : "cpu"

  const chosenMic = microphones.some(({ id }) => id === options.microphone)
    ? options.microphone
    : SYSTEM_DEFAULT

  const recommendations = useMemo(
    () => recommendVoiceModels(VOICE_CATALOG_MODELS, [language.code], tier),
    [language.code, tier],
  )

  const filteredModels = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const installedSet = new Set(options.installedVoiceModels)
    const matching = VOICE_CATALOG_MODELS.filter((model) => {
      if (filter === "recommended" && !recommendations.has(model.id) && !model.recommended) {
        return false
      }
      if (filter === "installed" && !installedSet.has(model.id)) return false
      if (filter === "streaming" && !model.supportsStreaming) return false
      if (needle === "") return true
      return (
        model.name.toLowerCase().includes(needle) ||
        model.id.toLowerCase().includes(needle) ||
        model.description.toLowerCase().includes(needle) ||
        model.license.toLowerCase().includes(needle) ||
        model.languages.some((code) => code.toLowerCase() === needle)
      )
    })
    return matching.toSorted((left, right) => {
      const leftSelected = left.id === options.voiceModel ? 0 : 1
      const rightSelected = right.id === options.voiceModel ? 0 : 1
      if (leftSelected !== rightSelected) return leftSelected - rightSelected
      const leftRole = recommendations.get(left.id)
      const rightRole = recommendations.get(right.id)
      const leftRank = leftRole !== undefined ? ROLE_ORDER[leftRole] : left.recommended ? 3 : 4
      const rightRank = rightRole !== undefined ? ROLE_ORDER[rightRole] : right.recommended ? 3 : 4
      if (leftRank !== rightRank) return leftRank - rightRank
      const leftSupports = left.languages.includes(baseLang) ? 0 : 1
      const rightSupports = right.languages.includes(baseLang) ? 0 : 1
      if (leftSupports !== rightSupports) return leftSupports - rightSupports
      const leftInstalled = installedSet.has(left.id) ? 0 : 1
      const rightInstalled = installedSet.has(right.id) ? 0 : 1
      if (leftInstalled !== rightInstalled) return leftInstalled - rightInstalled
      return left.size - right.size
    })
  }, [baseLang, filter, options.installedVoiceModels, options.voiceModel, query, recommendations])

  const showTinyAsr = useMemo(() => {
    if (filter === "installed") return options.isTinyAsrInstalled(language)
    const needle = query.trim().toLowerCase()
    if (needle === "") return true
    return (
      "tinyasr".includes(needle) ||
      "wasm".includes(needle) ||
      "built-in".includes(needle) ||
      "lightweight".includes(needle)
    )
  }, [filter, language, options, query])

  const handleRemove = async (modelId: string) => {
    setRemoveError(undefined)
    setRemovingId(modelId)
    const exit = await options.removeVoiceModel(modelId)
    setRemovingId(undefined)
    if (Exit.isFailure(exit)) {
      setRemoveError(describeCause(exit.cause))
      return
    }
    if (options.voiceModel === modelId) {
      options.setVoiceModel(TINYASR_VOICE_MODEL_ID)
    }
  }

  return (
    <SettingsFrame
      id="settings-voice"
      title="Voice"
      description="Local speech-to-text models that run on your computer. Audio never leaves your machine."
    >
      <SettingsPane>
        <SettingsGroup title="Input">
          <SettingsRows>
            <SettingsRow
              label="Voice language"
              labelId={languageId}
              detail="Model recommendations update automatically for the language you pick."
            >
              <Select
                value={language.code}
                disabled={options.downloading}
                onValueChange={(code) => {
                  const next = speechLanguage(code)
                  if (next === undefined) return
                  options.forgetDownload()
                  options.setLanguage(next)
                }}
              >
                <SelectTrigger className="w-60" aria-labelledby={languageId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {SPEECH_LANGUAGES.map(({ code, name }) => (
                    <SelectItem key={code} value={code}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsRow>
            <SettingsRow
              label="Microphone"
              labelId={microphoneId}
              detail={
                testingMic ? (
                  <MicLevelMeter
                    microphone={options.microphone}
                    level={micLevel}
                    onLevel={setMicLevel}
                    onError={(message) => {
                      setMicError(message)
                      setTestingMic(false)
                    }}
                  />
                ) : (
                  micError
                )
              }
            >
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMicError(undefined)
                    setTestingMic((current) => !current)
                  }}
                >
                  <Mic className="size-3.5" />
                  {testingMic ? "Stop test" : "Test"}
                </Button>
                <Select
                  value={chosenMic}
                  onValueChange={(id) => options.setMicrophone(id === SYSTEM_DEFAULT ? "" : id)}
                >
                  <SelectTrigger className="w-60" aria-labelledby={microphoneId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SYSTEM_DEFAULT}>System default</SelectItem>
                    {microphones.map(({ id, name }) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </SettingsRow>
          </SettingsRows>
        </SettingsGroup>

        <SettingsGroup title="Voice model">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex h-8 min-w-48 flex-1 cursor-text items-center gap-2 rounded-md border border-input bg-transparent px-2.5 text-muted-foreground transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                <Search className="size-3.5 shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search models (Whisper, Parakeet, Moonshine, Canary, Cohere…)"
                  aria-label="Search voice models"
                  className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                />
              </label>
              <div className="flex items-center gap-1">
                {(
                  [
                    ["all", "All"],
                    ["recommended", "Recommended"],
                    ["installed", "Installed"],
                    ["streaming", "Streaming"],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    variant={filter === value ? "secondary" : "ghost"}
                    size="xs"
                    onClick={() => setFilter(value)}
                    className={cn(
                      "rounded-full px-2.5",
                      filter === value ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <Badge variant="outline" className="gap-1 text-xs font-normal text-muted-foreground">
                {options.accelerated ? (
                  <>
                    <Zap className="size-3 text-emerald-500" aria-hidden="true" />
                    GPU accelerated
                  </>
                ) : options.nativeAvailable ? (
                  <>
                    <Cpu className="size-3" aria-hidden="true" />
                    CPU inference
                  </>
                ) : (
                  <>
                    <AudioLines className="size-3" aria-hidden="true" />
                    WASM only
                  </>
                )}
              </Badge>
            </div>

            {options.downloadError !== undefined && (
              <ErrorNote title="The model was not downloaded" message={options.downloadError} />
            )}
            {removeError !== undefined && (
              <ErrorNote title="Could not remove the model" message={removeError} />
            )}

            <div className="grid gap-2.5 @3xl/settings-pane:grid-cols-2">
              {showTinyAsr && (
                <TinyAsrCard
                  selected={options.voiceModel === TINYASR_VOICE_MODEL_ID}
                  languageName={language.name}
                  bytes={SPEECH_MODELS[language.model].bytes}
                  installed={options.isTinyAsrInstalled(language)}
                  downloading={options.downloading && options.voiceDownloadingId === undefined}
                  percent={options.downloadedPercent}
                  onSelect={() => options.setVoiceModel(TINYASR_VOICE_MODEL_ID)}
                  onDownload={() => options.downloadTinyAsr(language)}
                  onCancel={options.cancelDownload}
                />
              )}

              {filteredModels.map((model) => {
                const isInstalled = options.installedVoiceModels.includes(model.id)
                const isDownloading = options.voiceDownloadingId === model.id
                return (
                  <CatalogModelCard
                    key={model.id}
                    model={model}
                    role={recommendations.get(model.id)}
                    selected={options.voiceModel === model.id}
                    installed={isInstalled}
                    nativeAvailable={options.nativeAvailable}
                    downloading={isDownloading}
                    anyDownloading={options.downloading}
                    percent={isDownloading ? options.voiceDownloadPercent : undefined}
                    removing={removingId === model.id}
                    languageCode={baseLang}
                    languageName={language.name}
                    tier={tier}
                    onSelect={() => options.setVoiceModel(model.id)}
                    onDownload={() => options.downloadVoiceModel(model.id)}
                    onCancel={options.cancelVoiceModelDownload}
                    onRemove={() => void handleRemove(model.id)}
                  />
                )
              })}
            </div>

            {!showTinyAsr && filteredModels.length === 0 && (
              <p className="py-4 text-center text-2sm text-muted-foreground">
                No voice models match this filter.
              </p>
            )}
          </div>
        </SettingsGroup>
      </SettingsPane>
    </SettingsFrame>
  )
}

function TinyAsrCard({
  selected,
  languageName,
  bytes,
  installed,
  downloading,
  percent,
  onSelect,
  onDownload,
  onCancel,
}: {
  readonly selected: boolean
  readonly languageName: string
  readonly bytes: number
  readonly installed: boolean
  readonly downloading: boolean
  readonly percent: number | undefined
  readonly onSelect: () => void
  readonly onDownload: () => void
  readonly onCancel: () => void
}) {
  return (
    <div
      data-setting="Voice model"
      data-setting-row=""
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border p-3.5 transition-colors",
        selected ? "border-primary/50 bg-primary/5" : "border-border/70 bg-card/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">TinyASR (Built-in)</span>
            <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
              Lightweight · WASM
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-normal">
              Live streaming
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Runs directly inside the browser with instant startup and tiny per-language packs.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {downloading ? (
            <>
              <span className="text-xs tabular-nums text-muted-foreground">
                {percent ?? 0}%
              </span>
              <Button type="button" variant="ghost" size="icon-xs" onClick={onCancel}>
                <X className="size-3.5" />
                <span className="sr-only">Cancel download</span>
              </Button>
            </>
          ) : selected ? (
            <Badge variant="default" className="gap-1">
              <Check className="size-3" />
              Active
            </Badge>
          ) : installed ? (
            <Button type="button" variant="outline" size="xs" onClick={onSelect}>
              Use
            </Button>
          ) : (
            <Button type="button" variant="outline" size="xs" onClick={onDownload}>
              <Download className="size-3" />
              Download
            </Button>
          )}
        </div>
      </div>

      {downloading && <ProgressBar percent={percent} />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span>
          {languageName}:{" "}
          <strong className="font-medium text-foreground">
            {installed ? "Downloaded" : "Ready to download"}
          </strong>
        </span>
        <span>{formatBytes(bytes)}</span>
        <span>90+ languages</span>
      </div>
    </div>
  )
}

function CatalogModelCard({
  model,
  role,
  selected,
  installed,
  nativeAvailable,
  downloading,
  anyDownloading,
  percent,
  removing,
  languageCode,
  languageName,
  tier,
  onSelect,
  onDownload,
  onCancel,
  onRemove,
}: {
  readonly model: VoiceCatalogModel
  readonly role: VoiceRecommendationRole | undefined
  readonly selected: boolean
  readonly installed: boolean
  readonly nativeAvailable: boolean
  readonly downloading: boolean
  readonly anyDownloading: boolean
  readonly percent: number | undefined
  readonly removing: boolean
  readonly languageCode: string
  readonly languageName: string
  readonly tier: "cpu" | "accelerated"
  readonly onSelect: () => void
  readonly onDownload: () => void
  readonly onCancel: () => void
  readonly onRemove: () => void
}) {
  const supportsLanguage = model.languages.includes(languageCode)
  const score = model.benchmark.accuracy[languageCode]
  const speed = model.benchmark.secondsPer30s[tier] ?? model.benchmark.secondsPer30s.cpu
  const roleMeta = role !== undefined ? ROLE_META[role] : undefined

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border p-3.5 transition-colors",
        selected ? "border-primary/50 bg-primary/5" : "border-border/70 bg-card/40",
        !supportsLanguage && "opacity-75",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">{model.name}</span>
            {roleMeta !== undefined && (
              <Badge variant="outline" className={cn("gap-1 text-[11px]", roleMeta.className)}>
                {role === "recommended" && <Sparkles className="size-2.5" aria-hidden="true" />}
                {roleMeta.label}
              </Badge>
            )}
            {role === undefined && model.recommended && (
              <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                Popular
              </Badge>
            )}
            {model.supportsStreaming && (
              <Badge variant="secondary" className="text-[11px] font-normal">
                Streaming
              </Badge>
            )}
            {model.languages.length > 10 && (
              <Badge variant="secondary" className="text-[11px] font-normal">
                Multilingual
              </Badge>
            )}
          </div>
          <p className="line-clamp-2 text-xs text-muted-foreground">{model.description}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {downloading ? (
            <>
              <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                <Spinner className="size-3" />
                {percent ?? 0}%
              </span>
              <Hint label="Cancel download">
                <Button type="button" variant="ghost" size="icon-xs" onClick={onCancel}>
                  <X className="size-3.5" />
                </Button>
              </Hint>
            </>
          ) : installed ? (
            <>
              {selected ? (
                <Badge variant="default" className="gap-1">
                  <Check className="size-3" />
                  Active
                </Badge>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!nativeAvailable}
                  onClick={onSelect}
                >
                  Use
                </Button>
              )}
              <Hint label={`Remove ${model.name}`}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={removing}
                  onClick={onRemove}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </Hint>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={anyDownloading || !nativeAvailable}
              onClick={onDownload}
            >
              <Download className="size-3" />
              Download
            </Button>
          )}
        </div>
      </div>

      {downloading && <ProgressBar percent={percent} />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        {supportsLanguage ? (
          score !== undefined ? (
            <span>
              {languageName}:{" "}
              <strong className="font-medium text-foreground">{score.grade}</strong> (
              {score.errorPercent.toFixed(1)}% error)
            </span>
          ) : (
            <span>
              {languageName}: <strong className="font-medium text-foreground">Supported</strong>
            </span>
          )
        ) : (
          <span className="text-warning">
            Does not support {languageName} ({model.languages.length}{" "}
            {model.languages.length === 1 ? "language" : "languages"})
          </span>
        )}
        {speed !== null && (
          <span>
            Speed: <strong className="font-medium text-foreground">{formatSeconds(speed)}</strong>{" "}
            / 30 s
          </span>
        )}
        <span>{formatBytes(model.size)}</span>
        <span className="uppercase">{model.license}</span>
      </div>
    </div>
  )
}

function ProgressBar({ percent }: { readonly percent: number | undefined }) {
  const width = Math.max(2, Math.min(100, percent ?? 0))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-200"
        style={{ width: `${width}%` }}
      />
    </div>
  )
}

function MicLevelMeter({
  microphone,
  level,
  onLevel,
  onError,
}: {
  readonly microphone: string
  readonly level: number
  readonly onLevel: (value: number) => void
  readonly onError: (message: string) => void
}) {
  const reportLevel = useEffectEvent(onLevel)
  const reportError = useEffectEvent(onError)

  useEffect(() => {
    let active = true
    let frame = 0
    let close: (() => void) | undefined
    void openMicrophone(microphone, {
      audio: () => undefined,
      unplugged: () => {
        if (active) reportError("The microphone was disconnected.")
      },
    }).then(
      (opened) => {
        if (!active) {
          opened.close()
          return
        }
        close = opened.close
        const bins = new Uint8Array(opened.analyser.fftSize)
        const tick = () => {
          if (!active) return
          opened.analyser.getByteTimeDomainData(bins)
          let peak = 0
          for (const sample of bins) {
            const magnitude = Math.abs(sample - 128) / 128
            if (magnitude > peak) peak = magnitude
          }
          reportLevel(Math.min(100, Math.round(peak * 180)))
          frame = requestAnimationFrame(tick)
        }
        frame = requestAnimationFrame(tick)
      },
      (error: unknown) => {
        if (active) {
          reportError(error instanceof Error ? error.message : "Could not open the microphone.")
        }
      },
    )
    return () => {
      active = false
      cancelAnimationFrame(frame)
      close?.()
      reportLevel(0)
    }
  }, [microphone])

  return (
    <span className="mt-1 flex items-center gap-2">
      <span className="h-1.5 w-36 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-emerald-500 transition-[width] duration-75"
          style={{ width: `${Math.max(4, level)}%` }}
        />
      </span>
      <span className="text-xs text-muted-foreground">Speak to test your microphone</span>
    </span>
  )
}
