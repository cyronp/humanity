import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { FILE_STATUS } from "@/features/diff/FileStatus"
import { useStoredFlag } from "@/features/terminal/dock"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type ChangeKind, nameOf } from "./tree.ts"
import { Expand } from "@/components/motion/Expand"

const FILE_ROW =
  "flex h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left font-mono text-xs outline-none hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"

export function SectionLabel({ children }: { readonly children: ReactNode }) {
  return <h3 className="shrink-0 px-3.5 pt-2 pb-1 text-xs text-muted-foreground">{children}</h3>
}

export function FileRow({
  path,
  kind,
  current = false,
  id,
  role,
  onOpen,
}: {
  readonly path: string
  readonly kind?: ChangeKind | undefined
  readonly current?: boolean
  readonly id?: string
  readonly role?: "option"
  readonly onOpen: () => void
}) {
  const name = nameOf(path)
  const folder = path.slice(0, path.length - name.length)
  return (
    <button
      type="button"
      id={id}
      role={role}
      aria-selected={role === "option" ? current : undefined}
      title={path}
      onClick={onOpen}
      className={cn(FILE_ROW, current && "bg-selected")}
    >
      <span className="flex min-w-0 flex-1">
        <span className="truncate text-muted-foreground">{folder}</span>
        <span className={cn("max-w-full shrink-0 truncate", kind === "delete" && "line-through")}>
          {name}
        </span>
      </span>
      {kind !== undefined && (
        <span className={cn("shrink-0", FILE_STATUS[kind].color)}>
          <span aria-hidden="true">{FILE_STATUS[kind].letter}</span>
          <span className="sr-only">{FILE_STATUS[kind].label}</span>
        </span>
      )}
    </button>
  )
}

export function ChangedFiles({
  files,
  active,
  onOpen,
}: {
  readonly files: ReadonlyMap<string, ChangeKind>
  readonly active: string | null
  readonly onOpen: (path: string) => void
}) {
  const [shown, setShown] = useStoredFlag("humanity.files-changed", true)
  if (files.size === 0) return null
  return (
    <section aria-label="Changed files" className="flex max-h-[45%] shrink-0 flex-col">
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
        className="flex shrink-0 items-center gap-1.5 px-3.5 pt-2 pb-1 text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
      >
        Changed
        <span className="tabular-nums">{files.size}</span>
        <ChevronRight className={cn("size-3 transition-transform", shown && "rotate-90")} />
      </button>
      <Expand open={shown} rootClassName="flex min-h-0 flex-col" className="flex min-h-0 flex-col">
        <ScrollArea className="min-h-0" viewportClassName="px-1">
          {[...files].map(([path, kind]) => (
            <FileRow
              key={path}
              path={path}
              kind={kind}
              current={path === active}
              onOpen={() => onOpen(path)}
            />
          ))}
        </ScrollArea>
      </Expand>
    </section>
  )
}
