import {
  filterPageIssues,
  issueHeadline,
  PAGE_ISSUE_FILTERS,
  type PageIssue,
  type PageIssueFilter,
  pageIssuesMessage,
  plural,
} from "@humanity/contracts"
import { ChevronRight, CircleAlert } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { InsertBlock } from "@/features/chat/blocks"
import { cn } from "cn"

const FILTER_LABELS: Readonly<Record<PageIssueFilter, string>> = {
  all: "All",
  console: "Console",
  network: "Network",
}

const SMALL_CHECKBOX = "size-3.5 [&_svg]:size-3"

export const issuesSummary = (issues: ReadonlyArray<PageIssue>): string => {
  const consoles = issues.filter((issue) => issue.kind === "console").length
  const requests = issues.length - consoles
  return [
    consoles > 0 ? plural(consoles, "console error") : undefined,
    requests > 0 ? plural(requests, "failed request") : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" · ")
}

function IssueBadge({ issue }: { readonly issue: PageIssue }) {
  if (issue.kind === "console") {
    return (
      <span className="shrink-0 rounded bg-destructive/10 px-1 py-px font-mono text-xs text-destructive">
        console
      </span>
    )
  }
  const server = issue.status !== null && issue.status >= 500
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 py-px font-mono text-xs tabular-nums",
        issue.status === null || server
          ? "bg-destructive/10 text-destructive"
          : "bg-warning/15 text-warning",
      )}
    >
      {issue.status === null ? "failed" : issue.status}
    </span>
  )
}

function IssueDetails({ issue }: { readonly issue: PageIssue }) {
  if (issue.kind === "console") {
    return (
      <div className="flex flex-col gap-1 pb-2 pl-11 pr-3">
        <ScrollArea className="rounded-md bg-muted/60" viewportClassName="max-h-48">
          <pre className="p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground">
            {issue.message}
          </pre>
        </ScrollArea>
        {issue.source !== "" && (
          <span className="truncate font-mono text-xs text-muted-foreground">
            {issue.source}
            {issue.line > 0 ? `:${issue.line}` : ""}
          </span>
        )}
      </div>
    )
  }
  return (
    <dl className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-0.5 pb-2 pl-11 pr-3 text-xs">
      <dt className="text-muted-foreground">Request</dt>
      <dd className="min-w-0 break-all font-mono">
        {issue.method} {issue.url}
      </dd>
      <dt className="text-muted-foreground">Status</dt>
      <dd className="font-mono">
        {issue.status === null ? "No response" : issue.status}
        {issue.errorText === "" ? "" : ` ${issue.errorText}`}
      </dd>
      {issue.durationMs !== null && (
        <>
          <dt className="text-muted-foreground">Time</dt>
          <dd className="font-mono tabular-nums">{Math.round(issue.durationMs)} ms</dd>
        </>
      )}
    </dl>
  )
}

export function IssuesDrawer({
  url,
  issues,
  onAdd,
  onClear,
}: {
  readonly url: string
  readonly issues: ReadonlyArray<PageIssue>
  readonly onAdd: InsertBlock | undefined
  readonly onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<PageIssueFilter>("all")
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const shown = filterPageIssues(issues, filter)
  const chosen = issues.filter((issue) => selected.has(issue.id))
  const allShownChosen = shown.length > 0 && shown.every((issue) => selected.has(issue.id))
  const toggle = (set: ReadonlySet<number>, id: number) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }
  const add = (picked: ReadonlyArray<PageIssue>) => {
    onAdd?.(pageIssuesMessage(url, picked), {
      kind: "page",
      title: "Page errors",
      detail: plural(picked.length, "error"),
    })
    setSelected(new Set())
  }
  const clear = () => {
    onClear()
    setSelected(new Set())
    setExpanded(new Set())
  }

  return (
    <section aria-label="Page errors" className="flex max-h-[45%] shrink-0 flex-col border-b">
      <div className="flex items-center gap-1 pr-1 pl-3 text-2sm">
        <button
          type="button"
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <CircleAlert className="size-3.5 shrink-0 text-destructive" />
          <span className="min-w-0 truncate">
            {open ? issuesSummary(issues) : `${plural(issues.length, "error")} on this page`}
          </span>
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
              open && "rotate-90",
            )}
          />
        </button>
        {onAdd !== undefined && (
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full font-medium"
            onClick={() => add(issues)}
          >
            {open ? "Add all" : "Add to my message"}
          </Button>
        )}
        {open && (
          <Button variant="ghost" size="sm" className="rounded-full" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
      {open && (
        <div className="flex min-h-0 animate-in flex-col duration-150 ease-out fade-in-0">
          <div className="flex items-center gap-2 px-3 py-1.5">
            <Checkbox
              className={SMALL_CHECKBOX}
              aria-label="Select every error shown"
              checked={
                allShownChosen
                  ? true
                  : shown.some((issue) => selected.has(issue.id))
                    ? "indeterminate"
                    : false
              }
              onCheckedChange={() =>
                setSelected((current) => {
                  const next = new Set(current)
                  for (const issue of shown) {
                    if (allShownChosen) next.delete(issue.id)
                    else next.add(issue.id)
                  }
                  return next
                })
              }
            />
            <ToggleGroup
              type="single"
              value={filter}
              onValueChange={(value) => {
                if (value !== "") setFilter(value as PageIssueFilter)
              }}
            >
              {PAGE_ISSUE_FILTERS.map((each) => (
                <ToggleGroupItem key={each} value={each} size="sm" className="text-xs">
                  {FILTER_LABELS[each]}
                  <span className="tabular-nums text-muted-foreground">
                    {filterPageIssues(issues, each).length}
                  </span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {onAdd !== undefined && (
              <Button
                size="xs"
                className="ml-auto"
                disabled={chosen.length === 0}
                onClick={() => add(chosen)}
              >
                Add picked{chosen.length > 0 ? ` (${chosen.length})` : ""}
              </Button>
            )}
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <ul className="pb-1">
              {shown.length === 0 && (
                <li className="px-3 py-3 text-xs text-muted-foreground">Nothing of this kind.</li>
              )}
              {shown.map((issue) => {
                const isOpen = expanded.has(issue.id)
                return (
                  <li key={issue.id} className="text-xs">
                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <Checkbox
                        className={SMALL_CHECKBOX}
                        aria-label={`Select ${issueHeadline(issue)}`}
                        checked={selected.has(issue.id)}
                        onCheckedChange={() => setSelected((current) => toggle(current, issue.id))}
                      />
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        aria-expanded={isOpen}
                        onClick={() => setExpanded((current) => toggle(current, issue.id))}
                      >
                        <ChevronRight
                          className={cn(
                            "size-3 shrink-0 text-muted-foreground transition-transform duration-200",
                            isOpen && "rotate-90",
                          )}
                        />
                        <IssueBadge issue={issue} />
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">
                          {issue.kind === "console"
                            ? issueHeadline(issue)
                            : `${issue.method} ${issue.url}`}
                        </span>
                        <time
                          dateTime={issue.at}
                          className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
                        >
                          {new Date(issue.at).toLocaleTimeString([], { hour12: false })}
                        </time>
                      </button>
                    </div>
                    {isOpen && (
                      <div className="animate-in duration-150 ease-out fade-in-0">
                        <IssueDetails issue={issue} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        </div>
      )}
    </section>
  )
}
