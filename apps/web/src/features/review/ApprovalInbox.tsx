import { useAtom, useAtomSet } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { Inbox } from "lucide-react"
import { type KeyboardEvent, lazy, Suspense, useEffect, useMemo } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { usePendingApprovals } from "@/features/telemetry/atoms"
import { insideTerminal, isMac, modPressed, modShortcut } from "@/lib/shortcuts"

const ApprovalInboxBody = lazy(() => import("./ApprovalInboxBody.tsx"))

export const inboxOpenAtom = Atom.make(false).pipe(Atom.keepAlive)

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["TEXTAREA", "SELECT"].includes(target.tagName) ||
    (target instanceof HTMLInputElement && !["radio", "checkbox"].includes(target.type)))

export const isInboxShortcut = (
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">,
  mac: boolean,
) => event.key.toLowerCase() === "a" && event.shiftKey && !event.altKey && modPressed(event, mac)

export function ApprovalInbox() {
  const [open, setOpen] = useAtom(inboxOpenAtom)
  const approvals = usePendingApprovals()
  const count = approvals.length

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isInboxShortcut(event, isMac()) || insideTerminal(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen((current) => !current)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [setOpen])

  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "approvals.inbox",
        title: "Open the approval inbox",
        group: "General",
        detail: count === 0 ? "Nothing waits" : `${count} waiting`,
        shortcut: modShortcut("Shift+A"),
        keywords: ["approve", "allow", "deny", "review", "waiting", "requests", "inbox"],
        run: () => setOpen(true),
      },
    ],
    [count, setOpen],
  )
  usePaletteCommands("approval-inbox", commands)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-background/80 supports-backdrop-filter:backdrop-blur-sm"
        className="top-[calc(var(--titlebar-height)+10svh)] block max-h-[calc(90svh-var(--titlebar-height))] translate-y-0 border-0 bg-transparent p-1 pb-3 scrollbar-thin sm:max-w-162"
        onEscapeKeyDown={(event) => {
          if (isTyping(event.target)) event.preventDefault()
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
        }}
      >
        {open && (
          <Suspense fallback={null}>
            <ApprovalInboxBody approvals={approvals} onClose={() => setOpen(false)} />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function InboxButton() {
  const setOpen = useAtomSet(inboxOpenAtom)
  const count = usePendingApprovals().length
  if (count === 0) return null
  return (
    <Hint label={`Approval inbox (${modShortcut("Shift+A")})`} side="bottom">
      <Button
        variant="muted"
        size="sm"
        className="shrink-0 gap-1.5 px-2 text-xs tabular-nums"
        aria-label={`Approval inbox: ${count} waiting`}
        onClick={() => setOpen(true)}
      >
        <Inbox />
        {count > 99 ? "99+" : count}
      </Button>
    </Hint>
  )
}
