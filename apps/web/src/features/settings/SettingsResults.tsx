import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import { type ComponentType, createContext, type ReactNode, useContext } from "react"
import { SECTION_INFO, type SettingsSection } from "./settings.ts"

/** Set while a page shows only the settings a search found, under headings that name the page. */
export interface ResultsScope {
  readonly page: string
  readonly labels: ReadonlySet<string>
}

export const SETTINGS_HEADING = "text-md font-semibold"

export const ResultsContext = createContext<ResultsScope | undefined>(undefined)

export const useResults = (): ResultsScope | undefined => useContext(ResultsContext)

/** Text about a page as a whole, left out of search results. */
export function SettingsNote({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  if (useResults() !== undefined) return null
  return <p className={cn("pb-1.5 text-2sm text-muted-foreground", className)}>{children}</p>
}

export function SettingsPages({
  sections,
  icons,
  onOpen,
}: {
  readonly sections: ReadonlyArray<SettingsSection>
  readonly icons: Record<SettingsSection, ComponentType<{ readonly className?: string }>>
  readonly onOpen: (section: SettingsSection) => void
}) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className={SETTINGS_HEADING}>Pages</h3>
      <ul className="-mx-2 flex flex-col">
        {sections.map((section) => {
          const Icon = icons[section]
          return (
            <li key={section}>
              <button
                type="button"
                onClick={() => onOpen(section)}
                className="flex h-9 w-full items-center gap-2.5 px-2 text-sm transition-colors outline-none smooth-11 hover:bg-foreground/8 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                {SECTION_INFO[section].label}
                <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
