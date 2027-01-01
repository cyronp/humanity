import { useAtomValue } from "@effect/atom-react"
import { SessionId } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { X } from "lucide-react"
import {
  Fragment,
  type SyntheticEvent,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { AsyncView } from "@/components/AsyncView"
import { IconButton } from "@/components/IconButton"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useSidebarYields } from "@/components/ui/sidebar"
import { AppHeaderHost } from "@/features/layout/AppHeader"
import { OuterEdge, SharedWindow, useSharesWindow } from "@/features/layout/pane"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { useProject } from "@/features/projects/useProject"
import { allSessionsAtom } from "@/features/session/atoms"
import { LiveSession } from "@/features/session/LiveSession"
import type { WorkspaceSearch } from "@/features/session/Workspace"
import { useIsBelowWidth } from "@/hooks/use-below-width"
import { ActivePane } from "@/lib/activePane"
import { useStoredWidth } from "@/lib/resize"
import { shortcutLabel } from "@/lib/shortcuts"
import { useShortcut } from "@/lib/useShortcut"
import {
  aloneSearch,
  besideAloneSearch,
  nextSlots,
  settledSearch,
  shareOf,
  type Slot,
  SPLIT_MIN_WINDOW,
  swappedSearch,
  threadsOf,
  type ThreadSearch,
} from "./panes.ts"
import { setShownThreads } from "./shownThreads.ts"

const THREAD = "/projects/$projectId/sessions/$sessionId"
const PANE_MIN_WIDTH = 320
const DIVIDER_WIDTH = 6
const NO_COMMANDS: ReadonlyArray<PaletteCommand> = []

const onCloseButton = ({ target }: SyntheticEvent) =>
  target instanceof Element && target.closest("[data-close-pane]") !== null

