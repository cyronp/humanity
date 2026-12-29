import { useEffect, useMemo, useRef } from "react"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"

const NONE: ReadonlyArray<PaletteCommand> = []

/** Offers the templates in the command palette, for the message box on screen. */
export const useTemplatesCommand = (open: () => void, on: boolean): void => {
  const latest = useRef(open)
  useEffect(() => {
    latest.current = open
  })
  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "templates.open",
        title: "Use a prompt template",
        group: "New",
        keywords: ["prompt", "saved", "reuse", "variables"],
        run: () => latest.current(),
      },
    ],
    [],
  )
  usePaletteCommands("templates", on ? commands : NONE)
}
