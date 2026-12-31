import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  BUG_REPORT_FIELDS,
  BUG_REPORT_LABELS,
  type BugReport,
  type BugReportField,
  bugReportMarkdown,
  draftBugReport,
  DEFAULT_SENSITIVE_PATHS,
  sensitiveMatcher,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Copy, MessageSquarePlus, RotateCcw, X } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { composerTarget, useHasComposer } from "@/features/chat/composerBus"
import { readFileAtom } from "@/features/files/atoms"
import { projectsAtom } from "@/features/projects/atoms"
import { GuestHeader, PaneFooter, PaneWell } from "@/features/session/panel/Pane"
import { sessionCommitsAtom } from "@/features/session/atoms"
import { useThreadTelemetry } from "@/features/telemetry/atoms"
import { copyToClipboard } from "@/lib/clipboard"
import { codePlaces, excerptOf } from "./excerpts.ts"
import { type BugReportRequest, bugReportPanel } from "./request.ts"

const ROWS: Readonly<Record<BugReportField, number>> = {
  steps: 4,
  expected: 2,
  revision: 1,
  page: 1,
  errors: 6,
  code: 6,
}

/** A draft with secrets hidden. Nothing is sent or published from here. */
function BugReportPanel({
  session,
  onClose,
}: {
  readonly session: Session
  readonly onClose: () => void
}) {
  const { request, at } = bugReportPanel.use(session.id)
  return (
    <Draft
      key={at}
      asked={at}
      request={request ?? blank(session.id)}
      session={session}
      close={onClose}
    />
  )
}

const blank = (sessionId: SessionId): BugReportRequest => ({ sessionId, from: { title: "" } })

