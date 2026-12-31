import { useAtomSet } from "@effect/atom-react"
import { filterPageIssues, PREVIEW_PARTITION } from "@humanity/contracts"
import { Exit } from "effect"
import { RotateCw, TriangleAlert } from "lucide-react"
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { probeAtom } from "@/features/browser/atoms"
import { desktopPreview } from "@/features/browser/desktop"
import {
  IDLE_TAB,
  type TabController,
  type TabLive,
  WebviewTab,
} from "@/features/browser/WebviewTab"
import { onServer, type PageDriver, pathOf } from "./flow.ts"
import {
  clickScript,
  findScript,
  type FoundElement,
  type MeasuredBoxes,
  measureScript,
  settleScript,
} from "./scripts.ts"

export interface SyncedPage {
  readonly id: string
  readonly label: ReactNode
  /** The server it is on. Undefined when there is none to show. */
  readonly server: string | undefined
  readonly width: number
  readonly height: number
  readonly partition?: string
}

export interface SyncedPagesHandle {
  readonly driver: (id: string) => PageDriver | undefined
  readonly issues: (id: string) => { readonly console: number; readonly network: number }
  readonly clearIssues: (id: string) => void
  readonly capture: (id: string) => Promise<Uint8Array | undefined>
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const LOAD_WAIT_MS = 15_000

/** Several pages that go to the same address together, following the one you last clicked in. */
export function SyncedPages({
  pages,
  initialPath,
  note,
  ref,
}: {
  readonly pages: ReadonlyArray<SyncedPage>
  readonly initialPath: string
  readonly note?: (id: string) => ReactNode
  readonly ref?: React.Ref<SyncedPagesHandle>
}) {
  const [path, setPath] = useState(initialPath)
  const [draft, setDraft] = useState(initialPath)
  const [lives, setLives] = useState<Readonly<Record<string, TabLive>>>({})
  const [missing, setMissing] = useState<Readonly<Record<string, string | undefined>>>({})
  const controllers = useRef(new Map<string, TabController>())
  const urls = useRef(new Map<string, string>())
  const latest = useRef(lives)
  // Only one page leads. Else a page that redirects would drag the others back and forth.
  const leader = useRef<string>(undefined)
  const probe = useAtomSet(probeAtom, { mode: "promiseExit" })
  useEffect(() => {
    latest.current = lives
  })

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

  useImperativeHandle(ref, () => {
    const loaded = async (id: string): Promise<string | undefined> => {
      const started = Date.now()
      await wait(250)
      while (Date.now() - started < LOAD_WAIT_MS) {
        const live = latest.current[id]
        if (live?.failure !== undefined)
          return `The page did not load: ${live.failure.description}.`
        if (live?.crashed === true) return "The page crashed."
        if (live?.loading === false && controllers.current.get(id)?.guestId() !== undefined) {
          return undefined
        }
        await wait(100)
      }
      return "The page took too long to load."
    }
    const settle = async (id: string) => {
      await loaded(id)
      await controllers.current
        .get(id)
        ?.execute(settleScript(0, 0))
        .catch(() => undefined)
    }
    return {
      issues: (id) => {
        const issues = latest.current[id]?.issues ?? []
        const network = filterPageIssues(issues, "network").length
        return { console: issues.length - network, network }
      },
      clearIssues: (id) => controllers.current.get(id)?.clearErrors(),
      capture: async (id) => {
        const guest = controllers.current.get(id)?.guestId()
        return guest === undefined ? undefined : desktopPreview()?.capture(guest)
      },
      driver: (id) => {
        const page = pages.find((each) => each.id === id)
        const { server } = page ?? {}
        if (server === undefined) return undefined
        const execute = (code: string) =>
          controllers.current.get(id)?.execute(code) ??
          Promise.reject(new Error("The page is closed."))
        return {
          open: async (to) => {
            const target = onServer(server, to)
            await loaded(id)
            leader.current = undefined
            await execute(
              `location.href === ${JSON.stringify(target)} ? location.reload() : location.assign(${JSON.stringify(target)}); true`,
            )
            const trouble = await loaded(id)
            if (trouble === undefined) await settle(id)
            return trouble
          },
          find: async (selector) => (await execute(findScript(selector))) as FoundElement,
          click: async (selector) => (await execute(clickScript(selector))) === true,
          measure: async (selectors) => (await execute(measureScript(selectors))) as MeasuredBoxes,
          settle: async () => {
            await loaded(id)
          },
        }
      },
    }
  }, [pages])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form onSubmit={go} className="flex items-center gap-1.5 px-1.5 pb-2">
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
        className="well grid min-h-0 flex-1 gap-3 overflow-x-auto p-3 smooth-16"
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
              {note?.(page.id)}
              <ScaledPage page={page} onLead={() => (leader.current = page.id)}>
                {(scale) =>
                  trouble === undefined && page.server !== undefined ? (
                    <WebviewTab
                      tabId={page.id}
                      url={onServer(page.server, path)}
                      zoom={scale}
                      partition={page.partition ?? PREVIEW_PARTITION}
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
