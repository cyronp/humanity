import { cn } from "cn"
import {
  Blocks,
  FileCode,
  FolderCog,
  GitCommitHorizontal,
  FolderGit2,
  Globe,
  HardDrive,
  Info,
  MessageSquare,
  Plug,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquareTerminal,
  Wrench,
} from "lucide-react"
import { type ComponentType, Fragment, type RefObject, useEffect, useRef, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { McpIcon } from "@/features/extensions/McpIcon"
import { AboutSettings } from "./AboutSettings.tsx"
import { DataSettings } from "./DataSettings.tsx"
import { ChatSettings } from "./ChatSettings.tsx"
import { McpSettings, SkillSettings } from "./ExtensionsSettings.tsx"
import { GeneralSettings } from "./GeneralSettings.tsx"
import { ProjectsSettings } from "./ProjectsSettings.tsx"
import { ProvidersSettings } from "./ProvidersSettings.tsx"
import { RepositoriesSettings } from "./RepositoriesSettings.tsx"
import { CommitsSettings } from "./CommitsSettings.tsx"
import { EditorSettings } from "./EditorSettings.tsx"
import { TerminalSettings } from "./TerminalSettings.tsx"
import { BrowserSettings } from "./BrowserSettings.tsx"
import { ToolsSettings } from "./ToolsSettings.tsx"
import {
  closeSettings,
  matchSections,
  openSettings,
  SECTION_GROUPS,
  SECTION_INFO,
  type SettingsSection,
  useSettings,
} from "./settings.ts"
import { UpdatesSettings } from "./UpdatesSettings.tsx"

const SECTION_VIEWS: Record<
  SettingsSection,
  {
    readonly icon: ComponentType<{ readonly className?: string; readonly "aria-hidden"?: "true" }>
    readonly View: ComponentType
  }
> = {
  general: { icon: SlidersHorizontal, View: GeneralSettings },
  chat: { icon: MessageSquare, View: ChatSettings },
  editor: { icon: FileCode, View: EditorSettings },
  terminal: { icon: SquareTerminal, View: TerminalSettings },
  browser: { icon: Globe, View: BrowserSettings },
  providers: { icon: Plug, View: ProvidersSettings },
  tools: { icon: Wrench, View: ToolsSettings },
  repositories: { icon: FolderGit2, View: RepositoriesSettings },
  commits: { icon: GitCommitHorizontal, View: CommitsSettings },
  projects: { icon: FolderCog, View: ProjectsSettings },
  mcp: { icon: McpIcon, View: McpSettings },
  skills: { icon: Blocks, View: SkillSettings },
  data: { icon: HardDrive, View: DataSettings },
  updates: { icon: RefreshCw, View: UpdatesSettings },
  about: { icon: Info, View: AboutSettings },
}

export function SettingsDialog() {
  const { open, section, focus } = useSettings()
  const [query, setQuery] = useState("")
  const { View } = SECTION_VIEWS[section]
  const searchRef = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useSettingFocus(content, open ? focus : undefined)

  const close = () => {
    closeSettings()
    setQuery("")
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(50rem,var(--dialog-max-height))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(80rem,calc(100%-2rem))]"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onEscapeKeyDown={(event) => {
          if (query === "") return
          event.preventDefault()
          setQuery("")
        }}
        onKeyDown={(event) => {
          if (event.key !== "/" || isTyping(event.target)) return
          event.preventDefault()
          searchRef.current?.focus()
        }}
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">Humanity's settings.</DialogDescription>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 items-center gap-3 border-b p-3 md:w-60 md:flex-col md:items-stretch md:gap-2 md:overflow-y-auto md:border-r md:border-b-0"
          >
            <InputGroup className="hidden md:flex">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                aria-label="Search settings"
              />
              {query === "" && (
                <InputGroupAddon align="inline-end">
                  <Kbd>/</Kbd>
                </InputGroupAddon>
              )}
            </InputGroup>
            <SectionList query={query} current={section} />
          </nav>

          <div ref={content} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <View />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SectionList({
  query,
  current,
}: {
  readonly query: string
  readonly current: SettingsSection
}) {
  const matched = matchSections(query)
  const groups = SECTION_GROUPS.map(({ label, sections }) => ({
    label,
    sections: sections.filter((id) => matched.includes(id)),
  })).filter((group) => group.sections.length > 0)
  if (groups.length === 0) {
    return <p className="min-w-0 flex-1 px-2 text-2sm text-muted-foreground">No settings match.</p>
  }
  return (
    <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto md:flex-none md:flex-col md:overflow-visible">
      {groups.map(({ label, sections }, index) => (
        <Fragment key={sections[0]}>
          {index > 0 && (
            <li role="none" className="flex shrink-0 items-center px-1 md:hidden">
              <Separator orientation="vertical" className="h-5" />
            </li>
          )}
          {index > 0 && label === undefined && <li role="none" className="hidden h-3 md:block" />}
          {label !== undefined && (
            <li
              role="none"
              className="hidden px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground md:block"
            >
              {label}
            </li>
          )}
          {sections.map((id) => {
            const { icon: Icon } = SECTION_VIEWS[id]
            const active = id === current
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => openSettings(id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                    active && "bg-selected font-medium text-foreground hover:bg-selected",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {SECTION_INFO[id].label}
                </button>
              </li>
            )
          })}
        </Fragment>
      ))}
    </ul>
  )
}

const isTyping = (target: EventTarget): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const FOCUS_ATTEMPTS = 40
const HIGHLIGHT_MS = 1600

function useSettingFocus(
  content: RefObject<HTMLDivElement | null>,
  focus: { readonly label: string; readonly nonce: number } | undefined,
) {
  useEffect(() => {
    if (focus === undefined) return
    let frame = 0
    let attempts = 0
    let timer: number | undefined
    const find = () => {
      const row = [
        ...(content.current?.querySelectorAll<HTMLElement>("[data-setting]") ?? []),
      ].find((element) => element.dataset.setting === focus.label)
      if (row === undefined) {
        attempts += 1
        if (attempts < FOCUS_ATTEMPTS) frame = requestAnimationFrame(find)
        return
      }
      row.scrollIntoView({ block: "center" })
      row.setAttribute("data-highlight", "")
      timer = window.setTimeout(() => row.removeAttribute("data-highlight"), HIGHLIGHT_MS)
    }
    frame = requestAnimationFrame(find)
    return () => {
      cancelAnimationFrame(frame)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [content, focus])
}
