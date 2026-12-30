import { Download, MicOff, X } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { formatBytes } from "@/features/system/atoms"
import type { Voice } from "./useDictation.ts"

export function VoiceRows({ voice }: { readonly voice: Voice }) {
  const { language, problem } = voice
  const dismiss = (label: string, onClick: () => void) => (
    <IconButton type="button" variant="ghost" size="icon-xs" label={label} onClick={onClick}>
      <X />
    </IconButton>
  )
  return (
    <>
      {voice.offering && !voice.downloading && (
        <ShelfRow
          icon={<Download />}
          title={`Download ${language.name}?`}
          detail={formatBytes(voice.bytes)}
        >
          <Button type="button" variant="outline" size="xs" onClick={voice.download}>
            Download
          </Button>
          {dismiss("Dismiss", voice.dismiss)}
        </ShelfRow>
      )}
      {voice.downloading && (
        <ShelfRow
          icon={<Spinner className="size-3.5" aria-hidden="true" />}
          title={`Downloading ${language.name}…`}
          detail={voice.downloadedPercent === undefined ? undefined : `${voice.downloadedPercent}%`}
        >
          {dismiss("Cancel the download", voice.cancelDownload)}
        </ShelfRow>
      )}
      <ShelfError
        title={`${language.name} was not downloaded.`}
        message={voice.downloadError}
        onDismiss={voice.dismiss}
      >
        <Button type="button" variant="outline" size="xs" onClick={voice.download}>
          Try again
        </Button>
      </ShelfError>
      {problem !== undefined && (
        <ShelfRow
          role="alert"
          tone="warning"
          icon={<MicOff />}
          title={problem.title}
          detail={problem.detail}
        >
          {dismiss("Dismiss", voice.dismiss)}
        </ShelfRow>
      )}
    </>
  )
}