function Draft({
  request,
  asked,
  session,
  close,
}: {
  readonly request: BugReportRequest
  readonly asked: number
  readonly session: Session
  readonly close: () => void
}) {
  const id = useId()
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  const projects = useAtomValue(projectsAtom)
  const telemetry = useThreadTelemetry(session.id)
  const sensitive = AsyncResult.isSuccess(projects)
    ? (projects.value.find((each) => each.id === session.projectId)?.settings.sensitivePaths ??
      DEFAULT_SENSITIVE_PATHS)
    : undefined
  const newest = AsyncResult.isSuccess(commits) ? commits.value.commits[0] : undefined
  const revision = [
    `Branch ${session.branch}`,
    newest === undefined ? undefined : `commit ${newest.shortHash}`,
    (telemetry?.diff?.paths.length ?? 0) > 0 ? "with uncommitted changes" : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(", ")
  const [fresh] = useState(request.draft === undefined)
  const [draft, setReport] = useState<BugReport>(
    () => request.draft ?? draftBugReport({ revision: "", ...request.from }),
  )
  const [revisionEdited, setRevisionEdited] = useState(
    request.draft !== undefined || request.from.revision !== undefined,
  )
  const report = revisionEdited ? draft : { ...draft, fields: { ...draft.fields, revision } }
  const [picture, setPicture] = useState(request.screenshot)
  // Going to another thread and back keeps what was written.
  const written = useRef<BugReportRequest>(undefined)
  useEffect(() => {
    written.current = { ...request, draft: report, screenshot: picture }
  })
  useEffect(
    () => () => {
      if (written.current !== undefined) bugReportPanel.update(written.current, asked)
    },
    [asked],
  )
  const [note, setNote] = useState<string>()
  const readFile = useAtomSet(readFileAtom, { mode: "promiseExit" })
  const writable = useHasComposer(session.id)

  const showPicture = useCallback(
    (element: HTMLImageElement | null) => {
      if (element === null || picture === undefined) return
      const url = URL.createObjectURL(picture)
      element.src = url
      return () => URL.revokeObjectURL(url)
    },
    [picture],
  )

  useEffect(() => {
    let current = true
    const { from } = request
    if (sensitive === undefined || !fresh) return
    const hidden = sensitiveMatcher(sensitive)
    if (from.code === undefined && from.errors !== undefined) {
      const places = codePlaces(from.errors, session.worktreePath).filter(
        (place) => !hidden(place.path),
      )
      void Promise.all(
        places.map(async (place) => {
          const exit = await readFile({ payload: { sessionId: session.id, path: place.path } })
          return Exit.isSuccess(exit) && exit.value._tag === "Text"
            ? excerptOf(place, exit.value.content)
            : undefined
        }),
      ).then((excerpts) => {
        const found = excerpts.filter((excerpt) => excerpt !== undefined)
        if (!current || found.length === 0) return
        // What the human wrote there in the meantime stays.
        setReport((known) =>
          known.fields.code === ""
            ? { ...known, fields: { ...known.fields, code: found.join("\n\n") } }
            : known,
        )
      })
    }
    return () => {
      current = false
    }
  }, [request, fresh, session.id, session.worktreePath, sensitive, readFile])

  const write = (field: BugReportField, text: string) => {
    if (field === "revision") setRevisionEdited(true)
    setReport((known) => ({ ...known, fields: { ...known.fields, [field]: text } }))
  }
  const toggle = (field: BugReportField) =>
    setReport((known) => ({
      ...known,
      removed: known.removed.includes(field)
        ? known.removed.filter((each) => each !== field)
        : [...known.removed, field],
    }))
  const shown = BUG_REPORT_FIELDS.filter((field) => !report.removed.includes(field))

  return (
    <>
      <GuestHeader name="Bug report" onClose={close}>
        <span className="shrink-0 pl-1.5 font-medium">Report a bug</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          Secrets are hidden. Nothing is sent from here.
        </span>
      </GuestHeader>
      <PaneWell>
        <ScrollArea className="min-h-0 flex-1" viewportClassName="p-3.5">
          <div className="flex flex-col gap-4">
            <LabeledField label="Title" htmlFor={`${id}-title`}>
              <Input
                id={`${id}-title`}
                maxLength={200}
                value={report.title}
                onChange={(event) => setReport({ ...draft, title: event.target.value })}
              />
            </LabeledField>
            {shown.map((field) => (
              <div key={field} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor={`${id}-${field}`} className="text-sm font-medium">
                    {BUG_REPORT_LABELS[field]}
                  </label>
                  <IconButton
                    variant="ghost"
                    size="icon-xs"
                    label={`Leave out ${BUG_REPORT_LABELS[field].toLowerCase()}`}
                    onClick={() => toggle(field)}
                  >
                    <X />
                  </IconButton>
                </div>
                <Textarea
                  id={`${id}-${field}`}
                  rows={ROWS[field]}
                  value={report.fields[field]}
                  onChange={(event) => write(field, event.target.value)}
                  className={field === "errors" || field === "code" ? "font-mono text-xs" : ""}
                />
              </div>
            ))}
            {report.removed.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {report.removed.map((field) => (
                  <Button key={field} size="xs" variant="muted" onClick={() => toggle(field)}>
                    <RotateCcw />
                    {BUG_REPORT_LABELS[field]}
                  </Button>
                ))}
              </div>
            )}
            {picture !== undefined && (
              <figure className="flex flex-col gap-1.5">
                <figcaption className="flex items-center justify-between text-sm font-medium">
                  Screenshot
                  <IconButton
                    variant="ghost"
                    size="icon-xs"
                    label="Leave out the screenshot"
                    onClick={() => setPicture(undefined)}
                  >
                    <X />
                  </IconButton>
                </figcaption>
                <img
                  ref={showPicture}
                  alt="The page as it was"
                  className="max-h-64 w-full rounded-lg border object-contain"
                />
                <p className="text-xs text-muted-foreground">
                  Nothing in the picture is hidden for you. It goes with the message, not with the
                  copied text.
                </p>
              </figure>
            )}
          </div>
        </ScrollArea>
      </PaneWell>
      <PaneFooter>
        <span role="status" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {note}
        </span>
        <Button
          variant="outline"
          onClick={() =>
            void copyToClipboard(bugReportMarkdown(report)).then(() => setNote("Copied"))
          }
        >
          <Copy />
          Copy as Markdown
        </Button>
        {writable && (
          <Button
            onClick={() => {
              const target = composerTarget(session.id)
              if (target === undefined) return
              target.block(bugReportMarkdown(report), {
                kind: "page",
                title: "Bug report",
                detail: report.title.slice(0, 60),
              })
              if (picture !== undefined) target.attach([picture])
              close()
            }}
          >
            <MessageSquarePlus />
            Add to my message
          </Button>
        )}
      </PaneFooter>
    </>
  )
}

export default BugReportPanel
