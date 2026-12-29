import { useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  type ArchitectureDecision,
  isNoProject,
  MANUAL_SOURCE,
  type Memory,
  type MemoryCategory,
  ProjectId,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { saveBookmarkAtom } from "@/features/library/atoms"
import {
  changeMemoryAtom,
  EVERY_PROJECT,
  memoriesAtom,
  removeMemoryAtom,
  saveArchitectureDecisionAtom,
  saveMemoryAtom,
} from "@/features/memory/atoms"
import { rivalsOfDraft, statementFrom, titleFrom } from "@/features/memory/memories"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { type KeepRequest, scopeOf } from "./atoms.ts"
import { dayOf, KEEP_LIMITS, type KeepKind } from "./keeping.ts"

const REFRESH = { reactivityKeys: [keys.memory] }

interface MemoryEdit {
  readonly category: MemoryCategory
  readonly statement: string
  readonly rationale: string
  readonly providers: ReadonlyArray<AgentProvider> | null
}

export interface KeepOptions {
  readonly request: KeepRequest
  readonly kinds: ReadonlyArray<KeepKind>
  readonly kind?: KeepKind
  /** The entry to change, or the suggestion to answer. */
  readonly memory?: Memory | undefined
  readonly decision?: ArchitectureDecision | undefined
  /** The older decision this one takes the place of. */
  readonly replaces?: ArchitectureDecision | undefined
  readonly note?: string | undefined
  readonly onDone: () => void
}

/** What the human writes in a keep card, and the calls that save it. */
export const useKeep = ({
  request,
  kinds,
  kind: first,
  memory,
  decision,
  replaces,
  note,
  onDone,
}: KeepOptions) => {
  const suggested = memory?.state === "suggested"
  const [kind, setKind] = useState<KeepKind>(first ?? kinds[0] ?? "rule")
  const [edited, setEdited] = useState<string>()
  const [why, setWhy] = useState(memory?.rationale ?? decision?.rationale ?? note ?? "")
  const [scope, setScope] = useState(scopeOf(request.projectId))
  const [category, setCategory] = useState<MemoryCategory>(memory?.category ?? "convention")
  const [agents, setAgents] = useState<ReadonlySet<AgentProvider>>(
    new Set(memory?.providers ?? PROVIDER_IDS),
  )
  const [firstDay] = useState(() => dayOf(decision?.decidedAt ?? new Date().toISOString()))
  const [day, setDay] = useState(firstDay)
  const [created, setCreated] = useState<string>()
  const [chosen, setTells] = useState<boolean>()
  const [replaced, setReplaced] = useState<string>()
  const [problem, setProblem] = useState<string>()

  const save = useAction(saveMemoryAtom)
  const change = useAction(changeMemoryAtom)
  const remove = useAction(removeMemoryAtom)
  const decide = useAction(saveArchitectureDecisionAtom)
  const mark = useAction(saveBookmarkAtom)
  const actions = [save, change, remove, decide, mark]

  // An entry that exists is shown as it is. A message is cut down to what fits.
  const whole = memory !== undefined || decision !== undefined
  const starts: Readonly<Record<KeepKind, string>> = {
    rule: whole ? request.text : statementFrom(request.text),
    decision: whole ? request.text : titleFrom(request.text),
    bookmark: request.bookmark?.title ?? titleFrom(request.text),
  }
  const text = (edited ?? starts[kind]).slice(0, KEEP_LIMITS[kind])
  const statement = text.trim()

  const known = useAtomValue(memoriesAtom(scope))
  const memories = AsyncResult.isSuccess(known) ? known.value.memories : []
  const linkedId = created ?? decision?.memoryId ?? undefined
  const entry = memory ?? memories.find((each) => each.id === linkedId)
  const told = kind === "decision" && linkedId !== undefined && entry?.state === "approved"
  const tells = chosen ?? (decision === undefined || told)
  const projectId = scope === EVERY_PROJECT ? null : ProjectId.make(scope)
  const reachesAgents = kind === "rule" || (kind === "decision" && tells && !told)
  const rivals = reachesAgents
    ? rivalsOfDraft({ statement, projectId, id: entry?.id }, memories)
    : []
  // Only what the human still sees is replaced.
  const supersedes = rivals.some((rival) => rival.memory.id === replaced) ? replaced : undefined

  const answer = async (id: string, fields: MemoryEdit, approve: boolean) => {
    const changes = [
      { id, change: { _tag: "Edit" as const, ...fields } },
      ...(supersedes === undefined
        ? []
        : [{ id: supersedes, change: { _tag: "Supersede" as const, by: id } }]),
      ...(approve ? [{ id, change: { _tag: "Approve" as const } }] : []),
    ]
    for (const payload of changes) {
      if (Exit.isFailure(await change.run({ payload, ...REFRESH }))) return false
    }
    return true
  }

  const keepRule = async (): Promise<boolean> => {
    if (agents.size === 0) {
      setProblem("Share it with at least one agent.")
      return false
    }
    const providers = agents.size === PROVIDER_IDS.length ? null : [...agents]
    const fields = { category, statement, rationale: why, providers }
    if (memory !== undefined) return answer(memory.id, fields, suggested)
    const exit = await save.run({
      payload: {
        memory: { ...fields, projectId, pinned: false, source: request.source },
        ...(supersedes === undefined ? {} : { supersedes }),
      },
      ...REFRESH,
    })
    return Exit.isSuccess(exit)
  }

  /** The entry new threads get, made or approved first so the decision can point at it. */
  const tellThreads = async (): Promise<{ readonly id: string | null } | undefined> => {
    if (told) return { id: entry.id }
    if (!tells) {
      if (entry === undefined || !suggested) return { id: linkedId ?? null }
      const exit = await change.run({
        payload: { id: entry.id, change: { _tag: "Disable" } },
        ...REFRESH,
      })
      return Exit.isSuccess(exit) ? { id: entry.id } : undefined
    }
    const fields = {
      category: "decision" as const,
      statement,
      rationale: why,
      providers: entry?.providers ?? null,
    }
    if (entry !== undefined) {
      return (await answer(entry.id, fields, true)) ? { id: entry.id } : undefined
    }
    const source =
      request.source === MANUAL_SOURCE
        ? MANUAL_SOURCE
        : { ...request.source, kind: "decision" as const }
    const exit = await save.run({
      payload: {
        memory: { ...fields, projectId, pinned: false, source },
        ...(supersedes === undefined ? {} : { supersedes }),
      },
      ...REFRESH,
    })
    if (Exit.isFailure(exit)) return undefined
    setCreated(exit.value.id)
    return { id: exit.value.id }
  }

  const keepDecision = async (): Promise<boolean> => {
    const { projectId: home } = request
    if (home === null || isNoProject(home)) return false
    const told = await tellThreads()
    if (told === undefined) return false
    const decidedAt =
      day === firstDay && decision !== undefined
        ? decision.decidedAt
        : day === "" || day === firstDay
          ? undefined
          : new Date(`${day}T12:00:00`).toISOString()
    const exit = await decide.run({
      payload: {
        decision: {
          ...(decision === undefined ? {} : { id: decision.id }),
          ...(replaces === undefined ? {} : { supersedes: replaces.id }),
          ...(decidedAt === undefined ? {} : { decidedAt }),
          projectId: home,
          title: statement,
          rationale: why,
          memoryId: told.id,
          source: decision?.source ?? request.source,
        },
      },
      ...REFRESH,
    })
    return Exit.isSuccess(exit)
  }

  const keepBookmark = async (): Promise<boolean> => {
    if (request.bookmark === undefined) return false
    const exit = await mark.run({
      payload: { bookmark: { ...request.bookmark, title: statement, note: why } },
      reactivityKeys: [keys.bookmarks],
    })
    return Exit.isSuccess(exit)
  }

  const keep = async () => {
    if (statement === "") return setProblem(NOTHING_WRITTEN[kind])
    setProblem(undefined)
    const kept = kind === "rule" ? keepRule : kind === "decision" ? keepDecision : keepBookmark
    if (await kept()) onDone()
  }

  const dismiss = async () => {
    if (!suggested) return onDone()
    if (Exit.isSuccess(await remove.run({ payload: { id: memory.id }, ...REFRESH }))) onDone()
  }

  return {
    kind,
    setKind,
    text,
    setText: (next: string) => {
      setEdited(next)
      setProblem(undefined)
    },
    why,
    setWhy,
    scope,
    setScope,
    category,
    setCategory,
    agents,
    toggleAgent: (agent: AgentProvider) => {
      setProblem(undefined)
      setAgents((current) => {
        const next = new Set(current)
        if (!next.delete(agent)) next.add(agent)
        return next
      })
    },
    day,
    setDay,
    tells,
    setTells,
    /** Set once new threads already get this decision, so it can't be turned off here. */
    told,
    rivals,
    replaced: supersedes,
    setReplaced,
    suggested,
    keep,
    dismiss,
    pending: actions.some((action) => action.pending),
    error: problem ?? actions.find((action) => action.error !== undefined)?.error,
  }
}

export type KeepForm = ReturnType<typeof useKeep>

const NOTHING_WRITTEN: Readonly<Record<KeepKind, string>> = {
  rule: "Write what the agents should remember.",
  decision: "Write what you decided.",
  bookmark: "Give it a title.",
}
