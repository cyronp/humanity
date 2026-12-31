import { SPEECH_LANGUAGES, SPEECH_MODELS, type SpeechLanguage } from "@humanity/contracts"
import { Settings2 } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { openSettings } from "@/features/settings/settings"
import { formatBytes } from "@/features/system/atoms"
import { byName, speechLanguage } from "./languages.ts"
import type { Voice } from "./useDictation.ts"
import { useMicrophones } from "./useVoiceOptions.ts"

const SYSTEM_DEFAULT = "default"

function Languages({
  voice,
  languages,
}: {
  readonly voice: Voice
  readonly languages: ReadonlyArray<SpeechLanguage>
}) {
  return (
    <DropdownMenuRadioGroup
      value={voice.language.code}
      onValueChange={(code) => {
        const next = speechLanguage(code)
        if (next !== undefined) voice.chooseLanguage(next)
      }}
    >
      {byName(languages).map((language) => (
        <DropdownMenuRadioItem key={language.code} value={language.code} textValue={language.name}>
          <span className="min-w-0 flex-1 truncate">{language.name}</span>
          {!voice.isInstalled(language) && (
            <span className="text-xs text-muted-foreground">
              {formatBytes(SPEECH_MODELS[language.model].bytes)}
            </span>
          )}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

export function VoiceMenu({
  voice,
  onClose,
  onClosed,
}: {
  readonly voice: Voice
  readonly onClose: () => void
  readonly onClosed: () => void
}) {
  const microphones = useMicrophones()

  const chosen = microphones.some(({ id }) => id === voice.microphone)
    ? voice.microphone
    : SYSTEM_DEFAULT

  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        className="min-w-60"
        aria-label="Voice input"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onClosed()
        }}
      >
        <DropdownMenuLabel>Language</DropdownMenuLabel>
        <Languages voice={voice} languages={voice.languages} />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>More languages</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 min-w-56">
            <Languages voice={voice} languages={SPEECH_LANGUAGES} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Microphone</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={chosen}
          onValueChange={(id) => voice.chooseMicrophone(id === SYSTEM_DEFAULT ? "" : id)}
        >
          <DropdownMenuRadioItem value={SYSTEM_DEFAULT}>System default</DropdownMenuRadioItem>
          {microphones.map(({ id, name }) => (
            <DropdownMenuRadioItem key={id} value={id}>
              <span className="truncate">{name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            onClose()
            openSettings("voice")
          }}
        >
          <Settings2 className="size-4 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">Voice model: {voice.voiceModelName}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
