import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { GITLAB_DEFAULT_HOST, type Project } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronRight, Folder, Monitor, Search } from "lucide-react"
import { type ComponentType, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { reposAtom } from "@/features/github/atoms"
import { isConnected } from "@/features/github/connection"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { addableGitLabRepos, addableRepos, typedChoice } from "@/features/github/repoInput"
import { useGitHubConnection } from "@/features/github/useGitHubConnection"
import { gitlabReposAtom } from "@/features/gitlab/atoms"
import { isGitLabConnected } from "@/features/gitlab/connection"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
import { useGitLabConnection } from "@/features/gitlab/useGitLabConnection"
import { folderQueryAtom, foldersAtom, recentFoldersAtom } from "@/features/projects/atoms"
import { formatTimeAgo, useNow } from "@/lib/elapsed"
import { describeCause } from "@/lib/errors"
import { usePollWhile } from "@/lib/usePollWhile"
import { ConnectService } from "./ConnectService.tsx"
import {
  clonePick,
  computerRows,
  folderSearch,
  isRepositoryUrl,
  type Pick,
  type Place,
  type Row,
} from "./picks.ts"

const PLACES: ReadonlyArray<{
  readonly id: Place
  readonly name: string
  readonly Icon: ComponentType<{ className?: string }>
}> = [
  { id: "computer", name: "This computer", Icon: Monitor },
  { id: "github", name: "GitHub", Icon: GitHubIcon },
  { id: "gitlab", name: "GitLab", Icon: GitLabIcon },
]

const PLACE_ICONS = { computer: Monitor, github: GitHubIcon, gitlab: GitLabIcon } as const

interface ListProps {
  readonly text: string
  readonly onText: (text: string) => void
  readonly projects: ReadonlyArray<Project>
  readonly picks: ReadonlyArray<Pick>
  readonly onToggle: (pick: Pick) => void
}

export function ProjectsStep({ projects, picks, onToggle }: Omit<ListProps, "text" | "onText">) {
  const [place, setPlace] = useState<Place>("computer")
  const [text, setText] = useState("")
  const list = { text, onText: setText, projects, picks, onToggle }
  return (
    <>
      <div
        role="group"
        aria-label="Where the project is"
        className="flex flex-wrap gap-0.5 px-1 pt-1 pb-1.5"
      >
        {PLACES.map(({ id, name, Icon }) => (
          <Button
            key={id}
            variant="muted"
            size="sm"
            aria-pressed={place === id}
            className="gap-1.5 rounded-xl aria-pressed:bg-foreground/10 aria-pressed:text-foreground"
            onClick={() => {
              setPlace(id)
              setText("")
            }}
          >
            <Icon className="size-3.5" />
            {name}
          </Button>
        ))}
      </div>
      <div className="well overflow-hidden smooth-16">
        {place === "computer" && <ComputerPlace {...list} />}
        {place === "github" && <GitHubPlace {...list} />}
        {place === "gitlab" && <GitLabPlace {...list} />}
      </div>
    </>
  )
}

function ComputerPlace(props: ListProps) {
  const { text, projects } = props
  const recentResult = useAtomValue(recentFoldersAtom)
  const recent = AsyncResult.isSuccess(recentResult) ? recentResult.value : []
  const query = folderSearch(text, !AsyncResult.isInitial(recentResult) && recent.length === 0)
  const { folder, prefix } = query ?? {}
  const setQuery = useAtomSet(folderQueryAtom)
  useEffect(() => {
    setQuery(folder === undefined || prefix === undefined ? undefined : { folder, prefix })
  }, [setQuery, folder, prefix])
  const result = useAtomValue(foldersAtom)
  const matches = AsyncResult.isSuccess(result) ? result.value : undefined
  const listed = matches !== undefined && matches.query.folder === folder ? matches : undefined
  const settled =
    query === undefined ||
    AsyncResult.isFailure(result) ||
    (listed !== undefined && listed.query.prefix === prefix && !result.waiting)

  const url = isRepositoryUrl(text) ? typedChoice(text, [], projects) : undefined
  const rows: ReadonlyArray<Row> =
    url?.kind === "clone"
      ? [
          {
            kind: "pick",
            pick: clonePick({ provider: "github", fullName: url.fullName }, "Clone from GitHub"),
          },
        ]
      : computerRows(text, recent, query, listed?.entries ?? [])

  return (
    <PickList
      {...props}
      place="computer"
      rows={rows}
      loading={AsyncResult.isInitial(recentResult) || !settled}
      placeholder="Find a folder, or paste its path"
      empty={
        isRepositoryUrl(text)
          ? "Open the GitHub or GitLab tab to clone from a link."
          : "No folder matches. Paste its full path."
      }
    />
  )
}

function GitHubPlace(props: ListProps) {
  const { result, refresh, refreshing, saveToken } = useGitHubConnection()
  const connection = AsyncResult.isSuccess(result) ? result.value : undefined
  const poll = useCallback(() => void refresh(), [refresh])
  usePollWhile(connection?.source === null, poll, refreshing)
  if (AsyncResult.isInitial(result)) return <Loading />
  if (connection === undefined || !isConnected(connection)) {
    return (
      <ConnectService
        name="GitHub"
        placeholder="github_pat_…"
        problem={
          AsyncResult.isFailure(result)
            ? describeCause(result.cause)
            : (connection?.problem ?? null)
        }
        onSave={saveToken}
      />
    )
  }
  return <GitHubRepos {...props} />
}

function GitHubRepos(props: ListProps) {
  const { text, projects } = props
  const result = useAtomValue(reposAtom)
  const repos = AsyncResult.isSuccess(result) ? result.value : []
  const typed = typedChoice(text, repos, projects)
  const listed = addableRepos(repos, projects).map((repo) =>
    clonePick(
      { provider: "github", fullName: repo.fullName },
      repo.private ? "Private" : "Public",
      repo.updatedAt,
    ),
  )
  return (
    <PickList
      {...props}
      place="github"
      rows={repositoryRows(
        text,
        listed,
        typed?.kind === "clone"
          ? clonePick({ provider: "github", fullName: typed.fullName }, "Clone from GitHub")
          : undefined,
      )}
      loading={AsyncResult.isInitial(result)}
      error={AsyncResult.isFailure(result) ? describeCause(result.cause) : undefined}
      placeholder="Find a repository, or paste its link"
      empty={typed?.kind === "added" ? ALREADY_ADDED : NO_REPOSITORY}
    />
  )
}

function GitLabPlace(props: ListProps) {
  const { result, refresh, refreshing, saveToken } = useGitLabConnection()
  const connection = AsyncResult.isSuccess(result) ? result.value : undefined
  const poll = useCallback(() => void refresh(), [refresh])
  usePollWhile(connection?.source === null, poll, refreshing)
  if (AsyncResult.isInitial(result)) return <Loading />
  if (connection === undefined || !isGitLabConnected(connection)) {
    return (
      <ConnectService
        name="GitLab"
        placeholder="glpat-…"
        problem={
          AsyncResult.isFailure(result)
            ? describeCause(result.cause)
            : (connection?.problem ?? null)
        }
        onSave={(token) => saveToken(token, connection?.host ?? GITLAB_DEFAULT_HOST)}
      />
    )
  }
  return <GitLabRepos {...props} host={connection.host} />
}

function GitLabRepos({ host, ...props }: ListProps & { readonly host: string }) {
  const { text, projects } = props
  const result = useAtomValue(gitlabReposAtom)
  const repos = AsyncResult.isSuccess(result) ? result.value : []
  const typed = typedChoice(text, [], projects, { host, repos })
  const listed = addableGitLabRepos(repos, projects, host).map((repo) =>
    clonePick(
      { provider: "gitlab", fullPath: repo.fullPath },
      repo.private ? "Private" : "Public",
      repo.updatedAt,
    ),
  )
  return (
    <PickList
      {...props}
      place="gitlab"
      rows={repositoryRows(
        text,
        listed,
        typed?.kind === "cloneGitLab"
          ? clonePick({ provider: "gitlab", fullPath: typed.fullPath }, "Clone from GitLab")
          : undefined,
      )}
      loading={AsyncResult.isInitial(result)}
      error={AsyncResult.isFailure(result) ? describeCause(result.cause) : undefined}
      placeholder="Find a repository, or paste its link"
      empty={typed?.kind === "added" ? ALREADY_ADDED : NO_REPOSITORY}
    />
  )
}

const ALREADY_ADDED = "This repository is already one of your projects."
const NO_REPOSITORY = "No repository matches. Paste its link."

const repositoryRows = (
  text: string,
  listed: ReadonlyArray<Pick>,
  typed: Pick | undefined,
): ReadonlyArray<Row> => {
  const needle = text.trim().toLowerCase()
  const found = listed.filter(({ name }) => name.toLowerCase().includes(needle))
  const linked = isRepositoryUrl(text)
    ? listed.filter(({ name }) => needle.replace(/(?:\.git)?\/?$/, "").endsWith(name.toLowerCase()))
    : []
  return [...(typed === undefined ? [] : [typed]), ...found, ...linked].map((pick) => ({
    kind: "pick",
    pick,
  }))
}

function PickList({
  place,
  rows,
  loading,
  error,
  placeholder,
  empty,
  text,
  onText,
  picks,
  onToggle,
}: ListProps & {
  readonly place: Place
  readonly rows: ReadonlyArray<Row>
  readonly loading: boolean
  readonly error?: string | undefined
  readonly placeholder: string
  readonly empty: string
}) {
  const list = useRef<HTMLUListElement>(null)
  const now = useNow(60_000)
  const shown = new Set(rows.flatMap((row) => (row.kind === "pick" ? [row.pick.key] : [])))
  const chosenElsewhere =
    text.trim() === ""
      ? picks
          .filter((pick) => pick.place === place && !shown.has(pick.key))
          .map((pick): Row => ({ kind: "pick", pick }))
      : []
  const all = [...chosenElsewhere, ...rows]

  return (
    <>
      <div className="flex items-center gap-2 border-b border-border/60 pr-1 pl-3.5">
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || text.trim() === "") return
            event.preventDefault()
            list.current?.querySelector("button")?.click()
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          className="h-10 min-w-0 flex-1 bg-transparent text-2sm outline-none placeholder:text-muted-foreground"
        />
        {loading && <Spinner className="mr-2.5 size-3.5 text-muted-foreground" />}
      </div>
      {error !== undefined ? (
        <InlineError className="px-3.5 py-3">{error}</InlineError>
      ) : all.length === 0 ? (
        <p className="px-3.5 py-3 text-2sm text-muted-foreground">{loading ? "Looking…" : empty}</p>
      ) : (
        <ScrollArea viewportClassName="max-h-[min(18.5rem,40svh)]">
          <ul ref={list} aria-label="Projects to pick" className="flex flex-col gap-px p-1">
            {all.map((row) =>
              row.kind === "folder" ? (
                <PickRow
                  key={`folder:${row.path}`}
                  icon={<Folder className="size-4" />}
                  name={row.name}
                  end={<ChevronRight className="size-4 text-muted-foreground" />}
                  onClick={() => onText(row.path)}
                />
              ) : (
                <PickRow
                  key={row.pick.key}
                  icon={<PlaceIcon place={row.pick.place} />}
                  name={row.pick.name}
                  note={row.pick.note}
                  picked={picks.some(({ key }) => key === row.pick.key)}
                  end={
                    row.pick.usedAt !== undefined && (
                      <time
                        dateTime={row.pick.usedAt}
                        className="text-xs text-muted-foreground tabular-nums"
                      >
                        {formatTimeAgo(row.pick.usedAt, now)}
                      </time>
                    )
                  }
                  onClick={() => onToggle(row.pick)}
                />
              ),
            )}
          </ul>
        </ScrollArea>
      )}
    </>
  )
}

function PlaceIcon({ place }: { readonly place: Place }) {
  const Icon = PLACE_ICONS[place]
  return <Icon className="size-4" />
}

function PickRow({
  icon,
  name,
  note,
  picked,
  end,
  onClick,
}: {
  readonly icon: ReactNode
  readonly name: string
  readonly note?: string
  readonly picked?: boolean
  readonly end: ReactNode
  readonly onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={picked}
        onClick={onClick}
        className={cn(
          "flex min-h-12 w-full items-center gap-3 px-2.5 text-left outline-none smooth-12 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
          picked === true && "bg-muted",
        )}
      >
        <span className="shrink-0 text-muted-foreground">{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{name}</span>
          {note !== undefined && (
            <span className="truncate text-xs text-muted-foreground">{note}</span>
          )}
        </span>
        {end}
        {picked === true && <Check className="size-4 shrink-0" aria-hidden="true" />}
      </button>
    </li>
  )
}

function Loading() {
  return (
    <p className="flex min-h-11 items-center gap-2 px-3.5 text-2sm text-muted-foreground">
      <Spinner className="size-3.5" />
      Checking…
    </p>
  )
}
