import type { Preset, PromptTemplate } from "@humanity/contracts"
import { cn } from "cn"
import { NotepadText } from "lucide-react"
import { useEffect } from "react"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { TAG } from "@/features/extensions/styles"
import { TemplateText } from "@/features/library/TemplateText"
import { PresetIcon } from "@/features/presets/PresetIcon"
import { presetContents } from "@/features/presets/presets"
import type { SlashCommand } from "./slashCommands.ts"
import type { SlashMenuState } from "./useSlashMenu.ts"

export const slashMenuIds = (base: string) => ({
  list: `${base}-commands`,
  option: (index: number) => `${base}-command-${index}`,
})

export function SlashMenu({
  menu,
  idBase,
}: {
  readonly menu: SlashMenuState
  readonly idBase: string
}) {
  const ids = slashMenuIds(idBase)
  useEffect(() => {
    document
      .getElementById(slashMenuIds(idBase).option(menu.highlighted))
      ?.scrollIntoView({ block: "nearest" })
  }, [idBase, menu.highlighted])
  return (
    <div
      data-slot="slash-menu"
      onMouseDown={(event) => event.preventDefault()}
      className="absolute animate-in fade-in-0 slide-in-from-bottom-2 duration-100 ease-out inset-x-0 bottom-[calc(100%-1.75rem)] overflow-hidden rounded-t-[25px] border border-b-0 border-border/60 bg-card pb-7 text-sm text-card-foreground shadow-md"
    >
      <ScrollArea viewportClassName="max-h-80 scroll-fade-y scroll-py-4">
        <div
          id={ids.list}
          role="listbox"
          aria-label="Commands, presets and templates"
          className="p-1.5"
        >
          {menu.options.length === 0 ? (
            <p className="px-3.75 py-2 text-2sm text-muted-foreground" role="status">
              No commands match.
            </p>
          ) : (
            menu.options.map((option, index) => (
              <div
                key={
                  option.type === "template"
                    ? `template:${option.template.id}`
                    : option.type === "preset"
                      ? `preset:${option.preset.id}`
                      : `cmd:${option.command.name}`
                }
                id={ids.option(index)}
                role="option"
                aria-selected={index === menu.highlighted}
                onMouseEnter={() => menu.highlight(index)}
                onClick={() => menu.pick(option)}
                className={cn(
                  "flex cursor-default items-start gap-2.5 px-3.75 py-1.75 select-none smooth-12",
                  index === menu.highlighted && "bg-foreground/10",
                )}
              >
                {option.type === "template" ? (
                  <TemplateOption template={option.template} />
                ) : option.type === "preset" ? (
                  <PresetOption preset={option.preset} />
                ) : (
                  <CommandOption command={option.command} />
                )}
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

function CommandOption({ command }: { readonly command: SlashCommand }) {
  const Icon = command.icon
  return (
    <>
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs font-medium">/{command.name}</span>
          <span className="truncate text-xs text-foreground/85">{command.title}</span>
          {command.badge !== undefined && (
            <Badge variant="secondary" className={cn(TAG, "ml-auto shrink-0 px-1.5 text-[11px]")}>
              {command.badge}
            </Badge>
          )}
        </span>
        <span className="line-clamp-1 text-xs text-muted-foreground">{command.description}</span>
      </span>
    </>
  )
}

function PresetOption({ preset }: { readonly preset: Preset }) {
  return (
    <>
      <PresetIcon name={preset.icon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-medium">{preset.name}</span>
          <Badge variant="secondary" className={cn(TAG, "shrink-0 px-1 text-xs")}>
            preset
          </Badge>
        </span>
        <span className="line-clamp-1 text-xs text-muted-foreground">
          {preset.description === "" ? presetContents(preset) : preset.description}
        </span>
      </span>
    </>
  )
}

function TemplateOption({ template }: { readonly template: PromptTemplate }) {
  return (
    <>
      <NotepadText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-medium">{template.name}</span>
          <Badge variant="secondary" className={cn(TAG, "shrink-0 px-1 text-xs")}>
            template
          </Badge>
        </span>
        <TemplateText text={template.text} className="line-clamp-2 text-xs" />
      </span>
    </>
  )
}
