import { useAtomValue } from "@effect/atom-react"
import { isolatedPartition, previewTarget, type Session } from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { useId, useMemo, useState } from "react"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { localServersAtom } from "@/features/browser/atoms"
import { refusedPorts } from "@/features/browser/browser"
import { desktopPreview } from "@/features/browser/desktop"
import { terminalsAtom } from "@/features/terminal/atoms"
import { pathOf, VIEWPORTS } from "@/features/visual/flow"
import { SyncedPages } from "@/features/visual/SyncedPages"
import { daemonAddress } from "@/lib/connection"
import { dialogState } from "@/lib/dialogState"
import { runServers, sameServer } from "./previews.ts"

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
      className="max-h-[88vh] has-[[data-pages]]:h-[88vh] has-[[data-pages]]:w-[min(96vw,1400px)] has-[[data-pages]]:max-w-none"
    >
      {(request) => <Setup key={request.groupId} request={request} />}
    </FeatureDialog>
  )
}

type Urls = Readonly<Record<string, string | undefined>>

/** The server each run started in its own terminals. Undefined until that is known. */
const runServersAtom = Atom.family((ids: string) =>
  Atom.make((get): Urls | undefined => {
    const servers = get(localServersAtom(true))
    if (AsyncResult.isInitial(servers)) return undefined
    const terminals: Record<string, ReadonlyArray<string>> = {}
    for (const id of ids.split("\n")) {
      const owned = get(terminalsAtom(JSON.stringify({ _tag: "Session", sessionId: id })))
      if (AsyncResult.isInitial(owned)) return undefined
      terminals[id] = AsyncResult.isSuccess(owned) ? owned.value.map((each) => each.id) : []
    }
    const refused = refusedPorts(window.location, daemonAddress())
    return runServers(
      AsyncResult.isSuccess(servers)
        ? servers.value.filter((server) => !refused.has(server.port))
        : [],
      terminals,
    )
  }),
)

function Setup({ request }: { readonly request: ArenaPreviewRequest }) {
  const { runs } = request
  const found = useAtomValue(runServersAtom(runs.map(({ session }) => session.id).join("\n")))
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({})
  const [shown, setShown] = useState<Urls>()
  const [changing, setChanging] = useState(false)
  const [error, setError] = useState<string>()

  if (desktopPreview() === undefined) {
    return (
      <p className="well px-4 py-10 text-center text-2sm text-pretty text-muted-foreground smooth-16">
        Keeping the runs&apos; cookies apart needs the desktop app. In a web browser, open each run
        in its own private window.
      </p>
    )
  }
  if (shown !== undefined) {
    return (
      <Pages
        request={request}
        urls={shown}
        onChange={() => {
          setChanging(true)
          setShown(undefined)
        }}
      />
    )
  }
  if (found === undefined) {
    return (
      <p
        role="status"
        className="well flex items-center justify-center gap-2 px-4 py-10 text-2sm text-muted-foreground smooth-16"
      >
        <Spinner /> Looking for each run&apos;s server
      </p>
    )
  }

  const all = Object.values(found)
  if (!changing && !all.includes(undefined) && !sameServer(all)) setShown(found)
  const valueOf = (id: string) => typed[id] ?? found[id] ?? ""
  const asked = changing ? runs : runs.filter(({ session }) => found[session.id] === undefined)
  const known = runs.filter((run) => !asked.includes(run)).map(({ name }) => name)

  const open = () => {
    const refused = refusedPorts(window.location, daemonAddress())
    const urls: Record<string, string | undefined> = {}
    for (const { session, name } of runs) {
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

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        open()
      }}
    >
      <div className="well flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 smooth-16">
        {!changing && asked.length > 0 && (
          <p className="text-2sm text-pretty text-muted-foreground">
            {known.length === 0
              ? "No run has a server going yet. Start one in its terminal, or type an address."
              : `Humanity found the address of ${known.join(" and ")}. Type the rest.`}
          </p>
        )}
        {asked.map(({ session, name }) => (
          <Address
            key={session.id}
            name={name}
            value={valueOf(session.id)}
            onChange={(url) => setTyped((current) => ({ ...current, [session.id]: url }))}
          />
        ))}
        <p className="text-xs text-muted-foreground">One left empty is shown as missing.</p>
      </div>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <div className="flex justify-end p-1.5 pt-3">
        <Button type="submit">Open the pages</Button>
      </div>
    </form>
  )
}

function Address({
  name,
  value,
  onChange,
}: {
  readonly name: string
  readonly value: string
  readonly onChange: (url: string) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-3 text-2sm">
      <label htmlFor={id} className="w-40 shrink-0 truncate">
        {name}
      </label>
      <Input
        id={id}
        className="font-mono text-xs md:text-xs"
        placeholder="localhost:3000"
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
  onChange,
}: {
  readonly request: ArenaPreviewRequest
  readonly urls: Urls
  readonly onChange: () => void
}) {
  const [size, setSize] = useState<(typeof VIEWPORTS)[number]["id"]>("desktop")
  const [runs] = useState(request.runs)
  const pages = useMemo(() => {
    const { width, height } = VIEWPORTS.find((each) => each.id === size) ?? VIEWPORTS[0]
    return runs.map(({ session, name }) => ({
      id: session.id as string,
      label: name,
      server: urls[session.id],
      width,
      height,
      partition: isolatedPartition(session.id),
    }))
  }, [runs, size, urls])
  const first = Object.values(urls).find((url) => url !== undefined)
  return (
    <div data-pages className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-1.5 pb-2">
        <Choice
          label="Size"
          value={size}
          onChange={setSize}
          options={VIEWPORTS.map(({ id, label, width, height }) => ({
            value: id,
            label: `${label}, ${width}×${height}`,
          }))}
        />
        <Button size="sm" variant="muted" className="ml-auto" onClick={onChange}>
          Change the addresses
        </Button>
      </div>
      <SyncedPages pages={pages} initialPath={first === undefined ? "/" : pathOf(first)} />
    </div>
  )
}
