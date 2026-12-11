import { useAtomSet } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Exit } from "effect"
import { Archive, ArchiveRestore, Pin, PinOff } from "lucide-react"
import { type MouseEvent, type ReactNode, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { setArchivedAtom, setPinnedAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"

interface MenuState {
  readonly x: number
  readonly y: number
  readonly session: Session
}

export const useThreadMenu = (): {
  readonly open: (event: MouseEvent, session: Session) => void
  readonly element: ReactNode
} => {
  const [menu, setMenu] = useState<MenuState>()
  const [error, setError] = useState<string>()
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const report = (exit: Exit.Exit<unknown, unknown>) =>
    setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)

  const open = (event: MouseEvent, session: Session) => {
    if (session.status === "ended") return
    event.preventDefault()
    setError(undefined)
    setMenu({ x: event.clientX, y: event.clientY, session })
  }

  const element = (
    <>
      {menu !== undefined && (
        <DropdownMenu open onOpenChange={(next) => !next && setMenu(undefined)}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="fixed size-0"
              style={{ left: menu.x, top: menu.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem
              onSelect={() =>
                void pin({
                  payload: { sessionId: menu.session.id, pinned: menu.session.pinnedAt == null },
                }).then(report)
              }
            >
              {menu.session.pinnedAt == null ? <Pin /> : <PinOff />}
              {menu.session.pinnedAt == null ? "Pin" : "Unpin"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                void archive({
                  payload: {
                    sessionId: menu.session.id,
                    archived: menu.session.archivedAt == null,
                  },
                }).then(report)
              }
            >
              {menu.session.archivedAt == null ? <Archive /> : <ArchiveRestore />}
              {menu.session.archivedAt == null ? "Archive" : "Unarchive"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {error !== undefined && (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  )
  return { open, element }
}
