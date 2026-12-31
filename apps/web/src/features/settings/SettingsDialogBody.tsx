import { cn } from "cn"
import {
  Blocks,
  Brain,
  ChartColumn,
  FileCode,
  FolderCog,
  GitCommitHorizontal,
  FolderGit2,
  Globe,
  HardDrive,
  Info,
  MessageSquare,
  Mic,
  NotepadText,
  Plug,
  RefreshCw,
  ScrollText,
  Search,
  SlidersHorizontal,
  SquareTerminal,
  Target,
  Workflow,
  Wrench,
} from "lucide-react"
import {
  type ComponentType,
  Fragment,
  lazy,
  Suspense,
  type RefObject,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useHiddenSections } from "@/features/workflow/useWorkflow"
import { McpIcon } from "@/features/extensions/McpIcon"
import { showDecisionsOf } from "@/features/decisions/decisions"
import {
  closeSettings,
  matchSections,
  matchSettings,
  openSettings,
  SECTION_GROUPS,
  SECTION_INFO,
  SETTINGS_SECTIONS,
  type SettingsSection,
  useSettings,
} from "./settings.ts"
import { SettingsHeader, SettingsScroll } from "./SettingsLayout.tsx"
import { ResultsContext, SettingsPages } from "./SettingsResults.tsx"
import { slideSelection } from "@/lib/slideSelection"
import { glideIntoView } from "@/lib/motion"

const UsageSettings = lazy(() =>
  import("./UsageSettings.tsx").then((module) => ({ default: module.UsageSettings })),
)
const TemplateSettings = lazy(() =>
  import("@/features/library/TemplateSettings").then((module) => ({
    default: module.TemplateSettings,
  })),
)
const MemorySettings = lazy(() =>
  import("@/features/memory/MemorySettings").then((module) => ({
    default: module.MemorySettings,
  })),
)
const OutcomesSettings = lazy(() =>
  import("@/features/outcomes/OutcomesSettings").then((module) => ({
    default: module.OutcomesSettings,
  })),
)
const AboutSettings = lazy(() =>
  import("./AboutSettings.tsx").then((module) => ({ default: module.AboutSettings })),
)
const DecisionsSettings = lazy(() =>
  import("./DecisionsSettings.tsx").then((module) => ({ default: module.DecisionsSettings })),
)
const DataSettings = lazy(() =>
  import("./DataSettings.tsx").then((module) => ({ default: module.DataSettings })),
)
const ChatSettings = lazy(() =>
  import("./ChatSettings.tsx").then((module) => ({ default: module.ChatSettings })),
)
const VoiceSettings = lazy(() =>
  import("./VoiceSettings.tsx").then((module) => ({ default: module.VoiceSettings })),
)
const McpSettings = lazy(() =>
  import("./ExtensionsSettings.tsx").then((module) => ({ default: module.McpSettings })),
)
const SkillSettings = lazy(() =>
  import("./ExtensionsSettings.tsx").then((module) => ({ default: module.SkillSettings })),
)
const GeneralSettings = lazy(() =>
  import("./GeneralSettings.tsx").then((module) => ({ default: module.GeneralSettings })),
)
const ProjectsSettings = lazy(() =>
  import("./ProjectsSettings.tsx").then((module) => ({ default: module.ProjectsSettings })),
)
const ProvidersSettings = lazy(() =>
  import("./ProvidersSettings.tsx").then((module) => ({ default: module.ProvidersSettings })),
)
const RepositoriesSettings = lazy(() =>
  import("./RepositoriesSettings.tsx").then((module) => ({
    default: module.RepositoriesSettings,
  })),
)
const CommitsSettings = lazy(() =>
  import("./CommitsSettings.tsx").then((module) => ({ default: module.CommitsSettings })),
)
const EditorSettings = lazy(() =>
  import("./EditorSettings.tsx").then((module) => ({ default: module.EditorSettings })),
)
const TerminalSettings = lazy(() =>
  import("./TerminalSettings.tsx").then((module) => ({ default: module.TerminalSettings })),
)
const BrowserSettings = lazy(() =>
  import("./BrowserSettings.tsx").then((module) => ({ default: module.BrowserSettings })),
)
const ToolsSettings = lazy(() =>
  import("./ToolsSettings.tsx").then((module) => ({ default: module.ToolsSettings })),
)
const WorkflowSettings = lazy(() =>
  import("./WorkflowSettings.tsx").then((module) => ({ default: module.WorkflowSettings })),
)
const UpdatesSettings = lazy(() =>
  import("./UpdatesSettings.tsx").then((module) => ({ default: module.UpdatesSettings })),
)

const SECTION_VIEWS: Record<
  SettingsSection,
  {
    readonly icon: ComponentType<{ readonly className?: string; readonly "aria-hidden"?: "true" }>
    readonly View: ComponentType
  }
> = {
  usage: { icon: ChartColumn, View: UsageSettings },
  outcomes: { icon: Target, View: OutcomesSettings },
  decisions: { icon: ScrollText, View: DecisionsSettings },
  memory: { icon: Brain, View: MemorySettings },
  general: { icon: SlidersHorizontal, View: GeneralSettings },
  workflow: { icon: Workflow, View: WorkflowSettings },
  chat: { icon: MessageSquare, View: ChatSettings },
  voice: { icon: Mic, View: VoiceSettings },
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
  templates: { icon: NotepadText, View: TemplateSettings },
  data: { icon: HardDrive, View: DataSettings },
  updates: { icon: RefreshCw, View: UpdatesSettings },
  about: { icon: Info, View: AboutSettings },
}

