import { useAtomValue } from "@effect/atom-react"
import {
  isNoProject,
  MANUAL_SOURCE,
  type Memory,
  MEMORY_CATEGORY_LABELS,
  type MemoryChange,
  ProjectId,
  PROVIDER_NAMES,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { Ellipsis, FileDown, Pin, Plus } from "lucide-react"
import { type ReactNode, useDeferredValue, useState } from "react"
import { Hint } from "@/components/Hint"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { projectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { KeepCard } from "@/features/keep/KeepCard"
import { EditKept } from "@/features/keep/KeptHere"
import { closeSettings, selectSettingsItem, useSettings } from "@/features/settings/settings"
import { SettingsFrame, SettingsScroll } from "@/features/settings/SettingsLayout"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  changeMemoryAtom,
  EVERY_PROJECT,
  memoriesAtom,
  memoryFilesDialog,
  removeMemoryAtom,
} from "./atoms.ts"
import { groupMemories, matchesMemory, type Rival, rivalsOf } from "./memories.ts"

export function MemorySettings() {
  const { items } = useSettings()
  const projects = useAtomValue(projectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const wanted = items.memory ?? EVERY_PROJECT
  const scope = list.some((project) => project.id === wanted) ? wanted : EVERY_PROJECT
  const projectId = scope === EVERY_PROJECT ? null : ProjectId.make(scope)
  const result = useAtomValue(memoriesAtom(scope))
  const [query, setQuery] = useState("")
  const sought = useDeferredValue(query.trim())
  const [adding, setAdding] = useState(false)

  return (
    <SettingsFrame
      id="settings-memory"
      title="Memory"
      item={
        <span className="ml-auto flex items-center gap-1">
          {projectId !== null && (
            <IconButton
              variant="ghost"
              size="icon-sm"
              className="rounded-full text-muted-foreground"
              label="Export or import Markdown"
              onClick={() => memoryFilesDialog.show({ projectId })}
            >
              <FileDown />
            </IconButton>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
            aria-expanded={adding}
            onClick={() => setAdding(true)}
          >
            <Plus />
            Add
          </Button>
        </span>
      }
    >
      <SettingsScroll>
        <p className="pb-4 text-2sm text-muted-foreground">
          What every new thread knows about your projects.
        </p>
        {adding && (
          <KeepCard
            key={scope}
            request={{ projectId, text: "", source: MANUAL_SOURCE }}
            kinds={projectId === null ? ["rule"] : ["rule", "decision"]}
            onDone={() => setAdding(false)}
            className="mb-4"
          />
        )}
        <div className="flex flex-wrap gap-2 pb-2">
          <Choice
            label="Project"
            value={scope}
            onChange={(next) => selectSettingsItem("memory", next)}
            options={[
              { value: EVERY_PROJECT, label: "Everything" },
              ...list.map((project) => ({ value: project.id as string, label: project.name })),
            ]}
          />
          <Input
            type="search"
            aria-label="Search memory"
            placeholder="Search memory"
            className="min-w-40 flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <AsyncView result={result} errorTitle="Could not read the memory">
          {({ memories, conflicts }) => {
            const shown = memories.filter(
              (memory) => sought === "" || matchesMemory(memory, sought),
            )
            const { suggested, approved, inactive } = groupMemories(shown)
            const nameOf = (memory: Memory) =>
              memory.projectId === null
                ? "Every project"
                : scope === EVERY_PROJECT
                  ? (list.find((project) => project.id === memory.projectId)?.name ??
                    (isNoProject(memory.projectId) ? "No project" : "Removed project"))
                  : undefined
            const rows = (group: ReadonlyArray<Memory>) =>
              group.map((memory) => (
                <MemoryRow
                  key={memory.id}
                  memory={memory}
                  scope={nameOf(memory)}
                  rivals={rivalsOf(memory, memories, conflicts)}
                  replacement={memories.find((each) => each.id === memory.supersededBy)}
                />
              ))
            if (memories.length === 0) {
              return (
                <p className="py-6 text-2sm text-muted-foreground">
                  Nothing kept yet. Use “Keep this” on a message, or add an entry here.
                </p>
              )
            }
            if (shown.length === 0) {
              return <p className="py-6 text-2sm text-muted-foreground">No entry matches.</p>
            }
            return (
              <>
                <MemoryGroup title="Suggested">{rows(suggested)}</MemoryGroup>
                <MemoryGroup title="In use">{rows(approved)}</MemoryGroup>
                <MemoryGroup title="Not in use">{rows(inactive)}</MemoryGroup>
              </>
            )
          }}
        </AsyncView>
      </SettingsScroll>
    </SettingsFrame>
  )
}

function MemoryGroup({
  title,
  children,
}: {
  readonly title: string
  readonly children: ReadonlyArray<ReactNode>
}) {
  if (children.length === 0) return null
  return (
    <section aria-label={title} className="pt-5">
      <h3 className="pb-1 text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="divide-y divide-border/60">{children}</ul>
    </section>
  )
}

function MemoryRow({
  memory,
  scope,
  rivals,
  replacement,
}: {
  readonly memory: Memory
  readonly scope: string | undefined
  readonly rivals: ReadonlyArray<Rival>
  readonly replacement: Memory | undefined
}) {
  const change = useAction(changeMemoryAtom)
  const remove = useAction(removeMemoryAtom)
  const apply = (next: MemoryChange) =>
    change.run({ payload: { id: memory.id, change: next }, reactivityKeys: [keys.memory] })
  const drop = (id: string) => remove.run({ payload: { id }, reactivityKeys: [keys.memory] })
  const [editing, setEditing] = useState(false)
  const pending = change.pending || remove.pending
  const suggested = memory.state === "suggested"
  const error = change.error ?? remove.error
  const details = [
    MEMORY_CATEGORY_LABELS[memory.category],
    scope,
    memory.providers === null
      ? undefined
      : `Only ${memory.providers.map((provider) => PROVIDER_NAMES[provider]).join(", ")}`,
    memory.state === "disabled" ? "Turned off" : undefined,
    new Date(memory.updatedAt).toLocaleDateString(),
  ].filter((part) => part !== undefined)

  if (editing) {
    return (
      <li className="py-2.5">
        <EditKept kept={{ kind: "rule", memory }} onDone={() => setEditing(false)} />
      </li>
    )
  }
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm wrap-anywhere">
            {memory.pinned && (
              <Pin
                role="img"
                aria-label="Pinned"
                className="mr-1.5 inline size-3.5 align-[-0.15em] text-muted-foreground"
              />
            )}
            {memory.statement}
          </p>
          {memory.rationale !== "" && (
            <p className="line-clamp-2 text-2sm text-muted-foreground">{memory.rationale}</p>
          )}
          <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
            <span>{details.join(" · ")}</span>
            <MemorySourceLink memory={memory} />
          </p>
          {replacement !== undefined && (
            <p className="text-xs text-muted-foreground">Replaced by “{replacement.statement}”</p>
          )}
        </div>
        {suggested && (
          <>
            <Button
              size="xs"
              variant="outline"
              disabled={pending}
              onClick={() => void apply({ _tag: "Approve" })}
            >
              Keep
            </Button>
            <Button
              size="xs"
              variant="muted"
              disabled={pending}
              onClick={() => void drop(memory.id)}
            >
              Dismiss
            </Button>
          </>
        )}
        <DropdownMenu>
          <Hint label="More">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`More for “${memory.statement}”`}
                className="text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => setEditing(true)}>Edit</DropdownMenuItem>
            {memory.state === "approved" && (
              <>
                <DropdownMenuItem
                  onSelect={() => void apply({ _tag: "Pin", pinned: !memory.pinned })}
                >
                  {memory.pinned ? "Unpin" : "Pin"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void apply({ _tag: "Disable" })}>
                  Turn off
                </DropdownMenuItem>
              </>
            )}
            {(memory.state === "disabled" || memory.state === "superseded") && (
              <DropdownMenuItem onSelect={() => void apply({ _tag: "Approve" })}>
                Use again
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void drop(memory.id)}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {rivals.map(({ kind, memory: other }) => (
        <div key={other.id} className="flex flex-wrap items-center gap-2 text-2sm">
          <p className="min-w-0 flex-1 basis-56 wrap-anywhere text-warning">
            {kind === "contradiction" ? "Goes against" : "Says the same as"} “{other.statement}”
            {other.source.label !== null && ` (${other.source.label})`}
          </p>
          <Button
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() =>
              void change.run({
                payload: { id: other.id, change: { _tag: "Supersede", by: memory.id } },
                reactivityKeys: [keys.memory],
              })
            }
          >
            Keep this one
          </Button>
        </div>
      ))}
      {error !== undefined && <InlineError>{error}</InlineError>}
    </li>
  )
}

/** Where an entry came from. A thread that is gone leaves only its name. */
export function MemorySourceLink({
  memory: { source },
}: {
  readonly memory: Pick<Memory, "source">
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const navigate = useNavigate()
  const thread = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((session) => session.id === source.sessionId)
    : undefined
  if (thread === undefined) {
    return source.label === null ? null : <span>· From {source.label}</span>
  }
  return (
    <button
      type="button"
      className="min-w-0 truncate rounded-sm text-left outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => {
        closeSettings()
        void navigate({
          to: "/projects/$projectId/sessions/$sessionId",
          params: { projectId: thread.projectId, sessionId: thread.id },
          ...(source.messageId === null ? {} : { search: { message: source.messageId } }),
        })
      }}
    >
      · From {thread.title}
    </button>
  )
}
