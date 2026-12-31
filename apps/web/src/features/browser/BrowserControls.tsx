import { PREVIEW_DEVICES, type PreviewViewport, stepZoom, viewportSize } from "@humanity/contracts"
import { cn } from "cn"
import {
  Globe,
  Maximize,
  Monitor,
  Plus,
  Smartphone,
  Tablet,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import {
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu"
import { IconButton } from "@/components/IconButton"
import { type BrowserTab, tabLabel } from "./browser.ts"
import { Reorder } from "@/components/motion/Reorder"
import { useActiveInView } from "@/lib/useActiveInView"

const CATEGORIES = ["Phone", "Tablet", "Desktop"] as const

const viewportKey = (viewport: PreviewViewport) =>
  viewport._tag === "device" ? `device:${viewport.id}` : viewport._tag

export function DeviceMenu({
  viewport,
  onChange,
}: {
  readonly viewport: PreviewViewport
  readonly onChange: (viewport: PreviewViewport) => void
}) {
  const device =
    viewport._tag === "device" ? PREVIEW_DEVICES.find((each) => each.id === viewport.id) : undefined
  const Icon =
    device?.category === "Phone"
      ? Smartphone
      : device?.category === "Tablet"
        ? Tablet
        : viewport._tag === "fill"
          ? Maximize
          : Monitor
  const select = (key: string) => {
    if (key === "fill") return onChange({ _tag: "fill" })
    if (key === "free") {
      const size = viewportSize(viewport) ?? { width: 1280, height: 800 }
      return onChange({ _tag: "free", ...size })
    }
    const id = key.slice("device:".length)
    onChange({ _tag: "device", id, landscape: viewport._tag === "device" && viewport.landscape })
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Icon />
        <span className="flex-1">Page size</span>
        <span className="text-xs text-muted-foreground">
          {device?.label ?? (viewport._tag === "fill" ? "The panel's" : "Free")}
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-96 w-56">
        <DropdownMenuRadioGroup value={viewportKey(viewport)} onValueChange={select}>
          <DropdownMenuRadioItem value="fill">Fill the panel</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="free">Free size</DropdownMenuRadioItem>
          {CATEGORIES.map((category) => (
            <div key={category}>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {category}
              </DropdownMenuLabel>
              {PREVIEW_DEVICES.filter((each) => each.category === category).map((each) => (
                <DropdownMenuRadioItem key={each.id} value={`device:${each.id}`}>
                  <span className="flex-1">{each.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {each.width}×{each.height}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </div>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          disabled={viewport._tag !== "device"}
          checked={viewport._tag === "device" && viewport.landscape}
          onCheckedChange={(landscape) =>
            viewport._tag === "device" && onChange({ ...viewport, landscape })
          }
        >
          Landscape
        </DropdownMenuCheckboxItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function ZoomControl({
  zoom,
  onChange,
}: {
  readonly zoom: number
  readonly onChange: (zoom: number) => void
}) {
  return (
    <div className="flex items-center">
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Zoom out"
        disabled={stepZoom(zoom, -1) === zoom}
        onClick={() => onChange(stepZoom(zoom, -1))}
      >
        <ZoomOut />
      </IconButton>
      <Hint label="Reset the zoom">
        <button
          type="button"
          className="w-10 rounded-md text-center text-xs text-muted-foreground tabular-nums hover:text-foreground"
          onClick={() => onChange(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
      </Hint>
      <IconButton
        variant="ghost"
        size="icon-sm"
        label="Zoom in"
        disabled={stepZoom(zoom, 1) === zoom}
        onClick={() => onChange(stepZoom(zoom, 1))}
      >
        <ZoomIn />
      </IconButton>
    </div>
  )
}

export function TabStrip({
  tabs,
  active,
  icons,
  onSelect,
  onClose,
  onNew,
}: {
  readonly tabs: ReadonlyArray<BrowserTab>
  readonly active: string | null
  readonly icons?: ReadonlyMap<string, string> | undefined
  readonly onSelect: (id: string) => void
  readonly onClose: (id: string) => void
  readonly onNew: () => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  useActiveInView(strip, active, tabs.length)
  return (
    <div
      ref={strip}
      role="tablist"
      aria-label="Browser tabs"
      className="relative flex h-8 shrink-0 scroll-fade-x items-center gap-0.5 overflow-x-auto px-1 pb-1 scrollbar-none"
    >
      <Reorder order={tabs.map(({ id }) => id).join(" ")} list={strip}>
        {tabs.map((tab) => {
          const selected = tab.id === active
          const icon = icons?.get(tab.id)
          return (
            <div
              key={tab.id}
              data-motion-key={tab.id}
              className={cn(
                "group/tab flex h-7 max-w-44 min-w-24 shrink items-center rounded-[10px] text-xs",
                selected
                  ? "bg-selected text-foreground"
                  : "text-muted-foreground hover:bg-foreground/8",
              )}
            >
              <Hint label={tab.url ?? "New tab"}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSelect(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault()
                      onClose(tab.id)
                    }
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <TabIcon key={icon} src={icon} />
                  <span className="truncate">{tabLabel(tab)}</span>
                </button>
              </Hint>
              <Hint label="Close">
                <button
                  type="button"
                  aria-label={`Close ${tabLabel(tab)}`}
                  onClick={() => onClose(tab.id)}
                  className={cn(
                    "mr-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg hover:bg-foreground/10",
                    !selected && "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100",
                  )}
                >
                  <X className="size-3" />
                </button>
              </Hint>
            </div>
          )
        })}
      </Reorder>
      <IconButton variant="ghost" size="icon-xs" label="New tab" onClick={onNew}>
        <Plus />
      </IconButton>
    </div>
  )
}

function TabIcon({ src }: { readonly src: string | undefined }) {
  const [failed, setFailed] = useState(false)
  if (src === undefined || failed) return <Globe className="size-3.5 shrink-0" />
  return <img src={src} alt="" className="size-3.5 shrink-0" onError={() => setFailed(true)} />
}
