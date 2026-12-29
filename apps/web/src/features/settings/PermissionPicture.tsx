import type { Autonomy } from "@humanity/contracts"
import { Check, FilePen, Hand, Map, Terminal } from "lucide-react"
import type { ReactNode } from "react"
import { Picture } from "./PictureParts.tsx"

type Asks = boolean

const WHAT_ASKS: Readonly<Record<Autonomy, { readonly change: Asks; readonly command: Asks }>> = {
  plan: { change: true, command: true },
  ask: { change: true, command: true },
  accept_edits: { change: false, command: true },
  auto: { change: false, command: false },
}

/** A change and a command, and which of them wait for you. */
export function PermissionPicture({ autonomy }: { readonly autonomy: Autonomy }) {
  const { change, command } = WHAT_ASKS[autonomy]
  return (
    <Picture className="gap-1.5">
      {autonomy === "plan" ? (
        <Step icon={<Map />} asks={change}>
          Plan in 4 steps
        </Step>
      ) : (
        <Step icon={<FilePen />} asks={change}>
          Edit prices.ts
        </Step>
      )}
      <Step icon={<Terminal />} asks={command}>
        Run npm test
      </Step>
    </Picture>
  )
}

function Step({
  icon,
  asks,
  children,
}: {
  readonly icon: ReactNode
  readonly asks: Asks
  readonly children: string
}) {
  return (
    <span className="flex h-7 items-center gap-1.5 rounded-md border bg-background px-2 [&_svg]:size-3 [&_svg]:shrink-0">
      {icon}
      <span className="min-w-0 flex-1 truncate text-foreground">{children}</span>
      {asks ? (
        <span className="flex shrink-0 items-center gap-1 text-warning">
          <Hand />
          Asks you
        </span>
      ) : (
        <span className="flex shrink-0 items-center gap-1 text-success">
          <Check />
          Done
        </span>
      )}
    </span>
  )
}
