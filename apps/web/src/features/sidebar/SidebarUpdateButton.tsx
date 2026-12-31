import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { TrackRelease, UpdateStatus, UpdateTrack } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpCircle, ChevronDown, Download, ExternalLink, Sparkles } from "lucide-react"
import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { openSettings } from "@/features/settings/settings"
import { installTrackUpdateAtom, installUpdateAtom, updateStatusAtom } from "@/features/updates/atoms"
import { RELEASES_URL } from "@/lib/version"

interface TrackOffer {
  readonly track: UpdateTrack
  readonly version: string
  readonly url: string
  readonly desktopInstallable: boolean
}

const availableOffers = (status: UpdateStatus): ReadonlyArray<TrackOffer> => {
  const offers: Array<TrackOffer> = []
  const desktop = status.state._tag !== "Unsupported"
  const activeTrack = status.preferences.track

  if (status.state._tag === "Available") {
    offers.push({
      track: activeTrack,
      version: status.state.version,
      url:
        (activeTrack === "nightly" ? status.tracks?.nightly?.url : status.tracks?.stable?.url) ??
        RELEASES_URL,
      desktopInstallable: true,
    })
  }

  const addTrack = (release: TrackRelease | null | undefined) => {
    if (release == null || !release.hasUpdate) return
    if (offers.some((offer) => offer.track === release.track)) return
    offers.push({
      track: release.track,
      version: release.version,
      url: release.url,
      desktopInstallable: desktop,
    })
  }

  if (activeTrack === "nightly") {
    addTrack(status.tracks?.nightly)
    addTrack(status.tracks?.stable)
  } else {
    addTrack(status.tracks?.stable)
    addTrack(status.tracks?.nightly)
  }

  return offers
}

export function SidebarUpdateButton() {
  const statusResult = useAtomValue(updateStatusAtom)
  const install = useAtomSet(installUpdateAtom, { mode: "promiseExit" })
  const installTrack = useAtomSet(installTrackUpdateAtom, { mode: "promiseExit" })
  const [busyTrack, setBusyTrack] = useState<UpdateTrack>()

  if (!AsyncResult.isSuccess(statusResult)) return null
  const status = statusResult.value
  const { state } = status

  if (state._tag === "Downloading" || state._tag === "Installing") {
    const percent = state._tag === "Downloading" ? Math.max(0, Math.min(100, Math.floor(state.percent))) : 100
    return (
      <div className="px-2 pb-1">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs"
        >
          <div className="flex items-center gap-2">
            <Spinner className="size-3.5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">
              {state._tag === "Downloading"
                ? `Downloading ${state.version}`
                : `Restarting into ${state.version}…`}
            </span>
            {state._tag === "Downloading" && (
              <span className="tabular-nums text-muted-foreground">{percent}%</span>
            )}
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-primary/15">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-200"
              style={{ width: `${Math.max(4, percent)}%` }}
            />
          </div>
        </div>
      </div>
    )
  }

  const offers = availableOffers(status)
  const primary = offers[0]
  if (primary === undefined) return null

  const triggerDownload = async (offer: TrackOffer) => {
    if (!offer.desktopInstallable) {
      window.open(offer.url, "_blank", "noopener,noreferrer")
      return
    }
    setBusyTrack(offer.track)
    const exit =
      offer.track === status.preferences.track && status.state._tag === "Available"
        ? await install({ payload: undefined })
        : await installTrack({ payload: { track: offer.track } })
    setBusyTrack(undefined)
    if (Exit.isFailure(exit)) {
      window.open(offer.url, "_blank", "noopener,noreferrer")
    }
  }

  const label =
    primary.track === "nightly" ? "Nightly update" : `Update ${primary.version}`

  return (
    <div className="px-2 pb-1">
      <div className="flex items-center overflow-hidden rounded-xl border border-primary/30 bg-primary/10 text-foreground transition-colors hover:border-primary/50 hover:bg-primary/14">
        <button
          type="button"
          disabled={busyTrack !== undefined}
          onClick={() => void triggerDownload(primary)}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            busyTrack !== undefined && "opacity-70",
          )}
        >
          {busyTrack !== undefined ? (
            <Spinner className="size-3.5 shrink-0 text-primary" />
          ) : primary.track === "nightly" ? (
            <Sparkles className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <ArrowUpCircle className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
          <Badge
            variant="secondary"
            className="shrink-0 bg-primary/15 px-1.5 py-0 text-[10px] font-medium text-primary"
          >
            {primary.track === "nightly" ? "Nightly" : "Stable"}
          </Badge>
        </button>

        {offers.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Choose Stable or Nightly update"
                className="h-7 w-7 shrink-0 rounded-none border-l border-primary/20 text-primary hover:bg-primary/15"
              >
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" className="w-60">
              <DropdownMenuLabel>Download update</DropdownMenuLabel>
              {offers.map((offer) => (
                <DropdownMenuItem
                  key={offer.track}
                  onSelect={() => void triggerDownload(offer)}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {offer.desktopInstallable ? (
                      <Download className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate font-medium">
                      {offer.track === "nightly" ? "Latest Nightly" : "Latest Stable"}
                    </span>
                  </span>
                  <span className="shrink-0 truncate text-xs text-muted-foreground">
                    {offer.track === "nightly" ? "nightly" : offer.version}
                  </span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => openSettings("updates")}>
                Update settings…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
