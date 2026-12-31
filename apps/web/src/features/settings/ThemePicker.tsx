import { cn } from "cn"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { type CSSProperties, useState } from "react"
import { Hint } from "@/components/Hint"
import { COLOR_THEMES, type ColorThemeId, type ColorThemeMode, colorTheme } from "@/lib/colorThemes"
import type { ThemeChoice } from "@/lib/theme"

const CHOICES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const satisfies ReadonlyArray<{ readonly value: ThemeChoice; readonly label: string }>

const previewStyle = (mode: ColorThemeMode): CSSProperties =>
  ({
    "--pv-page": mode.tokens.sidebar,
    "--pv-chat": mode.tokens.chat,
    "--pv-card": mode.tokens.card,
    "--pv-border": mode.tokens.border,
    "--pv-muted": mode.tokens.muted,
    "--pv-line": `color-mix(in oklab, ${mode.tokens["muted-foreground"]} 35%, transparent)`,
    "--pv-strong": mode.tokens["muted-foreground"],
    "--pv-brand": mode.tokens.send,
    "--pv-modified": mode.tokens["git-modified"],
    "--pv-added": mode.tokens["git-added"],
    "--pv-removed": mode.tokens["git-deleted"],
  }) as CSSProperties

const DIFF_ROWS = [
  { kind: "context", width: "60%" },
  { kind: "remove", width: "72%" },
  { kind: "remove", width: "48%" },
  { kind: "add", width: "80%" },
  { kind: "add", width: "64%" },
  { kind: "add", width: "40%" },
  { kind: "context", width: "52%" },
] as const

const ITEM = cn(
  "flex min-w-0 flex-col gap-1.5 p-1 pb-1.5 text-2sm text-muted-foreground transition-colors outline-none smooth-14",
  "hover:bg-(--field) hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
  "data-[state=on]:bg-(--field) data-[state=on]:font-medium data-[state=on]:text-foreground",
)

