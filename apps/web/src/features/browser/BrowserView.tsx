import { useAtomSet } from "@effect/atom-react"
import {
  describePreviewAct,
  FILL_VIEWPORT,
  filterPageIssues,
  freeViewport,
  isLoopbackHost,
  type LocalServer,
  type OfferedUrl,
  plural,
  type PreviewAgentAction,
  type PreviewAgentOutcome,
  type PreviewProbe,
  previewTarget,
  type PreviewViewport,
  viewportSize,
} from "@humanity/contracts"
import { cn } from "cn"
import { Hint } from "@/components/Hint"
import type { InsertBlock } from "@/features/chat/blocks"
import { copyToClipboard } from "@/lib/clipboard"
import { Exit } from "effect"
import { Columns2, Download, Globe, RotateCw, Square, TriangleAlert, Video, X } from "lucide-react"
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { daemonAddress } from "@/lib/connection"
import { bugReportPanel } from "@/features/bug-report/request"
import { pageReport } from "@/features/bug-report/excerpts"
import {
  type PageStage,
  registerStage,
  visualPanel,
  type VisualRequest,
} from "@/features/visual/atoms"
import { adjustmentMessage, onServer, pathOf } from "@/features/visual/flow"
import {
  ADJUST_SCRIPT,
  type Adjustment,
  FINISH_ADJUST_SCRIPT,
  FRAME_SCRIPT,
  type PageFrame,
  settleScript,
} from "@/features/visual/scripts"
import { useStepRecorder } from "@/features/visual/useStepRecorder"
import { ToolOffer } from "@/features/workflow/ToolOffer"
import { useTool } from "@/features/workflow/useWorkflow"
import { probeAtom } from "./atoms.ts"
import { registerPreviewExecutor } from "./agentBridge.ts"
import {
  type ActResult,
  actScript,
  formatInspection,
  type Inspection,
  inspectScript,
  issuesReport,
  pngSize,
  presenceScript,
  rectScript,
  toBase64,
} from "./agentActions.ts"
import { IssuesDrawer } from "./IssuesDrawer.tsx"
import { setPageErrorCount } from "./pageErrors.ts"
import { dropTurnStart, hasTurnStart, keepTurnEnd, keepTurnStart, shotOf } from "./pageShots.ts"
import { TabStrip } from "./BrowserControls.tsx"
import {
  activeTab,
  closeTab,
  onPreviewPending,
  openTab,
  openUrl,
  refusedPorts,
  takePreviewRequest,
  updateTab,
} from "./browser.ts"
import { PaneFooter, PaneWell } from "@/features/session/panel/Pane"
import { desktopPreview } from "./desktop.ts"
import { AnnotateDialog } from "./AnnotateDialog.tsx"
import {
  CANCEL_PICK_SCRIPT,
  formatPickedElement,
  imageFile,
  PICKER_SCRIPT,
  type PickedElement,
} from "./capture.ts"
import { BrowserMenu, CaptureTools, FindBar, NavigationButtons } from "./DesktopTools.tsx"
import { type RecorderState, usePageRecorder } from "./recording.ts"
import { ServerList, useLocalServers } from "./ServerList.tsx"
import type { BrowserState } from "./useBrowser.ts"
import { ViewportFrame } from "./ViewportFrame.tsx"
import { IDLE_TAB, type TabController, type TabLive, WebviewTab } from "./WebviewTab.tsx"

const SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"

const openOutside = (url: string) => void window.open(url, "_blank", "noopener,noreferrer")

const DOWNLOAD_NOTICE_MS = 6_000

const NAVIGATE_WAIT_MS = 15_000

const ACT_SETTLE_MS = 500

/** So a picture never catches a blinking caret. */
const HOLD_STILL_SCRIPT = `document.activeElement instanceof HTMLElement && document.activeElement.blur(); true`

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface CaptureTarget {
  readonly block: InsertBlock
  readonly attach: (files: ReadonlyArray<File>) => void
}

