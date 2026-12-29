import { useAtomValue } from "@effect/atom-react"
import {
  isolatedPartition,
  type LocalServer,
  previewTarget,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useEffectEvent, useId, useState } from "react"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { refusedPorts } from "@/features/browser/browser"
import { desktopPreview } from "@/features/browser/desktop"
import { useLocalServers } from "@/features/browser/ServerList"
import { terminalsAtom } from "@/features/terminal/atoms"
import { pathOf, VIEWPORTS } from "@/features/visual/flow"
import { SyncedPages } from "@/features/visual/SyncedPages"
import { daemonAddress } from "@/lib/connection"
import { dialogState } from "@/lib/dialogState"
import { sameServer } from "./previews.ts"

export interface ArenaPreviewRequest {
  readonly groupId: string
  readonly runs: ReadonlyArray<{ readonly session: Session; readonly name: string }>
}

export const arenaPreviewDialog = dialogState<ArenaPreviewRequest>()

export function ArenaPreviewDialog() {
  return (
    <FeatureDialog
      state={arenaPreviewDialog}
      title="Compare the runs side by side"
      description="Each run's own server, at the same page and size. Cookies and storage are kept apart, and forgotten when you close the app."
      className="h-[88vh] max-h-[88vh] w-[min(96vw,1400px)] max-w-none sm:max-w-none"
    >
      {(request) => <Setup key={request.groupId} request={request} />}
    </FeatureDialog>
  )
}

const useServerOf = (sessionId: SessionId, servers: ReadonlyArray<LocalServer>) => {
  const terminals = useAtomValue(terminalsAtom(JSON.stringify({ _tag: "Session", sessionId })))
  if (!AsyncResult.isSuccess(terminals)) return undefined
  const own = new Set<string>(terminals.value.map((terminal) => terminal.id))
  return servers.find((server) => server.terminalId !== null && own.has(server.terminalId))?.url
}

function Setup({ request }: { readonly request: ArenaPreviewRequest }) {
  const servers = useLocalServers(true)
  const [found, setFound] = useState<Readonly<Record<string, string>>>({})
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({})
  const [size, setSize] = useState<(typeof VIEWPORTS)[number]["id"]>("desktop")
  const [shown, setShown] = useState<Readonly<Record<string, string | undefined>>>()
  const [error, setError] = useState<string>()

  if (desktopPreview() === undefined) {
    return (
      <p className="well px-4 py-10 text-center text-2sm text-pretty text-muted-foreground smooth-16">
        Keeping the runs&apos; cookies apart needs the desktop app. In a web browser, open each run
        in its own private window.
      </p>
    )
  }
  const viewport = VIEWPORTS.find((each) => each.id === size) ?? VIEWPORTS[0]
  const valueOf = (id: string) => typed[id] ?? found[id] ?? ""

  const open = () => {
    const refused = refusedPorts(window.location, daemonAddress())
    const urls: Record<string, string | undefined> = {}
    for (const { session, name } of request.runs) {
      const value = valueOf(session.id).trim()
      if (value === "") {
        urls[session.id] = undefined
        continue
      }
      const target = previewTarget(value, refused, { anyHost: true })
      if (target._tag === "Refused") return setError(`${name}: ${target.reason}`)
      urls[session.id] = target.url
    }
    if (sameServer(Object.values(urls))) {
      return setError("Two runs have the same address, so you would compare a run with itself.")
    }
    if (Object.values(urls).every((url) => url === undefined)) {
      return setError("Start a server in at least one run, or type its address.")
    }
    setError(undefined)
    setShown(urls)
  }

  if (shown !== undefined) {
    return (
      <Pages
        request={request}
        urls={shown}
        viewport={viewport}
        onBack={() => setShown(undefined)}
      />
    )
  }
  return (
    <>
      <div className="well flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 smooth-16">
        {request.runs.map(({ session, name }) => (
          <Address
            key={session.id}
            name={name}
            sessionId={session.id}
            servers={servers}
            value={valueOf(session.id)}
            onFound={(url) =>
              setFound((current) =>
                current[session.id] === url ? current : { ...current, [session.id]: url },
              )
            }
            onChange={(url) => setTyped((current) => ({ ...current, [session.id]: url }))}
          />
        ))}
        <div className="flex items-center gap-3 text-2sm">
          <span className="w-40 shrink-0">Size</span>
          <Choice
            label="Size"
            value={size}
            onChange={setSize}
            options={VIEWPORTS.map(({ id, label, width, height }) => ({
              value: id,
              label: `${label}, ${width}×${height}`,
            }))}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Servers started in a run&apos;s terminals are filled in. One left empty is shown as
          missing.
        </p>
      </div>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <div className="flex justify-end p-1.5 pt-3">
        <Button onClick={open}>Open the pages</Button>
      </div>
    </>
  )
}

function Address({
  name,
  sessionId,
  servers,
  value,
  onFound,
  onChange,
}: {
  readonly name: string
  readonly sessionId: SessionId
  readonly servers: ReadonlyArray<LocalServer>
  readonly value: string
  readonly onFound: (url: string) => void
  readonly onChange: (url: string) => void
}) {
  const id = useId()
  const server = useServerOf(sessionId, servers)
  const found = useEffectEvent(onFound)
  useEffect(() => {
    if (server !== undefined) found(server)
  }, [server])
  return (
    <div className="flex items-center gap-3 text-2sm">
      <label htmlFor={id} className="w-40 shrink-0 truncate">
        {name}
      </label>
      <Input
        id={id}
        className="font-mono text-xs md:text-xs"
        placeholder={server ?? "localhost:3000"}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

function Pages({
  request,
  urls,
  viewport,
  onBack,
}: {
  readonly request: ArenaPreviewRequest
  readonly urls: Readonly<Record<string, string | undefined>>
  readonly viewport: (typeof VIEWPORTS)[number]
  readonly onBack: () => void
}) {
  const [pages] = useState(() =>
    request.runs.map(({ session, name }) => ({
      id: session.id as string,
      label: name,
      server: urls[session.id],
      width: viewport.width,
      height: viewport.height,
      partition: isolatedPartition(session.id),
    })),
  )
  const first = Object.values(urls).find((url) => url !== undefined)
  return (
    <>
      <div className="px-1.5 pb-2">
        <Button size="xs" variant="muted" onClick={onBack}>
          Change the addresses
        </Button>
      </div>
      <SyncedPages pages={pages} initialPath={first === undefined ? "/" : pathOf(first)} />
    </>
  )
}
