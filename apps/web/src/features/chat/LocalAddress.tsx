import { cn } from "cn"
import { Globe } from "lucide-react"
import type { ReactNode } from "react"
import { requestPreview } from "@/features/browser/browser"
import { usePaneOwner } from "@/features/layout/pane"
import { INLINE_ICON, Lead, modified, modifierKey } from "./InlineAction.tsx"

export function LocalAddress({
  url,
  code = false,
  children,
}: {
  readonly url: string
  readonly code?: boolean
  readonly children: ReactNode
}) {
  const owner = usePaneOwner()
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${url} · ${modifierKey()} for your browser`}
      onClick={(event) => {
        if (modified(event)) return
        if (requestPreview(owner, url, { explicit: true })) event.preventDefault()
      }}
      className={cn(
        "wrap-anywhere font-medium text-file-ref underline underline-offset-2",
        code && "font-mono text-[0.9em]",
      )}
    >
      <Lead>
        <Globe className={cn(INLINE_ICON, "size-[1em]")} />
      </Lead>
      {children}
    </a>
  )
}
