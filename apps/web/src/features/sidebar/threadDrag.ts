import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Session, SessionId } from "@humanity/contracts"
import { Exit } from "effect"
import { Atom } from "effect/reactivity"
import type { DragEvent } from "react"
import { forRuns } from "@/features/compare/useRuns"
import { setArchivedAtom, setPinnedAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { setSidebarGroupAtom } from "./atoms.ts"

export const THREAD_DRAG_TYPE = "application/x-humanity-thread"

export interface DraggedThread {
  readonly sessionId: SessionId
  readonly groupId: string | null
  readonly pinned: boolean
  readonly archived: boolean
}

export type DropTarget =
  | { readonly kind: "group"; readonly groupId: string }
  | { readonly kind: "ungrouped" }
  | { readonly kind: "pinned" }
  | { readonly kind: "archived" }

export interface DropChanges {
  readonly groupId?: string | null
  readonly pinned?: boolean
  readonly archived?: boolean
}

export const dropChanges = (dragged: DraggedThread, target: DropTarget): DropChanges => {
  switch (target.kind) {
    case "group":
    case "ungrouped": {
      const groupId = target.kind === "group" ? target.groupId : null
      return {
        ...(dragged.groupId === groupId ? {} : { groupId }),
        ...(dragged.pinned ? { pinned: false } : {}),
        ...(dragged.archived ? { archived: false } : {}),
      }
    }
    case "pinned":
      return dragged.pinned ? {} : { pinned: true }
    case "archived":
      return dragged.archived ? {} : { archived: true }
  }
}

export const hasChanges = (changes: DropChanges): boolean => Object.keys(changes).length > 0

export const targetKey = (target: DropTarget): string =>
  target.kind === "group" ? `group:${target.groupId}` : target.kind

export const draggedThreadOf = (session: Session): DraggedThread => ({
  sessionId: session.id,
  groupId: session.sidebarGroupId ?? null,
  pinned: session.pinnedAt != null,
  archived: session.archivedAt != null,
})

export const draggedThreadAtom = Atom.make<DraggedThread | undefined>(undefined).pipe(
  Atom.keepAlive,
)
const dropOverAtom = Atom.make<string | undefined>(undefined).pipe(Atom.keepAlive)
export const dropErrorAtom = Atom.make<string | undefined>(undefined).pipe(Atom.keepAlive)

const GHOST_STYLE: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  top: "0",
  left: "-10000px",
  margin: "0",
  listStyle: "none",
  pointerEvents: "none",
  background: "var(--sidebar)",
  color: "var(--sidebar-foreground)",
  border: "1px solid var(--sidebar-border)",
  borderRadius: "0.625rem",
  boxShadow: "0 10px 28px rgb(0 0 0 / 0.18), 0 2px 6px rgb(0 0 0 / 0.08)",
}

export const showRowWhileDragging = (event: DragEvent<HTMLElement>) => {
  const row = event.currentTarget
  const box = row.getBoundingClientRect()
  const ghost = row.cloneNode(true)
  if (!(ghost instanceof HTMLElement)) return
  Object.assign(ghost.style, GHOST_STYLE, { width: `${box.width}px` })
  ghost.removeAttribute("data-dragging")
  ghost.setAttribute("aria-hidden", "true")
  document.body.append(ghost)
  event.dataTransfer.setDragImage(ghost, event.clientX - box.left, event.clientY - box.top)
  setTimeout(() => ghost.remove(), 0)
}

export const useThreadDrag = (session: Session) => {
  const setDragged = useAtomSet(draggedThreadAtom)
  const setOver = useAtomSet(dropOverAtom)
  const dragged = useAtomValue(draggedThreadAtom)
  if (session.status === "ended") return {}
  return {
    draggable: true,
    "data-dragging": dragged?.sessionId === session.id ? "" : undefined,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.setData(THREAD_DRAG_TYPE, session.id)
      event.dataTransfer.effectAllowed = "move"
      showRowWhileDragging(event)
      setDragged(draggedThreadOf(session))
    },
    onDragEnd: () => {
      setDragged(undefined)
      setOver(undefined)
    },
  }
}

export const useDropTarget = (target: DropTarget) => {
  const dragged = useAtomValue(draggedThreadAtom)
  const setDragged = useAtomSet(draggedThreadAtom)
  const [over, setOver] = useAtom(dropOverAtom)
  const setError = useAtomSet(dropErrorAtom)
  const moveTo = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const key = targetKey(target)
  const changes = dragged === undefined ? {} : dropChanges(dragged, target)
  const accepts = dragged !== undefined && hasChanges(changes)

  const apply = async (sessionId: SessionId) => {
    const steps: Array<() => Promise<Exit.Exit<unknown, unknown>>> = []
    if (changes.groupId !== undefined) {
      const groupId = changes.groupId
      steps.push(() => moveTo({ payload: { sessionId, groupId } }))
    }
    if (changes.pinned !== undefined) {
      const pinned = changes.pinned
      steps.push(() => pin({ payload: { sessionId, pinned } }))
    }
    if (changes.archived !== undefined) {
      const archived = changes.archived
      steps.push(() => archive({ payload: { sessionId, archived } }))
    }
    for (const step of steps) {
      const exit = await step()
      if (Exit.isFailure(exit)) return exit
    }
    return Exit.void
  }

  return {
    dragging: dragged !== undefined,
    accepts,
    over: accepts && over === key,
    props: {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(THREAD_DRAG_TYPE)) return
        event.stopPropagation()
        if (!accepts) {
          if (over !== undefined) setOver(undefined)
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        if (over !== key) setOver(key)
      },
      onDragLeave: (event: DragEvent) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        if (over === key) setOver(undefined)
      },
      onDrop: (event: DragEvent) => {
        if (!accepts || dragged === undefined) return
        event.preventDefault()
        event.stopPropagation()
        setOver(undefined)
        setDragged(undefined)
        void forRuns(dragged.sessionId, apply).then((exit) =>
          setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined),
        )
      },
    },
  }
}
