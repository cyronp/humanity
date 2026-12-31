import { Minimize2 } from "lucide-react"
import { useEffect, useMemo } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { InboxButton } from "@/features/review/ApprovalInbox"
import { shortcutLabel } from "@/lib/shortcuts"
import { useShortcut } from "@/lib/useShortcut"
import { restoreFocus, setFocusMode, toggleFocusMode, useFocusMode } from "./focusState.ts"
import { Reveal } from "@/components/motion/Reveal"

/** Hides what is not the thread. The panels stay as they are underneath. */
export function FocusMode() {
  const on = useFocusMode()
  useShortcut("focus.toggle", toggleFocusMode)
  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "focus.toggle",
        title: on ? "Leave focus mode" : "Focus on the thread",
        group: "View",
        shortcut: shortcutLabel("focus.toggle"),
        detail: "Hide the sidebar, the tools and routine activity",
        keywords: ["zen", "distraction", "hide", "panels"],
        run: toggleFocusMode,
      },
    ],
    [on],
  )
  usePaletteCommands("focus", commands)

  useEffect(() => {
    const root = document.documentElement
    if (!on) return
    root.dataset["focusMode"] = ""
    return () => {
      delete root.dataset["focusMode"]
      requestAnimationFrame(restoreFocus)
    }
  }, [on])

  return (
    <Reveal
      open={on}
      enter="fade-in-0 slide-in-from-bottom-2"
      className="fixed bottom-3 left-3 z-40 flex items-center gap-1"
    >
      <InboxButton />
      <Hint label={shortcutLabel("focus.toggle")}>
        <Button
          variant="outline"
          size="xs"
          className="rounded-full"
          onClick={() => setFocusMode(false)}
        >
          <Minimize2 />
          Leave focus mode
        </Button>
      </Hint>
    </Reveal>
  )
}
