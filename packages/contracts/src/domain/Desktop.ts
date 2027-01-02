export const PREVIEW_PARTITION = "persist:humanity-preview"

const ISOLATED = "humanity-preview-"

/** A page state of its own, kept in memory only, so two runs never share a sign-in or a cart. */
export const isolatedPartition = (id: string): string =>
  `${ISOLATED}${id.replace(/[^\w-]/g, "").slice(0, 64)}`

export const isIsolatedPartition = (partition: unknown): partition is string =>
  typeof partition === "string" &&
  partition.startsWith(ISOLATED) &&
  /^[\w-]{1,64}$/.test(partition.slice(ISOLATED.length))

export type PreviewColorScheme = "light" | "dark" | "system"

export interface PreviewOpenTab {
  readonly url: string
}

export interface PreviewDownload {
  readonly url: string
  readonly fileName: string
}

export interface PreviewShortcut {
  readonly guest: number
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

export interface PreviewNetworkIssue {
  readonly guest: number
  readonly method: string
  readonly url: string
  readonly status: number | null
  readonly errorText: string
  readonly durationMs: number | null
}

export interface PreviewCaptureOptions {
  readonly rect?: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
  readonly fullPage?: boolean
}

export const MAX_FULL_PAGE_HEIGHT = 8_000

export interface DesktopPreviewBridge {
  readonly setColorScheme: (guest: number, scheme: PreviewColorScheme) => Promise<void>
  readonly clearData: () => Promise<void>
  readonly capture: (guest: number, options?: PreviewCaptureOptions) => Promise<Uint8Array>
  readonly prepareCapture: (guest: number) => Promise<void>
  readonly saveRecording: (threadId: string, data: Uint8Array) => Promise<string>
  readonly reveal: (path: string) => Promise<void>
  readonly onOpenTab: (listener: (request: PreviewOpenTab) => void) => () => void
  readonly onDownload: (listener: (download: PreviewDownload) => void) => () => void
  readonly onShortcut: (listener: (shortcut: PreviewShortcut) => void) => () => void
  readonly onNetworkIssue?: (listener: (issue: PreviewNetworkIssue) => void) => () => void
}

export interface ComputerSettings {
  readonly keepAwake: boolean
  /** Undefined where the system can't open this build by itself. */
  readonly openAtLogin: boolean | undefined
}

export interface DesktopComputerBridge {
  readonly settings: () => Promise<ComputerSettings>
  readonly setKeepAwake: (on: boolean) => Promise<ComputerSettings>
  readonly setOpenAtLogin: (on: boolean) => Promise<ComputerSettings>
}

export interface HumanityDesktop {
  readonly preview: DesktopPreviewBridge
  readonly computer: DesktopComputerBridge
}

export const COMPUTER_CHANNELS = {
  settings: "computer:settings",
  setKeepAwake: "computer:set-keep-awake",
  setOpenAtLogin: "computer:set-open-at-login",
} as const

export const PREVIEW_CHANNELS = {
  setColorScheme: "preview:set-color-scheme",
  clearData: "preview:clear-data",
  capture: "preview:capture",
  prepareCapture: "preview:prepare-capture",
  saveRecording: "preview:save-recording",
  reveal: "preview:reveal",
  openTab: "preview:open-tab",
  download: "preview:download",
  shortcut: "preview:shortcut",
  networkIssue: "preview:network-issue",
} as const
