import {
  describeStep,
  type FlowResult,
  MAX_FLOW_STEPS,
  type SessionId,
  type VisualEvidence,
  type VisualFlow,
  type VisualStep,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { ArrowDown, ArrowUp, Circle, Pencil, Play, Plus, Square, Trash2, X } from "lucide-react"
import { useId, useRef, useState } from "react"
import { Hinted } from "@/components/Hint"
import { Choice } from "@/components/Choice"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { failureMessage } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { toBase64 } from "@/features/browser/agentActions"
import {
  addCaptureAtom,
  recordResultAtom,
  removeFlowAtom,
  saveFlowAtom,
  type VisualRequest,
} from "./atoms.ts"
import { type FlowRun, runFlow, VIEWPORTS } from "./flow.ts"
import { SyncedPages, type SyncedPagesHandle } from "./SyncedPages.tsx"

interface Draft {
  readonly id: string | undefined
  readonly name: string
  readonly steps: ReadonlyArray<VisualStep>
}

const OUTCOME: Readonly<Record<FlowResult["outcome"], readonly [string, string]>> = {
  passed: ["Passed", "text-success"],
  failed: ["Failed", "text-destructive"],
  stopped: ["Stopped", "text-warning"],
}

const sizeName = (id: string) => VIEWPORTS.find((each) => each.id === id)?.label ?? id

/** The newest result of a flow at each size. */
export const latestResults = (
  results: ReadonlyArray<FlowResult>,
  flowId: string,
): ReadonlyArray<FlowResult> => {
  const latest = new Map<string, FlowResult>()
  for (const result of results.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (result.flowId === flowId) latest.set(result.viewport, result)
  }
  return [...latest.values()]
}

export function ResultLine({ result }: { readonly result: FlowResult }) {
  const [name, tone] = OUTCOME[result.outcome]
  return (
    <span className="text-xs">
      {sizeName(result.viewport)}: <span className={tone}>{name}</span>
      {result.freshness === "outdated" && (
        <span className="text-warning">, before the last changes</span>
      )}
      {result.freshness === "unknown" && (
        <span className="text-muted-foreground">, unknown for which changes</span>
      )}
    </span>
  )
}

export function StepsView({
  request,
  evidence,
  server,
  canRun,
  onKept,
}: {
  readonly request: VisualRequest
  readonly evidence: VisualEvidence
  /** The address of the page the Browser shows. */
  readonly server: string | undefined
  readonly canRun: boolean
  /** The steps the request brought were saved or let go. */
  readonly onKept: () => void
}) {
  const { sessionId } = request
  const [draft, setDraft] = useState<Draft | undefined>(() =>
    request.steps === undefined ? undefined : { id: undefined, name: "", steps: request.steps },
  )
  const [playing, setPlaying] = useState<VisualFlow>()
  const removeFlow = useAction(removeFlowAtom)
  const reactivityKeys = [keys.evidence(sessionId)]

  if (draft !== undefined) {
    return (
      <Editor
        sessionId={sessionId}
        initial={draft}
        left={request.left ?? 0}
        onDone={() => {
          setDraft(undefined)
          if (request.steps !== undefined) onKept()
        }}
      />
    )
  }
  if (playing !== undefined && server !== undefined) {
    return (
      <Player
        sessionId={sessionId}
        flow={playing}
        server={server}
        onDone={() => setPlaying(undefined)}
      />
    )
  }
  return (
    <>
      <div className="flex justify-end p-1.5">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setDraft({ id: undefined, name: "", steps: [] })}
        >
          <Plus />
          Write steps
        </Button>
      </div>
      <ScrollArea
        className="min-h-0 flex-1 border-t border-(--frame)"
        viewportClassName="px-3.5 py-1"
      >
        {evidence.flows.length === 0 ? (
          <p className="py-10 text-center text-2sm text-pretty text-muted-foreground">
            No steps yet. In the Browser&apos;s menu, Record steps keeps what you click. Then add
            what should be seen, and play it at every size.
          </p>
        ) : (
          <ul className="divide-y divide-border/50">
            {evidence.flows.map((flow) => (
              <li key={flow.id} className="flex items-start gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{flow.name}</p>
                  <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {flow.steps.length} {flow.steps.length === 1 ? "step" : "steps"}
                    {latestResults(evidence.results, flow.id).map((result) => (
                      <ResultLine key={result.id} result={result} />
                    ))}
                  </p>
                  {latestResults(evidence.results, flow.id)
                    .filter((result) => result.outcome !== "passed")
                    .map((result) => (
                      <p key={result.id} className="text-xs wrap-anywhere text-muted-foreground">
                        {sizeName(result.viewport)}
                        {result.step === null ? "" : `, step ${result.step + 1}`}: {result.detail}
                      </p>
                    ))}
                </div>
                <Hinted
                  hint={
                    canRun && server !== undefined
                      ? null
                      : "Open the app in the desktop app's Browser first"
                  }
                >
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canRun || server === undefined}
                    onClick={() => setPlaying(flow)}
                  >
                    <Play />
                    Play
                  </Button>
                </Hinted>
                <IconButton
                  variant="ghost"
                  size="icon-sm"
                  label={`Edit ${flow.name}`}
                  onClick={() => setDraft(flow)}
                >
                  <Pencil />
                </IconButton>
                <ConfirmRemove
                  label={`Delete ${flow.name}`}
                  title={`Delete “${flow.name}”?`}
                  description="Its results go with it."
                  confirmLabel="Delete"
                  trigger={
                    <IconButton variant="ghost" size="icon-sm" label={`Delete ${flow.name}`}>
                      <Trash2 />
                    </IconButton>
                  }
                  onConfirm={async () =>
                    failureMessage(
                      await removeFlow.run({
                        payload: { sessionId, flowId: flow.id },
                        reactivityKeys,
                      }),
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </ScrollArea>
    </>
  )
}

type StepKind = VisualStep["_tag"]

const KINDS: ReadonlyArray<{ readonly value: StepKind; readonly label: string }> = [
  { value: "Navigate", label: "Open a page" },
  { value: "Click", label: "Click" },
  { value: "Visible", label: "Is visible" },
  { value: "Text", label: "Says" },
  { value: "NoOverlap", label: "Do not overlap" },
]

const blank = (kind: StepKind): VisualStep => {
  switch (kind) {
    case "Navigate":
      return { _tag: kind, path: "/" }
    case "Click":
      return { _tag: kind, selector: "", label: "", sideEffect: true }
    case "Visible":
      return { _tag: kind, selector: "", label: "" }
    case "Text":
      return { _tag: kind, selector: "", text: "" }
    case "NoOverlap":
      return { _tag: kind, selectors: [], label: "" }
  }
}

/** Why a step can't be played yet. */
export const stepProblem = (step: VisualStep): string | undefined => {
  switch (step._tag) {
    case "Navigate":
      return step.path.startsWith("/") ? undefined : "A page starts with /."
    case "Text":
      return step.selector.trim() === "" || step.text.trim() === ""
        ? "It needs a selector and a text."
        : undefined
    case "NoOverlap":
      return step.selectors.length < 2 ? "It needs two selectors or more." : undefined
    default:
      return step.selector.trim() === "" ? "It needs a selector." : undefined
  }
}

function Editor({
  sessionId,
  initial,
  left,
  onDone,
}: {
  readonly sessionId: SessionId
  readonly initial: Draft
  readonly left: number
  readonly onDone: () => void
}) {
  const id = useId()
  const [name, setName] = useState(initial.name)
  const [rows, setRows] = useState(() =>
    initial.steps.map((step) => ({ key: crypto.randomUUID(), step })),
  )
  const save = useAction(saveFlowAtom)
  const [error, setError] = useState<string>()
  const change = (key: string, step: VisualStep) =>
    setRows((current) => current.map((row) => (row.key === key ? { key, step } : row)))
  const move = (index: number, by: 1 | -1) =>
    setRows((current) => {
      const next = [...current]
      const [row] = next.splice(index, 1)
      if (row !== undefined) next.splice(index + by, 0, row)
      return next
    })
  const submit = async () => {
    const steps = rows.map((row) => row.step)
    const bad = steps.findIndex((step) => stepProblem(step) !== undefined)
    if (name.trim() === "") return setError("Give the steps a name.")
    if (steps.length === 0) return setError("Add a step.")
    if (bad !== -1) return setError(`Step ${bad + 1}: ${stepProblem(steps[bad]!)}`)
    setError(undefined)
    const exit = await save.run({
      payload: { sessionId, ...(initial.id === undefined ? {} : { id: initial.id }), name, steps },
      reactivityKeys: [keys.evidence(sessionId)],
    })
    if (Exit.isSuccess(exit)) onDone()
  }
  const problem = error ?? save.error
  return (
    <>
      <div className="flex items-center gap-2 p-2">
        <Input
          aria-label="Name"
          placeholder="Name, such as Add to cart"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {left > 0 && (
        <p className="px-3 pb-2 text-xs text-muted-foreground">
          {left === 1 ? "A click" : `${left} clicks`} on a field that may hold a secret{" "}
          {left === 1 ? "was" : "were"} left out. Nothing you typed was recorded.
        </p>
      )}
      <ScrollArea className="min-h-0 flex-1 border-t border-(--frame)" viewportClassName="p-3">
        <ol className="flex flex-col gap-3">
          {rows.map(({ key, step }, index) => (
            <li key={key} className="flex items-start gap-2">
              <span className="w-5 pt-1.5 text-right text-xs text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <Choice
                  label={`What step ${index + 1} does`}
                  value={step._tag}
                  options={KINDS}
                  onChange={(kind) => change(key, blank(kind))}
                />
                <StepFields
                  id={`${id}-${key}`}
                  step={step}
                  onChange={(next) => change(key, next)}
                />
              </div>
              <span className="flex">
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  label={`Move step ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  label={`Move step ${index + 1} down`}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  label={`Remove step ${index + 1}`}
                  onClick={() => setRows((current) => current.filter((row) => row.key !== key))}
                >
                  <X />
                </IconButton>
              </span>
            </li>
          ))}
        </ol>
        <Button
          size="sm"
          variant="muted"
          className="mt-3"
          disabled={rows.length >= MAX_FLOW_STEPS}
          onClick={() =>
            setRows((current) => [
              ...current,
              {
                key: crypto.randomUUID(),
                step: blank(current.length === 0 ? "Navigate" : "Visible"),
              },
            ])
          }
        >
          <Plus />
          Add a step
        </Button>
      </ScrollArea>
      {problem !== undefined && <InlineError className="px-3 pt-2">{problem}</InlineError>}
      <div className="flex justify-end gap-2 border-t border-(--frame) p-1.5">
        <Button variant="muted" onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={save.pending} onClick={() => void submit()}>
          Save
        </Button>
      </div>
    </>
  )
}

function StepFields({
  id,
  step,
  onChange,
}: {
  readonly id: string
  readonly step: VisualStep
  readonly onChange: (step: VisualStep) => void
}) {
  const field = (label: string, value: string, write: (value: string) => void, mono = true) => (
    <Input
      aria-label={label}
      placeholder={label}
      className={cn("h-8 min-w-40 flex-1", mono && "font-mono text-xs md:text-xs")}
      spellCheck={!mono}
      value={value}
      onChange={(event) => write(event.target.value)}
    />
  )
  switch (step._tag) {
    case "Navigate":
      return field("Page", step.path, (path) => onChange({ ...step, path }))
    case "Click":
      return (
        <>
          {field("Selector", step.selector, (selector) => onChange({ ...step, selector }))}
          {field("Name", step.label, (label) => onChange({ ...step, label }), false)}
          <label htmlFor={id} className="flex items-center gap-1.5 text-xs">
            <Checkbox
              id={id}
              checked={step.sideEffect}
              onCheckedChange={(checked) => onChange({ ...step, sideEffect: checked === true })}
            />
            Ask before it
          </label>
        </>
      )
    case "Visible":
      return (
        <>
          {field("Selector", step.selector, (selector) => onChange({ ...step, selector }))}
          {field("Name", step.label, (label) => onChange({ ...step, label }), false)}
        </>
      )
    case "Text":
      return (
        <>
          {field("Selector", step.selector, (selector) => onChange({ ...step, selector }))}
          {field("Text", step.text, (text) => onChange({ ...step, text }), false)}
        </>
      )
    case "NoOverlap":
      return (
        <SelectorList
          selectors={step.selectors}
          onChange={(selectors) => onChange({ ...step, selectors })}
        />
      )
  }
}

/** One selector a line, since a selector may hold a comma. */
function SelectorList({
  selectors,
  onChange,
}: {
  readonly selectors: ReadonlyArray<string>
  readonly onChange: (selectors: ReadonlyArray<string>) => void
}) {
  const [text, setText] = useState(selectors.join("\n"))
  return (
    <textarea
      aria-label="Selectors, one a line"
      placeholder="Selectors, one a line"
      rows={3}
      spellCheck={false}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(
          event.target.value
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== ""),
        )
      }}
      className="min-w-40 flex-1 rounded-lg border bg-transparent px-2.5 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  )
}

const PAGES = VIEWPORTS.map(({ id, label, width, height }) => ({ id, label, width, height }))

function Player({
  sessionId,
  flow,
  server,
  onDone,
}: {
  readonly sessionId: SessionId
  readonly flow: VisualFlow
  readonly server: string
  readonly onDone: () => void
}) {
  const pages = useRef<SyncedPagesHandle>(null)
  const [views] = useState(() => PAGES.map((page) => ({ ...page, server })))
  const [runs, setRuns] = useState<Readonly<Record<string, FlowRun | number>>>({})
  const [running, setRunning] = useState(false)
  const [asking, setAsking] = useState<{
    readonly step: VisualStep
    readonly size: string
    readonly answer: (allowed: boolean) => void
  }>()
  const cancelled = useRef(false)
  const record = useAction(recordResultAtom)
  const add = useAction(addCaptureAtom)
  const reactivityKeys = [keys.evidence(sessionId), keys.replay(sessionId)]

  const play = async () => {
    const handle = pages.current
    if (handle === null) return
    cancelled.current = false
    setRunning(true)
    setRuns({})
    // One size after another, so two sizes never act on the same data at once.
    for (const { id, label, width, height } of VIEWPORTS) {
      const driver = handle.driver(id)
      if (driver === undefined) continue
      handle.clearIssues(id)
      const run = await runFlow(flow.steps, driver, {
        cancelled: () => cancelled.current,
        onStep: (step) => setRuns((current) => ({ ...current, [id]: step })),
        allow: (step) =>
          new Promise((resolve) =>
            setAsking({
              step,
              size: label,
              answer: (allowed) => {
                setAsking(undefined)
                resolve(allowed)
              },
            }),
          ),
      })
      setRuns((current) => ({ ...current, [id]: run }))
      const issues = handle.issues(id)
      const png = await handle.capture(id).catch(() => undefined)
      const shot =
        png === undefined
          ? undefined
          : await add.run({
              payload: {
                sessionId,
                capture: {
                  pairId: `${flow.id}-${id}`.slice(0, 64),
                  role: "step",
                  label: `${flow.name}, ${label}`.slice(0, 200),
                  frame: { url: server, width, height, scale: 1, scrollX: 0, scrollY: 0 },
                  manual: false,
                  consoleErrors: issues.console,
                  networkErrors: issues.network,
                  image: { name: `${id}.png`, data: toBase64(png) },
                },
              },
              reactivityKeys,
            })
      await record.run({
        payload: {
          sessionId,
          result: {
            flowId: flow.id,
            viewport: label,
            outcome: run.outcome,
            step: run.step,
            detail: run.detail.slice(0, 2_000),
            captureId: shot !== undefined && Exit.isSuccess(shot) ? shot.value.id : null,
            consoleErrors: issues.console,
            networkErrors: issues.network,
          },
        },
        reactivityKeys,
      })
      if (cancelled.current) break
    }
    setRunning(false)
  }

  const stop = () => {
    cancelled.current = true
    asking?.answer(false)
  }
  const error = record.error ?? add.error
  return (
    <div className="flex min-h-0 flex-1 flex-col p-1.5">
      <div className="flex flex-wrap items-center gap-2 px-1.5 pb-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{flow.name}</p>
        {running ? (
          <Button size="sm" variant="outline" onClick={stop}>
            <Square />
            Stop
          </Button>
        ) : (
          <>
            <Button size="sm" variant="muted" onClick={onDone}>
              Back
            </Button>
            <Button size="sm" onClick={() => void play()}>
              <Play />
              Play at {VIEWPORTS.length} sizes
            </Button>
          </>
        )}
      </div>
      {asking !== undefined && (
        <div
          role="alertdialog"
          aria-label="Allow this click?"
          className="mx-1.5 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-2sm"
        >
          <span className="min-w-0 flex-1">
            {describeStep(asking.step)} at {asking.size} size? It may change something for real.
          </span>
          <Button size="xs" variant="outline" onClick={() => asking.answer(false)}>
            Stop here
          </Button>
          <Button size="xs" autoFocus onClick={() => asking.answer(true)}>
            Click it
          </Button>
        </div>
      )}
      {error !== undefined && <InlineError className="px-3 pb-2">{error}</InlineError>}
      <SyncedPages
        ref={pages}
        pages={views}
        initialPath={flow.steps.find((step) => step._tag === "Navigate")?.path ?? "/"}
        note={(id) => {
          const run = runs[id]
          if (run === undefined) return null
          if (typeof run === "number") {
            const step = flow.steps[run]
            return (
              <p role="status" className="flex items-center gap-1.5 truncate text-xs">
                <Circle className="size-2.5 shrink-0 animate-pulse fill-current" />
                {run + 1} of {flow.steps.length}
                {step === undefined ? "" : `: ${describeStep(step)}`}
              </p>
            )
          }
          const [name, tone] = OUTCOME[run.outcome]
          return (
            <p role="status" className="text-xs wrap-anywhere">
              <span className={tone}>{name}</span>
              {run.step !== null && ` at step ${run.step + 1}`}
              {run.outcome !== "passed" && `: ${run.detail}`}
            </p>
          )
        }}
      />
    </div>
  )
}
