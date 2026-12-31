import type { PreviewColorScheme, PreviewViewport } from "@humanity/contracts"
import {
  ArrowLeft,
  Bug,
  Camera,
  Crosshair,
  ListVideo,
  Move,
  ScanEye,
  PenLine,
  Square,
  Video,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Code,
  Ellipsis,
  Plus,
  ExternalLink,
  Eraser,
  Moon,
  RotateCw,
  Search,
  Sun,
  SunMoon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { IconButton } from "@/components/IconButton"
import { useAfterClose } from "@/lib/afterClose"
import type { BrowserTab } from "./browser.ts"
import { DeviceMenu, ZoomControl } from "./BrowserControls.tsx"
import type { TabController, TabLive } from "./WebviewTab.tsx"

export function NavigationButtons({
  live,
  control,
}: {
  readonly live: TabLive
  readonly control: () => TabController | undefined
}) {
  return (
    <>
      <IconButton
        type="button"
        variant="ghost"
        size="icon-sm"
        label="Back"
        disabled={!live.canGoBack}
        onClick={() => control()?.back()}
      >
        <ArrowLeft />
      </IconButton>
      {live.canGoForward && (
        <IconButton
          type="button"
          variant="ghost"
          size="icon-sm"
          label="Forward"
          onClick={() => control()?.forward()}
        >
          <ArrowRight />
        </IconButton>
      )}
      {live.loading ? (
        <IconButton
          type="button"
          variant="ghost"
          size="icon-sm"
          label="Stop"
          onClick={() => control()?.stop()}
        >
          <X />
        </IconButton>
      ) : (
        <IconButton
          type="button"
          variant="ghost"
          size="icon-sm"
          label="Reload"
          tooltip="Reload (Shift: ignore the cache)"
          onClick={(event) => control()?.reload(event.shiftKey)}
        >
          <RotateCw />
        </IconButton>
      )}
    </>
  )
}

const SCHEME_ICON = { system: SunMoon, light: Sun, dark: Moon } as const

export interface DesktopPage {
  readonly live: TabLive
  readonly control: () => TabController | undefined
  readonly recording: boolean
  readonly onRecord: () => void
  readonly onFind: () => void
  readonly onClearData: () => void
}

export function BrowserMenu({
  tab,
  url,
  page,
  onNewTab,
  onVisual,
  onReport,
  recordingSteps,
  onRecordSteps,
  onZoom,
  onViewport,
  onOpenOutside,
}: {
  readonly tab: BrowserTab | undefined
  readonly url: string | null
  /** What only the desktop app can do with the page shown. */
  readonly page: DesktopPage | undefined
  readonly onNewTab: () => void
  readonly onVisual: (() => void) | undefined
  readonly onReport: (() => void) | undefined
  readonly recordingSteps: boolean
  readonly onRecordSteps: (() => void) | undefined
  readonly onZoom: (zoom: number) => void
  readonly onViewport: (viewport: PreviewViewport) => void
  readonly onOpenOutside: (url: string) => void
}) {
  const { after, onCloseAutoFocus } = useAfterClose()
  const live = page?.live
  const SchemeIcon = SCHEME_ICON[live?.colorScheme ?? "system"]
  const changed =
    (live !== undefined && (live.colorScheme !== "system" || live.muted)) ||
    (tab !== undefined && (tab.zoom !== 1 || tab.viewport._tag !== "fill"))
  return (
    <DropdownMenu>
      <Hint label="More">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="More for the page"
            className="relative text-muted-foreground"
          >
            <Ellipsis />
            {changed && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
              />
            )}
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" className="w-64" onCloseAutoFocus={onCloseAutoFocus}>
        <DropdownMenuItem onSelect={onNewTab}>
          <Plus />
          New tab
        </DropdownMenuItem>
        {page !== undefined && (
          <>
            <DropdownMenuItem onSelect={() => after(page.onFind)}>
              <Search />
              Find in page
              <DropdownMenuShortcut>Ctrl+F</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={page.onRecord}>
              {page.recording ? <Square /> : <Video />}
              {page.recording ? "Stop recording" : "Record the page"}
            </DropdownMenuItem>
          </>
        )}
        {onRecordSteps !== undefined && (
          <DropdownMenuItem onSelect={onRecordSteps}>
            {recordingSteps ? <Square /> : <ListVideo />}
            {recordingSteps ? "Stop recording steps" : "Record steps"}
          </DropdownMenuItem>
        )}
        {onVisual !== undefined && (
          <DropdownMenuItem onSelect={() => after(onVisual)}>
            <ScanEye />
            Visual checks
          </DropdownMenuItem>
        )}
        {onReport !== undefined && (
          <DropdownMenuItem onSelect={() => after(onReport)}>
            <Bug />
            Report a bug
          </DropdownMenuItem>
        )}
        {url !== null && (
          <DropdownMenuItem onSelect={() => onOpenOutside(url)} title={url}>
            <ExternalLink />
            Open in my browser
          </DropdownMenuItem>
        )}
        {tab !== undefined && (
          <>
            <DropdownMenuSeparator />
            <DeviceMenu viewport={tab.viewport} onChange={onViewport} />
            <div className="flex items-center gap-1 py-0.5 pl-8.5 text-2sm">
              <span className="flex-1">Zoom</span>
              <ZoomControl zoom={tab.zoom} onChange={onZoom} />
            </div>
          </>
        )}
        {page !== undefined && live !== undefined && (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SchemeIcon />
                Appearance
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  prefers-color-scheme
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={live.colorScheme}
                  onValueChange={(value) =>
                    page.control()?.setColorScheme(value as PreviewColorScheme)
                  }
                >
                  <DropdownMenuRadioItem value="system">Like the system</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => page.control()?.setMuted(!live.muted)}>
              {live.muted ? <VolumeX /> : <Volume2 />}
              {live.muted ? "Unmute" : "Mute"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => page.control()?.devTools()}>
              <Code />
              Open DevTools
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => page.control()?.reload(true)}>
              <RotateCw />
              Reload, ignoring the cache
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={page.onClearData}>
              <Eraser />
              Clear cookies and cache
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FindBar({
  live,
  control,
  onClose,
}: {
  readonly live: TabLive
  readonly control: () => TabController | undefined
  readonly onClose: () => void
}) {
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const close = () => {
    control()?.stopFind()
    onClose()
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
      <Input
        ref={input}
        value={text}
        placeholder="Find in page"
        aria-label="Find in page"
        className="h-7 max-w-64 text-xs md:text-xs"
        onChange={(event) => {
          setText(event.target.value)
          control()?.find(event.target.value, { forward: true, next: false })
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") close()
          if (event.key === "Enter") {
            event.preventDefault()
            control()?.find(text, { forward: !event.shiftKey, next: true })
          }
        }}
      />
      <span className="w-16 text-xs text-muted-foreground tabular-nums">
        {live.found === undefined || text === ""
          ? ""
          : live.found.matches === 0
            ? "No matches"
            : `${live.found.active} of ${live.found.matches}`}
      </span>
      <Hint label="Previous match">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Previous match"
          onClick={() => control()?.find(text, { forward: false, next: true })}
        >
          <ChevronUp />
        </Button>
      </Hint>
      <Hint label="Next match">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Next match"
          onClick={() => control()?.find(text, { forward: true, next: true })}
        >
          <ChevronDown />
        </Button>
      </Hint>
      <Hint label="Close">
        <Button variant="ghost" size="icon-xs" aria-label="Close find" onClick={close}>
          <X />
        </Button>
      </Hint>
    </div>
  )
}

/** In a narrow Browser only the icons are left. Their names stay for screen readers. */
const NARROW_NAME = "@max-[27rem]/capture:sr-only"

export function CaptureTools({
  canAttach,
  picking,
  adjusting,
  busy,
  recording,
  onPick,
  onAdjust,
  onScreenshot,
  onAnnotate,
  onRecord,
}: {
  readonly canAttach: boolean
  readonly picking: boolean
  readonly adjusting: boolean
  readonly busy: boolean
  readonly recording: string | undefined
  readonly onPick: () => void
  readonly onAdjust: (() => void) | undefined
  readonly onScreenshot: () => void
  readonly onAnnotate: () => void
  readonly onRecord: () => void
}) {
  return (
    <>
      {recording !== undefined && (
        <Hint label="Stop recording">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Stop recording, ${recording} so far`}
            className="text-destructive tabular-nums"
            onClick={onRecord}
          >
            <Square className="fill-current" />
            {recording}
          </Button>
        </Hint>
      )}
      {canAttach && (
        <>
          <Hint label={picking ? "Stop picking (Esc)" : "Pick an element"}>
            <Button
              size="sm"
              variant={picking ? "secondary" : "ghost"}
              aria-pressed={picking}
              onClick={onPick}
            >
              <Crosshair />
              <span className={NARROW_NAME}>Pick</span>
            </Button>
          </Hint>
          {onAdjust !== undefined && (
            <Hint label={adjusting ? "Add to message (Enter)" : "Move elements"}>
              <Button
                size="sm"
                variant={adjusting ? "secondary" : "ghost"}
                aria-pressed={adjusting}
                disabled={picking}
                onClick={onAdjust}
              >
                <Move />
                <span className={NARROW_NAME}>{adjusting ? "Done" : "Adjust"}</span>
              </Button>
            </Hint>
          )}
          <Hint label="Add a screenshot to your message">
            <Button size="sm" variant="ghost" disabled={busy} onClick={onScreenshot}>
              <Camera />
              <span className={NARROW_NAME}>Screenshot</span>
            </Button>
          </Hint>
          <Hint label="Draw on a screenshot">
            <Button size="sm" variant="ghost" disabled={busy} onClick={onAnnotate}>
              <PenLine />
              <span className={NARROW_NAME}>Draw</span>
            </Button>
          </Hint>
        </>
      )}
    </>
  )
}
