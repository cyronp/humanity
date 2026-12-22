import { KeyRound, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

export function AsksAlwaysFlag({
  icon: Icon,
  children,
}: {
  readonly icon: LucideIcon
  readonly children: ReactNode
}) {
  return (
    <span className="flex h-5.5 max-w-full min-w-0 items-center gap-1.5 rounded-full border px-2 text-xs text-foreground/90">
      <Icon className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{children}</span>
      <span className="shrink-0 text-muted-foreground">· asks in every mode</span>
    </span>
  )
}

export function SecretsFlag({ count }: { readonly count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-destructive">
      <KeyRound className="size-3" />
      {count === 1 ? "1 possible secret" : `${count} possible secrets`}
      <span className="font-normal text-muted-foreground">· asks in every mode</span>
    </span>
  )
}