const SECTION_ICONS = Object.fromEntries(
  SETTINGS_SECTIONS.map((section) => [section, SECTION_VIEWS[section].icon]),
) as Record<SettingsSection, (typeof SECTION_VIEWS)[SettingsSection]["icon"]>

export function SettingsDialog() {
  const { open, section: chosen, focus } = useSettings()
  const hidden = useHiddenSections()
  const section = hidden.has(chosen) ? "workflow" : chosen
  const [query, setQuery] = useState("")
  const sought = useDeferredValue(query)
  const { View } = SECTION_VIEWS[section]
  const searchRef = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useSettingFocus(content, open ? focus : undefined)

  const close = () => {
    closeSettings()
    setQuery("")
  }

  const show = (id: SettingsSection) => {
    setQuery("")
    showDecisionsOf({})
    openSettings(id)
  }

  const searching = query.trim() !== "" && sought.trim() !== ""

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(54rem,var(--dialog-max-height))] overflow-visible border-0 bg-transparent p-0 sm:max-w-[min(78rem,calc(100%-2rem))]"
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

        <div className="tray flex min-h-0 min-w-0 flex-1 flex-col gap-1 border p-1 shadow-xl smooth-25 md:flex-row">
          <nav aria-label="Settings sections" className="flex shrink-0 flex-col md:min-h-0 md:w-56">
            <label className="flex h-11 shrink-0 cursor-text items-center gap-2.5 px-3 text-muted-foreground md:h-13.5">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search settings"
                aria-label="Search settings"
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
              />
            </label>
            <SectionList current={searching ? undefined : section} hidden={hidden} onOpen={show} />
          </nav>

          <div
            ref={content}
            className="well settings-fields flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden smooth-20"
          >
            <Suspense fallback={null}>
              {searching ? (
                <SearchResults query={sought} hidden={hidden} onOpen={show} />
              ) : (
                <div
                  key={section}
                  className="contents *:animate-in *:duration-100 *:ease-out *:fade-in-0"
                >
                  <View />
                </div>
              )}
            </Suspense>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SearchResults({
  query,
  hidden,
  onOpen,
}: {
  readonly query: string
  readonly hidden: ReadonlySet<SettingsSection>
  readonly onOpen: (section: SettingsSection) => void
}) {
  const matches = matchSettings(query)
  const found = new Map([...matches].filter(([section]) => !hidden.has(section)))
  const pages = matchSections(query).filter(
    (section) => !found.has(section) && !hidden.has(section),
  )
  return (
    <section
      aria-labelledby="settings-results"
      className="group/results flex min-h-0 flex-1 flex-col"
    >
      <SettingsHeader id="settings-results" title="Results" />
      <SettingsScroll>
        {[...found].map(([section, labels]) => {
          const { View } = SECTION_VIEWS[section]
          return (
            <ResultsContext.Provider
              key={section}
              value={{ page: SECTION_INFO[section].label, labels }}
            >
              <View />
            </ResultsContext.Provider>
          )
        })}
        {pages.length > 0 ? (
          <SettingsPages sections={pages} icons={SECTION_ICONS} onOpen={onOpen} />
        ) : (
          <p
            role="status"
            className="text-2sm text-muted-foreground group-has-[[data-setting-row],[aria-busy=true],[role=alert]]/results:hidden"
          >
            No settings match.
          </p>
        )}
      </SettingsScroll>
    </section>
  )
}

function SectionList({
  current,
  hidden,
  onOpen,
}: {
  readonly current: SettingsSection | undefined
  readonly hidden: ReadonlySet<SettingsSection>
  readonly onOpen: (section: SettingsSection) => void
}) {
  return (
    <ScrollArea
      orientation="both"
      className="min-w-0 md:min-h-0 md:flex-1"
      viewportClassName="pb-1 md:pb-2"
    >
      <ul ref={slideSelection} className="isolate flex gap-1 md:flex-col md:gap-0">
        {SECTION_GROUPS.map(({ label, sections }, index) => (
          <Fragment key={sections[0]}>
            {label !== undefined && (
              <li
                role="none"
                className={cn(
                  "hidden px-3 pb-1 text-xs font-medium text-muted-foreground md:block",
                  index === 0 ? "pt-1" : "pt-3",
                )}
              >
                {label}
              </li>
            )}
            {sections.map((id) => {
              if (hidden.has(id)) return null
              const { icon: Icon } = SECTION_VIEWS[id]
              const active = id === current
              return (
                <li key={id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpen(id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-7.5 w-full items-center gap-2.5 px-3 text-2sm whitespace-nowrap text-muted-foreground transition-colors outline-none smooth-11 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                      active &&
                        "slide-pill text-foreground [--slide-pill:color-mix(in_oklab,var(--foreground)_10%,transparent)] hover:bg-transparent",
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
    </ScrollArea>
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
      glideIntoView(row, "center")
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