export function ThreadPanes({
  projectId,
  sessionId,
  search,
}: {
  readonly projectId: string
  readonly sessionId: string
  readonly search: ThreadSearch
}) {
  const navigate = useNavigate()
  const sessions = useAtomValue(allSessionsAtom)
  const known = AsyncResult.isSuccess(sessions) ? sessions.value : undefined
  const sessionOf = (thread: string) => known?.find(({ id }) => id === thread)
  const projectOf = (thread: string) =>
    thread === sessionId ? projectId : sessionOf(thread)?.projectId

  const [slots, setSlots] = useState<ReadonlyArray<Slot>>([])
  const threads = threadsOf(
    sessionId,
    search,
    slots.map(({ thread }) => thread),
  ).filter(
    (thread) => thread === sessionId || known === undefined || sessionOf(thread) !== undefined,
  )
  const next = nextSlots(slots, threads)
  if (next !== slots) setSlots(next)

  const fits = !useIsBelowWidth(SPLIT_MIN_WINDOW)
  const both = next.length > 1 && fits
  const beside = threads.find((thread) => thread !== sessionId)
  useSidebarYields(both)

  const onScreen = (both ? threads : [sessionId]).join(" ")
  useLayoutEffect(() => setShownThreads(onScreen.split(" ")), [onScreen])
  useLayoutEffect(() => () => setShownThreads([]), [])

  const settle = useEffectEvent(() => {
    void navigate({
      to: THREAD,
      params: { projectId, sessionId },
      search: settledSearch(sessionId, search, threads),
      replace: true,
    })
  })
  const unsettled =
    search.beside !== undefined && (search.beside === sessionId || threads.length === 1)
  useEffect(() => {
    if (unsettled) settle()
  }, [unsettled])

  const goBeside = (nextSearch: ThreadSearch, replace: boolean) => {
    const besideProject = beside === undefined ? undefined : projectOf(beside)
    if (beside === undefined || besideProject === undefined) return
    void navigate({
      to: THREAD,
      params: { projectId: besideProject, sessionId: beside },
      search: nextSearch,
      replace,
    })
  }
  const makeActive = () => goBeside(swappedSearch(sessionId, search), true)
  const close = (thread: string) => {
    if (thread === sessionId) goBeside(besideAloneSearch(search), false)
    else
      void navigate({
        to: THREAD,
        params: { projectId, sessionId },
        search: aloneSearch(search),
      })
  }

  const row = useRef<HTMLDivElement>(null)
  const goToOther = () => {
    const box = row.current?.querySelector<HTMLElement>("[data-pane=beside] [data-message-box]")
    if (box != null && !box.matches(":disabled")) return box.focus()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    makeActive()
  }
  useShortcut("thread.other", both ? goToOther : undefined)
  const latest = useRef({ goToOther, closeOther: () => undefined as void })
  useEffect(() => {
    latest.current = {
      goToOther,
      closeOther: () => (beside === undefined ? undefined : close(beside)),
    }
  })
  usePaletteCommands(
    "panes",
    useMemo(
      () =>
        !both
          ? NO_COMMANDS
          : [
              {
                id: "panes.other",
                title: "Go to the other thread",
                group: "View",
                shortcut: shortcutLabel("thread.other"),
                keywords: ["split", "side by side", "switch", "focus"],
                run: () => void window.setTimeout(() => latest.current.goToOther()),
              },
              {
                id: "panes.close",
                title: "Close the thread beside",
                group: "View",
                keywords: ["split", "side by side", "one"],
                run: () => latest.current.closeOther(),
              },
            ],
      [both],
    ),
  )

  // A panel of the app takes room from the threads too.
  const crowded = useSharesWindow()
  const edge = useContext(OuterEdge)
  const [storedShare, setShare] = useStoredWidth("humanity.threadSplit")
  const share = shareOf(storedShare)
  const firstPane = useRef<HTMLElement>(null)
  const room = () => (row.current?.clientWidth ?? 0) - DIVIDER_WIDTH

  return (
    <SharedWindow value={both || crowded}>
      <div ref={row} className="flex min-h-0 flex-1">
        {next.map(({ key, thread }, at) => {
          const active = thread === sessionId
          const onActive = (event: SyntheticEvent) => {
            if (!onCloseButton(event)) makeActive()
          }
          return (
            <Fragment key={key}>
              {both && at > 0 && (
                <div className="tray relative w-1.5 shrink-0 border-x">
                  <ResizeHandle
                    edge="end"
                    label="Resize the two threads"
                    min={PANE_MIN_WIDTH}
                    max={() => room() - PANE_MIN_WIDTH}
                    measure={() => firstPane.current?.offsetWidth ?? PANE_MIN_WIDTH}
                    onResize={(width) => setShare(width / room())}
                    onReset={() => setShare(null)}
                    className="-right-0.5"
                  />
                </div>
              )}
              <section
                ref={at === 0 ? firstPane : undefined}
                data-pane={active ? "active" : "beside"}
                aria-label={both ? `Thread: ${sessionOf(thread)?.title ?? ""}` : undefined}
                className={cn(
                  "relative flex min-w-0 flex-1 flex-col",
                  both && "min-w-[min(20rem,45%)]",
                  both &&
                    at > 0 &&
                    "animate-in fade-in-0 slide-in-from-right-3 duration-150 ease-out",
                  !active && !both && "hidden",
                )}
                style={both ? { flexGrow: at === 0 ? share : 1 - share } : undefined}
                onPointerDownCapture={active ? undefined : onActive}
                onFocusCapture={active ? undefined : onActive}
              >
                <OuterEdge value={(both ? at === next.length - 1 : active) ? edge : undefined}>
                  <ActivePane value={active}>
                    <AppHeaderHost
                      first={at === 0 || !both}
                      last={at === next.length - 1 || !both}
                      end={
                        both && (
                          <IconButton
                            data-close-pane
                            variant="ghost"
                            size="icon-sm"
                            label="Close this side"
                            side="bottom"
                            className="mr-[max(0px,calc(0.8125rem-var(--titlebar-controls)))] text-muted-foreground"
                            onClick={() => close(thread)}
                          >
                            <X />
                          </IconButton>
                        )
                      }
                    >
                      <ThreadPane
                        projectId={projectOf(thread)}
                        sessionId={thread}
                        file={active ? search.file : undefined}
                        message={active ? search.message : search.besideMessage}
                      />
                    </AppHeaderHost>
                  </ActivePane>
                </OuterEdge>
              </section>
            </Fragment>
          )
        })}
      </div>
    </SharedWindow>
  )
}

function ThreadPane({
  projectId,
  sessionId,
  file,
  message,
}: {
  readonly projectId: string | undefined
  readonly sessionId: string
  readonly file: string | undefined
  readonly message: string | undefined
}) {
  const project = useProject(projectId ?? "")
  const search = useMemo((): WorkspaceSearch => ({ file, message }), [file, message])
  if (projectId === undefined) return null
  return (
    <AsyncView result={project} errorTitle="Could not load the project">
      {(value) =>
        value === null ? (
          <p className="p-6 pt-14 text-2sm text-muted-foreground">This project does not exist.</p>
        ) : (
          <LiveSession project={value} sessionId={SessionId.make(sessionId)} search={search} />
        )
      }
    </AsyncView>
  )
}
