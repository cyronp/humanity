import { useAtomSet } from "@effect/atom-react"
import { filterPageIssues } from "@humanity/contracts"
import { Exit } from "effect"
import { RotateCw, TriangleAlert } from "lucide-react"
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { probeAtom } from "@/features/browser/atoms"
import {
  IDLE_TAB,
  type TabController,
  type TabLive,
  WebviewTab,
} from "@/features/browser/WebviewTab"
import { onServer, pathOf } from "./previews.ts"

export interface SyncedPage {
  readonly id: string
  readonly label: ReactNode
  /** The server it is on. Undefined when there is none to show. */
  readonly server: string | undefined
  readonly width: number
  readonly height: number
  readonly partition: string
}

/** Several pages that go to the same address together, following the one you last clicked in. */
export function SyncedPages({
  pages,
  initialPath,
}: {
  readonly pages: ReadonlyArray<SyncedPage>
  readonly initialPath: string
}) {
  const [path, setPath] = useState(initialPath)
  const [draft, setDraft] = useState(initialPath)
  const [lives, setLives] = useState<Readonly<Record<string, TabLive>>>({})
  const [missing, setMissing] = useState<Readonly<Record<string, string | undefined>>>({})
  const controllers = useRef(new Map<string, TabController>())
  const urls = useRef(new Map<string, string>())
  // Only one page leads. Else a page that redirects would drag the others back and forth.
  const leader = useRef<string>(undefined)
  const probe = useAtomSet(probeAtom, { mode: "promiseExit" })

  const onLive = useCallback((id: string, patch: Partial<TabLive>) => {
    setLives((current) => ({ ...current, [id]: { ...(current[id] ?? IDLE_TAB), ...patch } }))
  }, [])
  const register = useCallback((id: string, controller: TabController | undefined) => {
    if (controller === undefined) controllers.current.delete(id)
    else controllers.current.set(id, controller)
  }, [])
  const onNavigated = useCallback((id: string, url: string) => {
    urls.current.set(id, url)
    if (leader.current !== id) return
    setPath(pathOf(url))
    setDraft(pathOf(url))
  }, [])

  const servers = pages.map((page) => `${page.id} ${page.server ?? ""}`).join("\n")
  const check = useCallback(() => {
    for (const line of servers.split("\n")) {
      const [id = "", server = ""] = line.split(" ")
      if (server === "") continue
      void probe({ payload: { url: server, embedder: window.location.origin } }).then((exit) => {
        const reason =
          Exit.isSuccess(exit) && exit.value._tag === "Unreachable" ? exit.value.reason : undefined
        setMissing((current) => ({ ...current, [id]: reason }))
      })
    }
  }, [probe, servers])
  useEffect(check, [check])

  const go = (event: FormEvent) => {
    event.preventDefault()
    leader.current = undefined
    const next = draft.startsWith("/")
      ? draft
      : /^https?:/i.test(draft)
        ? pathOf(draft)
        : `/${draft}`
    setDraft(next)
    if (next === path)
      for (const controller of controllers.current.values()) controller.reload(false)
    setPath(next)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form onSubmit={go} className="flex items-center gap-1.5 px-3.75 pb-3">
        <Input
          aria-label="Page"
          className="h-8 flex-1 font-mono text-xs md:text-xs"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline">
          Open in all
        </Button>
        <Hint label="Reload all">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="-mr-1.5"
            aria-label="Reload all"
            onClick={() => {
              for (const controller of controllers.current.values()) controller.reload(false)
              check()
            }}
          >
            <RotateCw />
          </Button>
        </Hint>
      </form>
      <div
        className="well grid min-h-0 flex-1 gap-3 overflow-x-auto p-3.5 smooth-16"
        style={{ gridTemplateColumns: `repeat(${pages.length}, minmax(14rem, 1fr))` }}
      >
        {pages.map((page) => {
          const live = lives[page.id] ?? IDLE_TAB
          const trouble =
            page.server === undefined
              ? "No server is set for this one."
              : (missing[page.id] ??
                (live.crashed ? "The page crashed." : live.failure?.description))
          const network = filterPageIssues(live.issues, "network").length
          const errors = live.issues.length - network
          return (
            <section key={page.id} className="flex min-h-0 min-w-0 flex-col gap-1.5">
              <header className="flex min-w-0 flex-wrap items-center gap-x-2 text-2sm">
                <h3 className="min-w-0 truncate font-medium">{page.label}</h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {page.width}×{page.height}
                </span>
                {live.issues.length > 0 && (
                  <span className="text-xs text-warning">
                    {errors} console, {network} network errors
                  </span>
                )}
              </header>
              <ScaledPage page={page} onLead={() => (leader.current = page.id)}>
                {(scale) =>
                  trouble === undefined && page.server !== undefined ? (
                    <WebviewTab
                      tabId={page.id}
                      url={onServer(page.server, path)}
                      zoom={scale}
                      partition={page.partition}
                      onLive={onLive}
                      onNavigated={onNavigated}
                      onTitle={ignoreTitle}
                      register={register}
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-2sm text-muted-foreground">
                      <TriangleAlert className="size-5 text-warning" />
                      <span className="wrap-anywhere">{trouble}</span>
                      {page.server !== undefined && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            onLive(page.id, { failure: undefined, crashed: false })
                            check()
                          }}
                        >
                          Try again
                        </Button>
                      )}
                    </div>
                  )
                }
              </ScaledPage>
            </section>
          )
        })}
      </div>
    </div>
  )
}

const ignoreTitle = () => undefined

function ScaledPage({
  page,
  onLead,
  children,
}: {
  readonly page: SyncedPage
  readonly onLead: () => void
  readonly children: (scale: number) => ReactNode
}) {
  const area = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = area.current
    if (element === null) return
    const observer = new ResizeObserver(() =>
      setRoom({ width: element.clientWidth, height: element.clientHeight }),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(1, room.width / page.width, room.height / page.height)
  return (
    <div ref={area} className="flex min-h-48 flex-1 justify-center" onFocusCapture={onLead}>
      {scale > 0 && (
        <div
          className="shrink-0 overflow-hidden rounded-sm bg-background ring-1 ring-border"
          style={{ width: page.width * scale, height: page.height * scale }}
        >
          {children(scale)}
        </div>
      )}
    </div>
  )
}