export function ThemePicker({
  labelledBy,
  value,
  colorThemeId,
  onChange,
}: {
  readonly labelledBy: string
  readonly value: ThemeChoice
  readonly colorThemeId: ColorThemeId
  readonly onChange: (value: ThemeChoice) => void
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-labelledby={labelledBy}
      value={value}
      onValueChange={(next) => {
        const choice = CHOICES.find((candidate) => candidate.value === next)
        if (choice !== undefined) onChange(choice.value)
      }}
      className="-mx-1 grid grid-cols-3 gap-1 sm:gap-2"
    >
      {CHOICES.map(({ value: choice, label }) => (
        <ToggleGroupPrimitive.Item key={choice} value={choice} className={ITEM}>
          <ThemePreview choice={choice} colorThemeId={colorThemeId} />
          <span className="truncate">{label}</span>
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}

const SHOWN_THEMES = 5

const PILL =
  "flex h-8 items-center gap-2 rounded-full px-3 text-2sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-(--field) hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"

export function ColorThemePicker({
  labelledBy,
  value,
  onChange,
}: {
  readonly labelledBy: string
  readonly value: ColorThemeId
  readonly onChange: (value: ColorThemeId) => void
}) {
  const [all, setAll] = useState(false)
  const first = COLOR_THEMES.slice(0, SHOWN_THEMES)
  const chosen = COLOR_THEMES.find((theme) => theme.id === value)
  const shown = all
    ? COLOR_THEMES
    : chosen === undefined || first.includes(chosen)
      ? first
      : [...first, chosen]
  const hidden = COLOR_THEMES.length - shown.length
  return (
    <div className="flex flex-wrap gap-1">
      <ToggleGroupPrimitive.Root
        type="single"
        aria-labelledby={labelledBy}
        value={value}
        onValueChange={(next) => {
          const theme = COLOR_THEMES.find((candidate) => candidate.id === next)
          if (theme !== undefined) onChange(theme.id)
        }}
        className="contents"
      >
        {shown.map((theme) => (
          <Hint key={theme.id} label={theme.description}>
            <ToggleGroupPrimitive.Item
              value={theme.id}
              className={cn(
                PILL,
                "pl-2 data-[state=on]:bg-(--field) data-[state=on]:font-medium data-[state=on]:text-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className="size-4 rounded-full bg-(--light) ring-1 ring-foreground/10 dark:bg-(--dark)"
                style={
                  {
                    "--light": theme.light.tokens.send,
                    "--dark": theme.dark.tokens.send,
                  } as CSSProperties
                }
              />
              {theme.label}
            </ToggleGroupPrimitive.Item>
          </Hint>
        ))}
      </ToggleGroupPrimitive.Root>
      {(all || hidden > 0) && (
        <button type="button" className={PILL} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Fewer" : `${hidden} more`}
        </button>
      )}
    </div>
  )
}

function ThemePreview({
  choice,
  colorThemeId,
}: {
  readonly choice: ThemeChoice
  readonly colorThemeId: ColorThemeId
}) {
  const theme = colorTheme(colorThemeId)
  return (
    <span
      aria-hidden="true"
      className="@container relative block aspect-[16/10] w-full overflow-hidden rounded-md"
    >
      {choice === "system" ? (
        <>
          <MiniApp mode={theme.light} />
          <MiniApp mode={theme.dark} className="[clip-path:inset(0_0_0_50%)]" />
        </>
      ) : (
        <MiniApp mode={theme[choice]} />
      )}
    </span>
  )
}

function MiniApp({
  mode,
  className,
}: {
  readonly mode: ColorThemeMode
  readonly className?: string
}) {
  return (
    <span
      style={previewStyle(mode)}
      className={cn(
        "absolute inset-0 flex overflow-hidden rounded-md border border-(--pv-border) bg-(--pv-page)",
        className,
      )}
    >
      <span className="flex w-[17cqw] shrink-0 flex-col gap-[2cqw] p-[2.5cqw]">
        <span className="mb-[1cqw] h-[4.5cqw] rounded-full border border-(--pv-border) bg-(--pv-card)" />
        <span className="h-[3.5cqw] rounded-[1.2cqw] bg-(--pv-muted)" />
        <span className="h-[3.5cqw] rounded-[1.2cqw] bg-(--pv-muted)" />
        <span className="h-[3.5cqw] w-[80%] rounded-[1.2cqw] bg-(--pv-muted)" />
      </span>
      <span className="flex min-w-0 flex-1 overflow-hidden border-l border-(--pv-border) bg-(--pv-chat)">
        <span className="relative flex min-w-0 flex-1 flex-col p-[3.5cqw]">
          <span className="h-[5cqw] w-[15cqw] self-end rounded-full bg-(--pv-muted)" />
          <span className="mt-[4cqw] h-[2cqw] w-[85%] rounded-full bg-(--pv-line)" />
          <span className="mt-[2cqw] h-[2cqw] w-[60%] rounded-full bg-(--pv-line)" />
          <span className="mt-[3cqw] h-[4cqw] w-[70%] rounded-[1.2cqw] border border-(--pv-border) bg-(--pv-card)" />
          <span className="absolute right-[3cqw] bottom-[3.5cqw] left-[3cqw] flex h-[8cqw] items-center justify-between rounded-[2cqw] border border-(--pv-border) bg-(--pv-card) px-[2cqw]">
            <span className="h-[1.6cqw] w-[45%] rounded-full bg-(--pv-line)" />
            <span className="size-[4cqw] rounded-full bg-(--pv-brand)" />
          </span>
        </span>
        <span className="flex w-[41cqw] shrink-0 flex-col border-l border-(--pv-border)">
          <span className="flex h-[7cqw] shrink-0 items-stretch gap-[2.5cqw] border-b border-(--pv-border) px-[2.5cqw]">
            <span className="flex items-center border-b border-(--pv-strong)">
              <span className="h-[1.6cqw] w-[6cqw] rounded-full bg-(--pv-strong)" />
            </span>
            <span className="flex items-center">
              <span className="h-[1.6cqw] w-[6cqw] rounded-full bg-(--pv-line)" />
            </span>
            <span className="flex items-center">
              <span className="h-[1.6cqw] w-[5cqw] rounded-full bg-(--pv-line)" />
            </span>
          </span>
          <span className="flex flex-col gap-[2cqw] p-[2.5cqw]">
            <DiffFile open />
            <DiffFile />
          </span>
        </span>
      </span>
    </span>
  )
}

function DiffFile({ open = false }: { readonly open?: boolean }) {
  return (
    <span className="flex flex-col overflow-hidden rounded-[1.2cqw] border border-(--pv-border) bg-(--pv-card)">
      <span
        className={cn(
          "flex h-[4.5cqw] items-center gap-[1.5cqw] bg-(--pv-muted)/50 px-[1.8cqw]",
          open && "border-b border-(--pv-border)",
        )}
      >
        <span className="size-[1.8cqw] shrink-0 rounded-[0.4cqw] bg-(--pv-modified)" />
        <span className="h-[1.6cqw] w-[14cqw] rounded-full bg-(--pv-strong)" />
        <span className="ml-auto h-[1.4cqw] w-[2.5cqw] rounded-full bg-(--pv-added)" />
        <span className="h-[1.4cqw] w-[2cqw] rounded-full bg-(--pv-removed)" />
      </span>
      {open &&
        DIFF_ROWS.map(({ kind, width }, index) => (
          <span
            key={index}
            className={cn(
              "flex h-[3cqw] items-center gap-[1.5cqw] pr-[1.8cqw]",
              kind === "add" && "bg-(--pv-added)/15",
              kind === "remove" && "bg-(--pv-removed)/15",
            )}
          >
            <span className="h-full w-[4cqw] shrink-0 border-r border-(--pv-border)" />
            <span
              className={cn(
                "h-[1.3cqw] rounded-full",
                kind === "add"
                  ? "bg-(--pv-added)/60"
                  : kind === "remove"
                    ? "bg-(--pv-removed)/60"
                    : "bg-(--pv-line)",
              )}
              style={{ width }}
            />
          </span>
        ))}
    </span>
  )
}
