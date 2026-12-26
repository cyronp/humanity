import type { AgentProvider, Project, SessionStatus } from "@humanity/contracts"
import { ListFilter } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { PROVIDER_IDS, PROVIDERS, ProviderIcon } from "@/features/providers/ProviderIcon"
import { useUiPreferences } from "@/lib/uiPreferences"
import {
  DEFAULT_THREAD_FILTER,
  isDefaultFilter,
  isGrouping,
  STATUS_OPTIONS,
  type ThreadFilter,
} from "./threadFilter.ts"

const toggle = <A,>(items: ReadonlyArray<A>, item: A, on: boolean): ReadonlyArray<A> =>
  on ? [...items.filter((candidate) => candidate !== item), item] : items.filter((x) => x !== item)

export function ThreadFilterMenu({
  filter,
  onChange,
  projects,
  oneProject = false,
}: {
  readonly filter: ThreadFilter
  readonly onChange: (filter: ThreadFilter) => void
  readonly projects: ReadonlyArray<Project>
  readonly oneProject?: boolean
}) {
  const narrowed = !isDefaultFilter(filter)
  const [{ threadRows }, changePreferences] = useUiPreferences()
  const keepOpen = (event: Event) => event.preventDefault()
  const projectSummary =
    filter.projectIds.length === 0 ? "All" : `${filter.projectIds.length} selected`
  const providerSummary =
    filter.providers.length === 0 ? "All" : `${filter.providers.length} selected`
  const statusSummary = `${filter.statuses.length} of ${STATUS_OPTIONS.length}`

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="muted"
              size="icon-sm"
              className="relative shrink-0 hover:bg-sidebar-accent"
              aria-label={narrowed ? "Filter threads (filters on)" : "Filter threads"}
            >
              <ListFilter />
              {narrowed && (
                <span className="absolute top-1 right-1 size-1.5 rounded-full bg-foreground" />
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Filter, sort and display</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          {!oneProject && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <span className="flex-1">Projects</span>
                <span className="text-xs text-muted-foreground">{projectSummary}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56 **:data-[slot=scroll-area-viewport]:max-h-80">
                <DropdownMenuCheckboxItem
                  checked={filter.projectIds.length === 0}
                  onSelect={keepOpen}
                  onCheckedChange={() => onChange({ ...filter, projectIds: [] })}
                >
                  All projects
                </DropdownMenuCheckboxItem>
                {projects.length > 0 && <DropdownMenuSeparator />}
                {projects.map((project) => (
                  <DropdownMenuCheckboxItem
                    key={project.id}
                    checked={filter.projectIds.includes(project.id)}
                    onSelect={keepOpen}
                    onCheckedChange={(on) =>
                      onChange({ ...filter, projectIds: toggle(filter.projectIds, project.id, on) })
                    }
                  >
                    <ProjectIcon project={project} className="size-4" />
                    <span className="truncate">{project.name}</span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <span className="flex-1">Providers</span>
              <span className="text-xs text-muted-foreground">{providerSummary}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              <DropdownMenuCheckboxItem
                checked={filter.providers.length === 0}
                onSelect={keepOpen}
                onCheckedChange={() => onChange({ ...filter, providers: [] })}
              >
                All providers
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              {PROVIDER_IDS.map((provider) => (
                <DropdownMenuCheckboxItem
                  key={provider}
                  checked={filter.providers.includes(provider)}
                  onSelect={keepOpen}
                  onCheckedChange={(on) =>
                    onChange({
                      ...filter,
                      providers: toggle<AgentProvider>(filter.providers, provider, on),
                    })
                  }
                >
                  <ProviderIcon provider={provider} className="size-4" />
                  <span className="truncate">{PROVIDERS[provider].name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <span className="flex-1">State</span>
              <span className="text-xs text-muted-foreground">{statusSummary}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              {STATUS_OPTIONS.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option.value}
                  checked={filter.statuses.includes(option.value)}
                  onSelect={keepOpen}
                  onCheckedChange={(on) =>
                    onChange({
                      ...filter,
                      statuses: toggle<SessionStatus>(filter.statuses, option.value, on),
                    })
                  }
                >
                  {option.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Last activity</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={filter.order}
            onValueChange={(order) =>
              onChange({ ...filter, order: order === "oldest" ? "oldest" : "newest" })
            }
          >
            <DropdownMenuRadioItem value="newest">Newest first</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="oldest">Oldest first</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Group by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={filter.groupBy}
            onValueChange={(groupBy) => isGrouping(groupBy) && onChange({ ...filter, groupBy })}
          >
            <DropdownMenuRadioItem value="attention">What needs you</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="project">Project</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="status">State</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="none">Nothing</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show threads</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={threadRows}
            onValueChange={(rows) =>
              changePreferences({ threadRows: rows === "minimal" ? "minimal" : "full" })
            }
          >
            <DropdownMenuRadioItem value="full">Default</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="minimal">Minimal</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {narrowed && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange(DEFAULT_THREAD_FILTER)}>
              Reset filters
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