export function BrowserView({
  browser,
  visible = true,
  onCapture,
}: {
  readonly browser: BrowserState
  readonly visible?: boolean
  readonly onCapture?: CaptureTarget | undefined
}) {
  const { sessionId, memory, change, offers, terminalNames, onSeen } = browser
  const bridge = useMemo(() => desktopPreview(), [])
  const native = bridge !== undefined
  const refused = useMemo(() => refusedPorts(window.location, daemonAddress()), [])
  const tab = activeTab(memory)
  const servers = useLocalServers(true)
  const [error, setError] = useState<string>()
  const [reloads, setReloads] = useState<Readonly<Record<string, number>>>({})
  const [notices, setNotices] = useState<Readonly<Record<string, PreviewProbe | undefined>>>({})
  const [lives, setLives] = useState<Readonly<Record<string, TabLive>>>({})
  const [finding, setFinding] = useState(false)
  const [download, setDownload] = useState<string>()
  const [picking, setPicking] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [annotating, setAnnotating] = useState<string>()
  const [added, setAdded] = useState<{ readonly what: string; readonly url: string | null }>()
  const recorder = usePageRecorder(bridge, sessionId)
  const controllers = useRef(new Map<string, TabController>())
  const probe = useAtomSet(probeAtom, { mode: "promiseExit" })
  const latest = useRef(memory)
  useLayoutEffect(() => {
    latest.current = memory
  })

  const onLive = useCallback((id: string, patch: Partial<TabLive>) => {
    setLives((current) => ({ ...current, [id]: { ...(current[id] ?? IDLE_TAB), ...patch } }))
  }, [])
  const register = useCallback((id: string, controller: TabController | undefined) => {
    if (controller === undefined) controllers.current.delete(id)
    else controllers.current.set(id, controller)
  }, [])
  const onNavigated = useCallback(
    (id: string, url: string) => change((memory) => updateTab(memory, id, { url })),
    [change],
  )
  const onTitle = useCallback(
    (id: string, title: string) => change((memory) => updateTab(memory, id, { title })),
    [change],
  )

  const target = (input: string) => previewTarget(input, refused, { anyHost: native })

  const reload = (id: string) => {
    if (native) {
      controllers.current.get(id)?.reload(false)
      return
    }
    setNotices((current) => ({ ...current, [id]: undefined }))
    setReloads((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
  }

  const navigate = (input: string) => {
    const result = target(input)
    if (result._tag === "Refused") {
      setError(result.reason)
      return
    }
    setError(undefined)
    const current = activeTab(latest.current)
    if (current === undefined) {
      change((memory) => openTab(memory, result.url))
      return
    }
    if (current.url === result.url) return reload(current.id)
    change((memory) => updateTab(memory, current.id, { url: result.url, title: null }))
    if (!native) reload(current.id)
  }

  const show = (input: string) => {
    const result = target(input)
    if (result._tag === "Refused") {
      setError(result.reason)
      return
    }
    setError(undefined)
    const showing = latest.current.tabs.find((each) => each.url === result.url)
    change((memory) => openUrl(memory, result.url))
    if (showing !== undefined) reload(showing.id)
  }
  const showRequested = useEffectEvent(show)
  const openRequestedTab = useEffectEvent((url: string) => {
    const result = target(url)
    if (result._tag === "Url") change((memory) => openTab(memory, result.url))
  })

  useEffect(() => {
    const take = () => {
      const request = takePreviewRequest(sessionId)
      if (request !== undefined) showRequested(request.url)
    }
    take()
    return onPreviewPending(sessionId, take)
  }, [sessionId])

  useEffect(() => {
    if (bridge === undefined) return
    const stopTabs = bridge.onOpenTab(({ url }) => openRequestedTab(url))
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopDownloads = bridge.onDownload(({ fileName }) => {
      setDownload(fileName)
      clearTimeout(timer)
      timer = setTimeout(() => setDownload(undefined), DOWNLOAD_NOTICE_MS)
    })
    return () => {
      stopTabs()
      stopDownloads()
      clearTimeout(timer)
    }
  }, [bridge])

  useEffect(() => {
    if (visible) onSeen()
  }, [visible, onSeen])

  const checkFrame = async (id: string, loaded: string) => {
    const exit = await probe({ payload: { url: loaded, embedder: window.location.origin } })
    const notice = Exit.isSuccess(exit) && exit.value._tag !== "Ok" ? exit.value : undefined
    setNotices((current) => ({ ...current, [id]: notice }))
  }

  const tabUrl = tab?.url ?? null
  const tabId = tab?.id
  const control = () => (tabId === undefined ? undefined : controllers.current.get(tabId))
  const live = (tab === undefined ? undefined : lives[tab.id]) ?? IDLE_TAB

  const errorCount = Object.entries(lives)
    .filter(([id]) => memory.tabs.some((each) => each.id === id))
    .reduce((total, [, each]) => total + each.issues.length, 0)
  useEffect(() => {
    setPageErrorCount(sessionId, errorCount)
  }, [sessionId, errorCount])
  useEffect(() => () => setPageErrorCount(sessionId, 0), [sessionId])

  const livesRef = useRef(lives)
  useLayoutEffect(() => {
    livesRef.current = lives
  })
  const currentPage = () => {
    const current = activeTab(latest.current)
    if (current === undefined || current.url === null) return undefined
    return {
      url: current.url,
      live: livesRef.current[current.id] ?? IDLE_TAB,
      control: controllers.current.get(current.id),
    }
  }
  const execute = useEffectEvent(
    async (action: PreviewAgentAction): Promise<PreviewAgentOutcome> => {
      const done = (text: string, png: string | null = null): PreviewAgentOutcome => ({
        _tag: "Done",
        text,
        png,
      })
      const refuse = (reason: string): PreviewAgentOutcome => ({ _tag: "Refused", reason })
      const desktopOnly = (what: string) =>
        refuse(
          `${what} needs Humanity's desktop app: in a web browser the Browser shows pages in a frame it can't read.`,
        )
      if (action._tag === "Navigate") {
        const result = target(action.url)
        if (result._tag === "Refused") return refuse(result.reason)
        show(action.url)
        const started = Date.now()
        await wait(400)
        while (Date.now() - started < NAVIGATE_WAIT_MS) {
          const page = currentPage()
          if (
            page !== undefined &&
            !page.live.loading &&
            (!native || page.control?.guestId() !== undefined)
          ) {
            break
          }
          await wait(200)
        }
        const page = currentPage()
        if (page === undefined) return refuse("The page did not open.")
        if (page.live.failure !== undefined) {
          return done(`${page.live.failure.url} did not load: ${page.live.failure.description}.`)
        }
        const tabTitle = activeTab(latest.current)?.title
        const issues = page.live.issues.length
        return done(
          [
            `Opened ${page.url}${tabTitle === null || tabTitle === undefined || tabTitle === "" ? "" : ` (${tabTitle})`} in the thread's Browser.`,
            native
              ? issues === 0
                ? "The page logged no errors so far."
                : `The page has ${plural(issues, "error")} already: preview_console_errors lists them.`
              : "This is Humanity in a web browser: reading the page's errors, screenshots and inspecting it need the desktop app.",
          ].join(" "),
        )
      }
      if (action._tag === "Record" && !action.on) {
        const saved = await recorder.finishForAgent()
        if (saved === undefined) return refuse("Nothing is being recorded.")
        return saved._tag === "Saved"
          ? done(`Recorded the page. The video is ${saved.path}`)
          : refuse(saved._tag === "Failed" ? saved.reason : "The recording was not saved.")
      }
      const page = currentPage()
      if (page === undefined)
        return refuse("The Browser shows no page. preview_navigate opens one.")
      if (action._tag === "Resize") {
        const viewport: PreviewViewport =
          action.device !== null
            ? { _tag: "device", id: action.device, landscape: action.landscape }
            : action.width !== null && action.height !== null
              ? freeViewport(action.width, action.height)
              : FILL_VIEWPORT
        const shown = activeTab(latest.current)
        if (shown !== undefined) change((memory) => updateTab(memory, shown.id, { viewport }))
        const size = viewportSize(viewport)
        return done(
          size === undefined
            ? "The page fills the Browser."
            : `The page is ${size.width}×${size.height}.`,
        )
      }
      if (!native || bridge === undefined) {
        return desktopOnly(
          action._tag === "Issues"
            ? "Reading the page's errors"
            : action._tag === "Screenshot"
              ? "A screenshot"
              : action._tag === "Act"
                ? "Using the page"
                : action._tag === "WaitFor"
                  ? "Waiting for the page"
                  : action._tag === "Record"
                    ? "Recording the page"
                    : "Inspecting the page",
        )
      }
      const control = page.control
      const guest = control?.guestId()
      if (control === undefined || guest === undefined) {
        return refuse("The page is still loading. Try again in a moment.")
      }
      switch (action._tag) {
        case "Issues": {
          const report = issuesReport(page.url, page.live.issues, action.since, action.kind)
          if (action.clear) control.clearErrors(page.live.issues.at(-1)?.id)
          return done(action.clear ? `${report}\nThe list was cleared.` : report)
        }
        case "Screenshot": {
          let rect: { x: number; y: number; width: number; height: number } | undefined
          if (action.selector !== null) {
            const box = (await control.execute(rectScript(action.selector))) as typeof rect | null
            if (box === null || box === undefined) {
              return refuse(`Nothing on ${page.url} matches "${action.selector}".`)
            }
            await wait(150)
            const zoom = control.zoom()
            rect = {
              x: box.x * zoom,
              y: box.y * zoom,
              width: Math.max(1, box.width * zoom),
              height: Math.max(1, box.height * zoom),
            }
          }
          const png = await bridge.capture(
            guest,
            rect === undefined ? { fullPage: action.fullPage } : { rect },
          )
          const size = pngSize(png)
          const what =
            action.selector !== null
              ? `"${action.selector}"`
              : action.fullPage
                ? "the whole page"
                : "the visible part"
          return done(
            `Captured ${what} of ${page.url}${size === undefined ? "" : `, ${size.width}×${size.height}`}.`,
            toBase64(png),
          )
        }
        case "Act": {
          const { act } = action
          if (!isLoopbackHost(new URL(page.url).hostname)) {
            return refuse("Only local pages can be used this way.")
          }
          const result = (await control.execute(actScript(act))) as ActResult
          if (result.kind === "missing") {
            return refuse(`Nothing on ${page.url} matches "${act.selector ?? ""}".`)
          }
          if (result.kind === "refused") return refuse(`Nothing was done. ${result.reason}`)
          await wait(ACT_SETTLE_MS)
          const after = currentPage()
          const fresh = (after?.live.issues.length ?? 0) - page.live.issues.length
          return done(
            [
              `${describePreviewAct(act)}: done.`,
              ...(after !== undefined && after.url !== page.url
                ? [`The page is now ${after.url}.`]
                : []),
              ...(fresh > 0
                ? [`It logged ${plural(fresh, "error")}: preview_console_errors lists them.`]
                : []),
            ].join(" "),
          )
        }
        case "WaitFor": {
          const what = [
            ...(action.selector === null ? [] : [`"${action.selector}"`]),
            ...(action.text === null ? [] : [`the text "${action.text}"`]),
          ].join(" with ")
          const started = Date.now()
          while (Date.now() - started < action.timeoutMs) {
            const present = await control
              .execute(presenceScript(action.selector, action.text))
              .catch(() => action.gone)
            if (typeof present === "string") return refuse(present)
            if ((present === true) !== action.gone) {
              return done(`${what} is ${action.gone ? "gone" : "there"}.`)
            }
            await wait(200)
          }
          return refuse(
            `${what} was ${action.gone ? "still" : "not"} there after ${action.timeoutMs / 1000} seconds.`,
          )
        }
        case "Record": {
          const shown = activeTab(latest.current)
          if (shown === undefined) return refuse("The Browser shows no page.")
          const problem = await recorder.start(guest, shown.id, true)
          return problem === undefined
            ? done(`Recording ${page.url}, for up to two minutes. \`stop\` saves it.`)
            : refuse(problem)
        }
        case "Inspect": {
          const inspection = (await control.execute(inspectScript(action.selector))) as Inspection
          return done(formatInspection(inspection))
        }
      }
    },
  )
  useEffect(() => registerPreviewExecutor(sessionId, (action) => execute(action)), [sessionId])

  const snapshot = useEffectEvent(async () => {
    const guest = control()?.guestId()
    if (bridge === undefined || guest === undefined || tabUrl === null) return undefined
    const png = await bridge.capture(guest).catch(() => undefined)
    return png === undefined ? undefined : shotOf(png, tabUrl)
  })
  const { working, lastResultId } = browser
  useEffect(() => {
    if (!working) return
    let current = true
    void snapshot().then((shot) => {
      if (shot === undefined) return
      if (current) keepTurnStart(sessionId, shot)
      else URL.revokeObjectURL(shot.image)
    })
    return () => {
      current = false
    }
  }, [working, sessionId])
  const seenResult = useRef(lastResultId)
  useEffect(() => {
    if (lastResultId === seenResult.current) return
    seenResult.current = lastResultId
    if (lastResultId === undefined || !hasTurnStart(sessionId)) return
    void snapshot().then((shot) => {
      if (shot === undefined) dropTurnStart(sessionId)
      else keepTurnEnd(sessionId, lastResultId, shot)
    })
  }, [lastResultId, sessionId])
  const stage = useEffectEvent((): PageStage => ({
    url: () => activeTab(latest.current)?.url ?? null,
    capture: async () => {
      const page = currentPage()
      const guest = page?.control?.guestId()
      if (bridge === undefined || page?.control === undefined || guest === undefined) {
        throw new Error("The Browser shows no page.")
      }
      await page.control.execute(HOLD_STILL_SCRIPT)
      const frame = (await page.control.execute(FRAME_SCRIPT)) as PageFrame
      const png = await bridge.capture(guest)
      const size = pngSize(png)
      const network = filterPageIssues(page.live.issues, "network").length
      return {
        png,
        frame: {
          ...frame,
          scale: Math.round(((size?.width ?? frame.width) / frame.width) * 100) / 100,
        },
        consoleErrors: page.live.issues.length - network,
        networkErrors: network,
      }
    },
    match: async (frame) => {
      const current = activeTab(latest.current)
      if (current === undefined || current.url === null) {
        throw new Error("The Browser shows no page.")
      }
      const id = current.id
      const url = onServer(current.url, pathOf(frame.url))
      change((memory) =>
        updateTab(memory, id, { url, viewport: freeViewport(frame.width, frame.height) }),
      )
      const started = Date.now()
      await wait(400)
      while (Date.now() - started < NAVIGATE_WAIT_MS && currentPage()?.live.loading !== false) {
        await wait(100)
      }
      const page = currentPage()
      if (page?.live.failure !== undefined) {
        throw new Error(`The page did not load: ${page.live.failure.description}.`)
      }
      await page?.control?.execute(settleScript(frame.scrollX, frame.scrollY))
    },
  }))
  const showsPage = native && tabUrl !== null
  useEffect(
    () => (showsPage ? registerStage(sessionId, stage()) : undefined),
    [showsPage, sessionId],
  )

  const visualChecks = useTool("visualChecks")
  const openVisual = (more: Partial<VisualRequest> = {}) =>
    visualPanel.show({ sessionId, ...more }, { beside: true })
  const steps = useStepRecorder(control, ({ steps, left }) =>
    openVisual({ view: "steps", steps, left }),
  )

  const adjust = async () => {
    const page = control()
    if (page === undefined || onCapture === undefined) return
    if (adjusting) {
      await page.execute(FINISH_ADJUST_SCRIPT).catch(() => undefined)
      return
    }
    setError(undefined)
    setAdjusting(true)
    page.focus()
    try {
      const adjustment = (await page.execute(ADJUST_SCRIPT)) as Adjustment | null
      if (adjustment !== null) {
        const what = plural(adjustment.elements.length, "element")
        onCapture.block(adjustmentMessage(adjustment), {
          kind: "element",
          title: "Layout change",
          detail: what,
        })
        setAdded({ what: "Layout change", url: tabUrl })
      }
    } catch (cause) {
      fail(cause)
    } finally {
      setAdjusting(false)
    }
  }

  const reportBug = async () => {
    const guest = control()?.guestId()
    const png =
      bridge === undefined || guest === undefined
        ? undefined
        : await bridge.capture(guest).catch(() => undefined)
    const size = tab === undefined ? undefined : viewportSize(tab.viewport)
    bugReportPanel.show(
      {
        sessionId,
        from: pageReport(
          tabUrl ?? "",
          size === undefined ? undefined : `${size.width}×${size.height}`,
          live.issues,
        ),
        ...(png === undefined ? {} : { screenshot: await imageFile(png, "bug") }),
      },
      { beside: true },
    )
  }

  const pageTabs = memory.tabs.filter((each) => each.url !== null)

  const fail = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : "The page could not be captured.")

  const pick = async () => {
    const page = control()
    if (page === undefined || onCapture === undefined) return
    if (picking) {
      setPicking(false)
      await page.execute(CANCEL_PICK_SCRIPT).catch(() => undefined)
      return
    }
    setError(undefined)
    setPicking(true)
    page.focus()
    try {
      const picked = (await page.execute(PICKER_SCRIPT)) as PickedElement | null
      if (picked !== null) {
        onCapture.block(formatPickedElement(picked), {
          kind: "element",
          title: "Picked element",
          detail: picked.react?.name ?? picked.label,
        })
        setAdded({ what: picked.react?.name ?? picked.label, url: tabUrl })
      }
    } catch (cause) {
      fail(cause)
    } finally {
      setPicking(false)
    }
  }

  const screenshot = async (annotate: boolean) => {
    const guest = control()?.guestId()
    if (bridge === undefined || guest === undefined || onCapture === undefined) return
    setError(undefined)
    setCapturing(true)
    try {
      const png = await bridge.capture(guest)
      if (annotate) {
        setAnnotating(URL.createObjectURL(new Blob([png.slice()], { type: "image/png" })))
      } else {
        onCapture.attach([await imageFile(png, "screenshot")])
        setAdded({ what: "Screenshot", url: tabUrl })
      }
    } catch (cause) {
      fail(cause)
    } finally {
      setCapturing(false)
    }
  }

  const record = () => {
    if (recorder.state._tag === "Recording") return recorder.stop()
    const guest = control()?.guestId()
    if (guest !== undefined && tab !== undefined) void recorder.start(guest, tab.id)
  }

  const closeAnnotation = () => {
    if (annotating !== undefined) URL.revokeObjectURL(annotating)
    setAnnotating(undefined)
  }

  const newTab = () =>
    change((memory) => {
      const blank = memory.tabs.find((each) => each.url === null)
      return blank === undefined ? openTab(memory) : { ...memory, active: blank.id }
    })

  const onKeyDown = (event: KeyboardEvent) => {
    if (native && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault()
      setFinding(true)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <h2 className="sr-only">Browser</h2>
      <Toolbar
        key={`${tab?.id}:${tabUrl}`}
        url={tabUrl}
        native={native}
        suggestions={[
          ...new Set([...servers.map((server) => server.url), ...offers.map((offer) => offer.url)]),
        ]}
        error={error !== undefined}
        onSubmit={navigate}
        leading={
          native && tabUrl !== null ? (
            <NavigationButtons live={live} control={control} />
          ) : (
            <Hint label="Reload">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={tabUrl === null}
                onClick={() => (tab === undefined || tabUrl === null ? undefined : reload(tab.id))}
                aria-label="Reload"
              >
                <RotateCw />
              </Button>
            </Hint>
          )
        }
      >
        <BrowserMenu
          tab={tab}
          url={tabUrl}
          page={
            native && tabUrl !== null
              ? {
                  live,
                  control,
                  recording: recorder.elapsed !== undefined,
                  onRecord: record,
                  onFind: () => setFinding(true),
                  onClearData: () => {
                    void bridge?.clearData().then(() => control()?.reload(true))
                  },
                }
              : undefined
          }
          onNewTab={newTab}
          onVisual={visualChecks ? () => openVisual() : undefined}
          onReport={tabUrl === null ? undefined : () => void reportBug()}
          recordingSteps={steps.count !== undefined}
          onRecordSteps={
            showsPage && visualChecks
              ? () => void (steps.count === undefined ? steps.start(tabUrl) : steps.stop())
              : undefined
          }
          onZoom={(zoom) =>
            tab !== undefined && change((memory) => updateTab(memory, tab.id, { zoom }))
          }
          onViewport={(viewport) =>
            tab !== undefined && change((memory) => updateTab(memory, tab.id, { viewport }))
          }
          onOpenOutside={openOutside}
        />
      </Toolbar>
      {memory.tabs.length > 1 && (
        <TabStrip
          tabs={memory.tabs}
          active={memory.active}
          icons={
            new Map(
              Object.entries(lives).flatMap(([id, each]) =>
                each.favicon === undefined ? [] : [[id, each.favicon]],
              ),
            )
          }
          onSelect={(id) => change((memory) => ({ ...memory, active: id }))}
          onClose={(id) => change((memory) => closeTab(memory, id))}
          onNew={newTab}
        />
      )}
      <PaneWell>
        <AnnotateDialog
          key={annotating ?? "none"}
          image={annotating}
          onAttach={(file) => {
            onCapture?.attach([file])
            setAdded({ what: "Drawing", url: tabUrl })
          }}
          onClose={closeAnnotation}
        />
        {native && finding && tabUrl !== null && (
          <FindBar key={tab?.id} live={live} control={control} onClose={() => setFinding(false)} />
        )}
        {showsPage && added?.what === "Screenshot" && added.url === tabUrl && (
          <ToolOffer
            tool="visualChecks"
            icon={<Columns2 />}
            action="Try it"
            onTurnedOn={() => openVisual()}
            className="border-b py-0.5 pr-1.5 pl-3"
          >
            See this page before and after a change, side by side.
          </ToolOffer>
        )}
        {error !== undefined && (
          <p role="alert" className="border-b px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}
        <RecordingNotice
          state={recorder.state}
          onReveal={(path) => void bridge?.reveal(path)}
          onAdd={
            onCapture === undefined
              ? undefined
              : (path) => onCapture.block(recordingMessage(path, tabUrl))
          }
          onDismiss={recorder.dismiss}
        />
        {native && tabUrl !== null && live.issues.length > 0 && (
          <IssuesDrawer
            key={tab?.id}
            url={tabUrl}
            issues={live.issues}
            onAdd={
              onCapture === undefined
                ? undefined
                : (text, label) => {
                    onCapture.block(text, label)
                    setAdded({ what: "Errors", url: tabUrl })
                  }
            }
            onClear={() => control()?.clearErrors()}
          />
        )}
        {download !== undefined && (
          <p
            role="status"
            className="flex items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-xs"
          >
            <Download className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">
              {download} opens in your browser: the Browser doesn't save downloads.
            </span>
            <Hint label="Dismiss">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss"
                onClick={() => setDownload(undefined)}
              >
                <X />
              </Button>
            </Hint>
          </p>
        )}
        {native ? (
          <div className="relative min-h-0 flex-1">
            {live.loading && tabUrl !== null && (
              <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-primary/20">
                <div className="h-full w-1/3 animate-[browser-loading_1.2s_ease-in-out_infinite] bg-primary" />
              </div>
            )}
            {pageTabs.map((each) => (
              <div
                key={each.id}
                className={cn(
                  "absolute inset-0 flex flex-col",
                  each.id !== memory.active && "pointer-events-none invisible",
                )}
              >
                <ViewportFrame
                  viewport={each.viewport}
                  zoom={each.zoom}
                  onViewportChange={(viewport) =>
                    change((memory) => updateTab(memory, each.id, { viewport }))
                  }
                >
                  {(scale) => (
                    <WebviewTab
                      tabId={each.id}
                      url={each.url ?? "about:blank"}
                      zoom={scale}
                      onLive={onLive}
                      onNavigated={onNavigated}
                      onTitle={onTitle}
                      register={register}
                    />
                  )}
                </ViewportFrame>
                <PageTrouble
                  live={lives[each.id] ?? IDLE_TAB}
                  onRetry={() => controllers.current.get(each.id)?.reload(false)}
                />
              </div>
            ))}
            {(tab === undefined || tabUrl === null) && (
              <div className="absolute inset-0 flex bg-background">
                <Offers
                  offers={offers}
                  servers={servers}
                  terminalNames={terminalNames}
                  onOpen={show}
                />
              </div>
            )}
          </div>
        ) : tab === undefined || tabUrl === null ? (
          <Offers offers={offers} servers={servers} terminalNames={terminalNames} onOpen={show} />
        ) : (
          <ViewportFrame
            viewport={tab.viewport}
            zoom={tab.zoom}
            onViewportChange={(viewport) =>
              change((memory) => updateTab(memory, tab.id, { viewport }))
            }
          >
            <iframe
              key={`${tab.id}:${reloads[tab.id] ?? 0}`}
              src={tabUrl}
              title={`Preview of ${tabUrl}`}
              sandbox={SANDBOX}
              onLoad={() => void checkFrame(tab.id, tabUrl)}
              className="h-full w-full border-0 bg-white"
            />
          </ViewportFrame>
        )}
      </PaneWell>
      {tabUrl !== null &&
        tab !== undefined &&
        (native ? (
          <PaneFooter className="@container/capture gap-0.5">
            <span role="status" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {picking
                ? "Click something on the page"
                : adjusting
                  ? "Pick elements and drag them, then press Done"
                  : capturing
                    ? "Taking the picture…"
                    : added === undefined || added.url !== tabUrl
                      ? ""
                      : `${added.what} added`}
            </span>
            {steps.count !== undefined && (
              <Button size="sm" variant="outline" onClick={() => void steps.stop()}>
                <Square />
                Stop after {plural(steps.count, "step")}
              </Button>
            )}
            <CaptureTools
              adjusting={adjusting}
              onAdjust={visualChecks ? () => void adjust() : undefined}
              canAttach={onCapture !== undefined}
              recording={recorder.elapsed}
              onRecord={record}
              picking={picking}
              busy={capturing}
              onPick={() => void pick()}
              onScreenshot={() => void screenshot(false)}
              onAnnotate={() => void screenshot(true)}
            />
          </PaneFooter>
        ) : (
          <FrameFooter url={tabUrl} notice={notices[tab.id]} />
        ))}
    </div>
  )
}

const recordingMessage = (path: string, url: string | null) =>
  `A screen recording${url === null ? "" : ` of ${url}`} is saved at \`${path}\` (WebM video).`

function RecordingNotice({
  state,
  onReveal,
  onAdd,
  onDismiss,
}: {
  readonly state: RecorderState
  readonly onReveal: (path: string) => void
  readonly onAdd: ((path: string) => void) | undefined
  readonly onDismiss: () => void
}) {
  if (state._tag === "Idle" || state._tag === "Recording") return null
  return (
    <p
      role="status"
      className={cn(
        "flex items-center gap-2 border-b px-3 py-1.5 text-xs",
        state._tag === "Failed" ? "bg-destructive/10" : "bg-muted/50",
      )}
    >
      <Video className="size-3.5 shrink-0 text-muted-foreground" />
      <span
        className="min-w-0 flex-1 truncate"
        title={state._tag === "Saved" ? state.path : undefined}
      >
        {state._tag === "Saving"
          ? "Saving the recording…"
          : state._tag === "Saved"
            ? `Recording saved: ${state.path}`
            : `The recording failed: ${state.reason}`}
      </span>
      {state._tag === "Saved" && (
        <>
          {onAdd !== undefined && (
            <Button variant="ghost" size="xs" onClick={() => onAdd(state.path)}>
              Add to message
            </Button>
          )}
          <Button variant="ghost" size="xs" onClick={() => void copyToClipboard(state.path)}>
            Copy path
          </Button>
          <Button variant="ghost" size="xs" onClick={() => onReveal(state.path)}>
            Reveal
          </Button>
        </>
      )}
      {state._tag !== "Saving" && (
        <Hint label="Dismiss">
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
            <X />
          </Button>
        </Hint>
      )}
    </p>
  )
}

function PageTrouble({ live, onRetry }: { readonly live: TabLive; readonly onRetry: () => void }) {
  if (live.failure === undefined && !live.crashed) return null
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/95 p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <TriangleAlert className="size-6 text-warning" />
        <p className="text-sm font-medium">
          {live.crashed ? "This page crashed" : "This page didn't load"}
        </p>
        {live.failure !== undefined && (
          <p className="text-xs break-all text-muted-foreground">
            {live.failure.description}
            <br />
            {live.failure.url}
          </p>
        )}
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RotateCw />
          {live.crashed ? "Reload" : "Try again"}
        </Button>
      </div>
    </div>
  )
}

function Toolbar({
  url,
  native,
  suggestions,
  error,
  onSubmit,
  leading,
  children,
}: {
  readonly url: string | null
  readonly native: boolean
  readonly suggestions: ReadonlyArray<string>
  readonly error: boolean
  readonly onSubmit: (input: string) => void
  readonly leading: ReactNode
  readonly children?: ReactNode
}) {
  const [draft, setDraft] = useState(url ?? "")
  const listId = useId()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit(draft)
  }
  return (
    <form
      onSubmit={submit}
      className="flex h-10 shrink-0 items-center gap-1 pr-1.5 pl-1 **:data-[slot=button]:rounded-[10px]"
    >
      {leading}
      <Input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        list={listId}
        placeholder={native ? "localhost:3000 or any address" : "localhost:3000"}
        aria-label="Address"
        aria-invalid={error}
        spellCheck={false}
        autoComplete="off"
        className="h-7 min-w-0 flex-1 rounded-[10px] border-transparent bg-muted font-mono text-xs md:text-xs dark:bg-popover"
      />
      <datalist id={listId}>
        {suggestions.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
      {children}
    </form>
  )
}

function FrameFooter({
  url,
  notice,
}: {
  readonly url: string
  readonly notice: PreviewProbe | undefined
}) {
  const trouble = notice !== undefined && notice._tag !== "Ok" ? notice.reason : undefined
  return (
    <PaneFooter>
      {trouble !== undefined && <TriangleAlert className="size-3.5 shrink-0 text-warning" />}
      <span
        role="status"
        title={trouble ?? "Screenshots and DevTools need the desktop app."}
        className="line-clamp-2 min-w-0 flex-1 py-0.5 text-xs text-muted-foreground"
      >
        {trouble ?? "Blank? Some pages refuse to show here."}
      </span>
      <Button
        size="sm"
        variant={trouble === undefined ? "ghost" : "default"}
        onClick={() => openOutside(url)}
      >
        Open in my browser
      </Button>
    </PaneFooter>
  )
}

function Offers({
  offers,
  servers,
  terminalNames,
  onOpen,
}: {
  readonly offers: ReadonlyArray<OfferedUrl>
  readonly servers: ReadonlyArray<LocalServer>
  readonly terminalNames: ReadonlyMap<string, string>
  readonly onOpen: (url: string) => void
}) {
  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewportClassName="[&>div]:flex! [&>div]:min-h-full [&>div]:flex-col"
    >
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Globe />
          </EmptyMedia>
          <EmptyTitle>Preview a local app</EmptyTitle>
          <EmptyDescription>
            {offers.length === 0 && servers.length === 0
              ? "Type an address, like localhost:3000. Running servers show up here."
              : "Pick a running server or address."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-md">
          <ServerList servers={servers} terminalNames={terminalNames} onOpen={onOpen} />
        </EmptyContent>
        {offers.length > 0 && (
          <EmptyContent className="max-w-md">
            <h3 className="w-full text-left text-xs font-medium text-muted-foreground">
              Printed addresses
            </h3>
            <ul className="flex w-full flex-col gap-1">
              {offers.map((offer) => (
                <li key={offer.url}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-start font-mono text-xs"
                    onClick={() => onOpen(offer.url)}
                  >
                    <span className="truncate">{offer.url}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </EmptyContent>
        )}
      </Empty>
    </ScrollArea>
  )
}
