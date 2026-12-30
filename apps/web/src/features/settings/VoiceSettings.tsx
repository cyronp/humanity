import { SPEECH_LANGUAGES } from "@humanity/contracts"
import { useId } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatBytes } from "@/features/system/atoms"
import { speechLanguage } from "@/features/voice/languages"
import { useMicrophones, useVoiceOptions } from "@/features/voice/useVoiceOptions"
import { SettingsRow, SettingsRows } from "./SettingsLayout.tsx"

const SYSTEM_DEFAULT = "default"

export function VoiceSettings() {
  const options = useVoiceOptions()
  const microphones = useMicrophones()
  const languageId = useId()
  const microphoneId = useId()
  const { language, downloading, downloadedPercent } = options
  const missing = options.ready && !options.isInstalled(language)
  const chosen = microphones.some(({ id }) => id === options.microphone)
    ? options.microphone
    : SYSTEM_DEFAULT

  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SettingsRow
          label="Voice language"
          labelId={languageId}
          detail={
            downloading
              ? `Downloading… ${downloadedPercent === undefined ? "" : `${downloadedPercent}%`}`
              : missing
                ? `${formatBytes(options.bytes)} to download`
                : undefined
          }
        >
          <div className="flex items-center gap-2">
            {missing && !downloading && (
              <Button variant="outline" size="sm" onClick={() => options.download(language)}>
                Download
              </Button>
            )}
            <Select
              value={language.code}
              disabled={downloading}
              onValueChange={(code) => {
                const next = speechLanguage(code)
                if (next === undefined) return
                options.forgetDownload()
                options.setLanguage(next)
              }}
            >
              <SelectTrigger className="w-56" aria-labelledby={languageId}>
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
          </div>
        </SettingsRow>
        <SettingsRow label="Microphone" labelId={microphoneId}>
          <Select
            value={chosen}
            onValueChange={(id) => options.setMicrophone(id === SYSTEM_DEFAULT ? "" : id)}
          >
            <SelectTrigger className="w-56" aria-labelledby={microphoneId}>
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
        </SettingsRow>
      </SettingsRows>
      {options.downloadError !== undefined && (
        <ErrorNote title="The language was not downloaded" message={options.downloadError} />
      )}
    </div>
  )
}
