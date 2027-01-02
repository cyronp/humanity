import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import {
  isNoProject,
  type McpServer,
  type Preset,
  type ProjectId,
  type PromptTemplate,
  type Skill,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { CircleDot, NotepadText, Paperclip, Plus, Settings2, Shapes, Sparkles } from "lucide-react"
import { useRef, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Badge } from "@/components/ui/badge"
import {
  MENU_FOOTER,
  MENU_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  MenuDivider,
} from "@/components/ui/command"
import { InputGroupButton } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { extensionsAtom } from "@/features/extensions/atoms"
import { McpBrandIcon } from "@/features/extensions/McpBrandIcon"
import {
  describeTransport,
  mcpMention,
  menuScore,
  type PromptInsertion,
  usableServers,
  usableSkills,
} from "@/features/extensions/prompt"
import { ComposerMenuAnchor } from "./ComposerMenuAnchor.tsx"
import { COMPOSER_MENU_GAP } from "./composerMenu.ts"
import { TemplateText } from "@/features/library/TemplateText"
import { TAG } from "@/features/extensions/styles"
import { PresetIcon } from "@/features/presets/PresetIcon"
import { presetContents } from "@/features/presets/presets"
import { openSettings } from "@/features/settings/settings"
import { describeCause } from "@/lib/errors"
import { IssuePicker } from "./IssuePicker.tsx"

const filter = (value: string, search: string, keywords?: ReadonlyArray<string>) =>
  menuScore(keywords?.[0] ?? value, keywords?.slice(1) ?? [], search)

export function AddMenu({
  projectId,
  onFiles,
  onCommand,
  onInsert,
  templates,
  onTemplate,
  onSaveTemplate,
  presets,
  onPreset,
  disabled = false,
}: {
  readonly projectId: ProjectId
  readonly onCommand?: (prefix: string) => void
  readonly onFiles: (files: ReadonlyArray<File>) => void
  readonly onInsert: (insertion: PromptInsertion) => void
  /** Undefined while templates are turned off. */
  readonly templates: ReadonlyArray<PromptTemplate> | undefined
  readonly onTemplate: (template: PromptTemplate) => void
  /** Undefined while there is no draft to save. */
  readonly onSaveTemplate: (() => void) | undefined
  /** Undefined where a thread cannot take one. */
  readonly presets?: ReadonlyArray<Preset> | undefined
  readonly onPreset?: ((preset: Preset) => void) | undefined
  readonly disabled?: boolean
}) {
  const offersIssues = !isNoProject(projectId)
  const atom = extensionsAtom(projectId)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const [open, setOpen] = useState(false)
  const [pickingIssue, setPickingIssue] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const picked = useRef(false)

  const pick = (insertion: PromptInsertion) => {
    picked.current = true
    setOpen(false)
    onInsert(insertion)
  }

  const attach = () => {
    setOpen(false)
    fileInput.current?.click()
  }

  const addIssue = () => {
    picked.current = true
    setOpen(false)
    setPickingIssue(true)
  }

  const manage = () => {
    setOpen(false)
    openSettings("mcp")
  }

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []))
          event.target.value = ""
        }}
      />
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) refresh()
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild disabled={disabled}>
              <InputGroupButton
                variant="muted"
                size="icon-sm"
                aria-label={
                  offersIssues
                    ? "Add files, an issue, skills or MCP servers"
                    : "Add files, skills or MCP servers"
                }
              >
                <Plus />
              </InputGroupButton>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>
            {offersIssues
              ? "Add files, an issue, a skill or an MCP server"
              : "Add files, a skill or an MCP server"}
          </TooltipContent>
        </Tooltip>
        <ComposerMenuAnchor />
        <PopoverContent
          side="top"
          align="start"
          sideOffset={COMPOSER_MENU_GAP}
          avoidCollisions={false}
          collisionPadding={8}
          className={cn(
            "w-110 max-w-[min(calc(100vw-1rem),var(--radix-popover-content-available-width))]",
            MENU_SURFACE,
          )}
          onCloseAutoFocus={(event) => {
            if (!picked.current) return
            picked.current = false
            event.preventDefault()
          }}
        >
          <Command filter={filter}>
            <CommandInput
              placeholder={
                presets === undefined
                  ? "Search templates, skills and MCP servers…"
                  : "Search presets, templates, skills and MCP servers…"
              }
            />
            <MenuDivider />
            <div className="-mx-1">
              <CommandList
                well={false}
                className="max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-6rem))]"
              >
                <CommandGroup>
                  {onCommand &&
                    [
                      ["/side ", "Ask in side chat"],
                      ["/goal ", "Start a goal"],
                      ["stash", "Store or restore draft"],
                    ].map(([prefix, label]) => (
                      <CommandItem
                        key={prefix}
                        value={label!}
                        keywords={[label!, prefix!]}
                        onSelect={() => {
                          picked.current = true
                          setOpen(false)
                          onCommand(prefix!)
                        }}
                      >
                        <span>{label}</span>
                        <span className="ml-auto text-xs text-muted-foreground">
                          {prefix === "stash" ? "Ctrl+S" : prefix}
                        </span>
                      </CommandItem>
                    ))}
                  <CommandItem
                    value="attach files"
                    keywords={["Attach files", "upload images pdf text documents"]}
                    onSelect={attach}
                    className="items-start"
                  >
                    <Paperclip className="mt-0.5 text-muted-foreground" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span>Attach files…</span>
                      <span className="text-xs text-muted-foreground">Images, PDFs or text.</span>
                    </span>
                  </CommandItem>
                  {offersIssues && (
                    <CommandItem
                      value="add an issue"
                      keywords={["Add an issue", "github gitlab ticket bug"]}
                      onSelect={addIssue}
                      className="items-start"
                    >
                      <CircleDot className="mt-0.5 text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span>Add an issue…</span>
                        <span className="text-xs text-muted-foreground">
                          An open issue of this repository, with its comments.
                        </span>
                      </span>
                    </CommandItem>
                  )}
                  {templates !== undefined && onSaveTemplate !== undefined && (
                    <CommandItem
                      value="save this as a template"
                      keywords={["Save this as a template", "prompt reuse blanks"]}
                      onSelect={() => {
                        picked.current = true
                        setOpen(false)
                        onSaveTemplate()
                      }}
                      className="items-start"
                    >
                      <NotepadText className="mt-0.5 text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span>Save this as a template…</span>
                        <span className="text-xs text-muted-foreground">
                          What you wrote, to use again.
                        </span>
                      </span>
                    </CommandItem>
                  )}
                  {presets?.length === 0 && (
                    <CommandItem
                      value="create a preset"
                      keywords={["Create a preset", "skills mcp servers instructions"]}
                      onSelect={() => {
                        setOpen(false)
                        openSettings("presets")
                      }}
                      className="items-start"
                    >
                      <Shapes className="mt-0.5 text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span>Create a preset…</span>
                        <span className="text-xs text-muted-foreground">
                          Skills, MCP servers and instructions for one kind of work.
                        </span>
                      </span>
                    </CommandItem>
                  )}
                </CommandGroup>
                {presets !== undefined && presets.length > 0 && (
                  <>
                    <CommandSeparator />
                    <CommandGroup heading="Presets">
                      {presets.map((preset) => (
                        <CommandItem
                          key={preset.id}
                          value={`preset ${preset.id}`}
                          keywords={[preset.name, "preset", preset.description]}
                          onSelect={() => {
                            picked.current = true
                            setOpen(false)
                            onPreset?.(preset)
                          }}
                          className="items-start"
                        >
                          <PresetIcon name={preset.icon} className="mt-0.5 text-muted-foreground" />
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate">{preset.name}</span>
                            <span className="line-clamp-2 text-xs text-muted-foreground">
                              {preset.description === ""
                                ? presetContents(preset)
                                : preset.description}
                            </span>
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </>
                )}
                {templates !== undefined && templates.length > 0 && (
                  <>
                    <CommandSeparator />
                    <CommandGroup heading="Templates">
                      {templates.map((template) => (
                        <CommandItem
                          key={template.id}
                          value={`template ${template.id}`}
                          keywords={[template.name, template.text]}
                          onSelect={() => {
                            picked.current = true
                            setOpen(false)
                            onTemplate(template)
                          }}
                          className="items-start"
                        >
                          <NotepadText className="mt-0.5 text-muted-foreground" />
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate">{template.name}</span>
                            <TemplateText text={template.text} className="line-clamp-2 text-xs" />
                          </span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </>
                )}
                <CommandSeparator />
                {AsyncResult.match(result, {
                  onInitial: () => (
                    <div className="flex flex-col gap-2 p-3" aria-busy="true">
                      <Skeleton className="h-8 w-full" />
                      <Skeleton className="h-8 w-full" />
                    </div>
                  ),
                  onFailure: ({ cause }) => (
                    <InlineError className="px-2.5 py-2 text-2sm">
                      Could not load them: {describeCause(cause)}
                    </InlineError>
                  ),
                  onSuccess: ({ value }) => (
                    <Entries
                      skills={usableSkills(value.skills)}
                      servers={usableServers(value.mcpServers)}
                      onPick={pick}
                    />
                  ),
                })}
              </CommandList>
            </div>
          </Command>
          <div className={MENU_FOOTER}>
            <button
              type="button"
              onClick={manage}
              className="flex h-8 w-full shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-left text-2sm text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Settings2 className="size-4 shrink-0" aria-hidden="true" />
              Manage MCP servers and skills…
            </button>
          </div>
        </PopoverContent>
      </Popover>
      <IssuePicker
        projectId={projectId}
        open={pickingIssue}
        onOpenChange={setPickingIssue}
        onPick={(text, label) => onInsert({ kind: "block", text, label })}
      />
    </>
  )
}

function Entries({
  skills,
  servers,
  onPick,
}: {
  readonly skills: ReadonlyArray<Skill>
  readonly servers: ReadonlyArray<McpServer>
  readonly onPick: (insertion: PromptInsertion) => void
}) {
  if (skills.length === 0 && servers.length === 0) {
    return (
      <p className="px-2.5 py-2 text-2sm text-muted-foreground">No skills or MCP servers yet.</p>
    )
  }
  return (
    <>
      <CommandEmpty>Nothing matches.</CommandEmpty>
      {skills.length > 0 && (
        <CommandGroup heading="Skills">
          {skills.map((skill) => (
            <CommandItem
              key={`${skill.source}:${skill.location}:${skill.name}`}
              value={`skill ${skill.source} ${skill.location} ${skill.invocation}`}
              keywords={[skill.name, skill.invocation, skill.description]}
              onSelect={() => onPick({ kind: "skill", invocation: `$${skill.name}` })}
              title={skill.description}
              className="items-start"
            >
              <Sparkles className="mt-0.5 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate">{skill.name}</span>
                  <Origin source={skill.source} />
                </span>
                {skill.description !== "" && (
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {skill.description}
                  </span>
                )}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {skills.length > 0 && servers.length > 0 && <CommandSeparator />}
      {servers.length > 0 && (
        <CommandGroup heading="MCP servers">
          {servers.map((server) => (
            <CommandItem
              key={`${server.source}:${server.name}`}
              value={`mcp ${server.source} ${server.name}`}
              keywords={[server.name, describeTransport(server.transport)]}
              onSelect={() => onPick({ kind: "mcp", server: server.name })}
              title={`Mention ${mcpMention(server.name)}`}
              className="items-start"
            >
              <McpBrandIcon
                name={server.name}
                transport={server.transport}
                className="mt-0.5"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate">{server.name}</span>
                  <Origin source={server.source} />
                </span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {describeTransport(server.transport)}
                </span>
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  )
}

function Origin({ source }: { readonly source: Skill["source"] | McpServer["source"] }) {
  if (source !== "project") return null
  return (
    <Badge variant="secondary" className={cn(TAG, "shrink-0 px-1 text-xs")}>
      repository
    </Badge>
  )
}
