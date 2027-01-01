import { useAtomValue } from "@effect/atom-react"
import {
  type ChecksResult,
  checksMessage,
  plural,
  type Session,
  type TurnChanges,
} from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { ChevronRight, FileDiff } from "lucide-react"
import { useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Hint } from "@/components/Hint"
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible"
import { ScrollArea } from "@/components/ui/scroll-area"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { FileTypeIcon } from "@/features/chat/FileTypeIcon"
import { NowAction } from "@/features/chat/NowLine"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { wantComment } from "@/features/diff/wantedComment"
import { PathParts } from "@/features/tools/renderers/common"
import { StepContent } from "@/features/tools/StepRow"
import { useTool } from "@/features/workflow/useWorkflow"
import { AsyncResult } from "effect/reactivity"
import { publicationAtom, scopeDiffAtom } from "./atoms.ts"
import { useCheckSuites } from "./ChecksButton.tsx"
import { CheckIcon, CheckReport, CheckResults } from "./CheckReport.tsx"
import { setChecksState } from "./checks.ts"
import { requestCommit } from "./panel/commitRequest.ts"
import { showTurnChanges } from "./panel/diffScope.ts"
import type { TurnCheck } from "./turnResult.ts"

export function TurnResult({
  session,
  changes,
  check,
  onInsert,
}: {
  readonly session: Session
  readonly changes: TurnChanges | undefined
  readonly check: TurnCheck | undefined
  readonly onInsert: InsertBlock | undefined
}) {
  const visualChecks = useTool("visualChecks")
  const reports = useCheckSuites(session).length > 0 || visualChecks
  const publication = useAtomValue(publicationAtom(session.id))
  const [open, setOpen] = useState(false)
  const [handed, setHanded] = useState<ReadonlyArray<ChecksResult>>()
  const uncommitted = AsyncResult.isSuccess(publication) ? publication.value.uncommitted : 0
  const mine = check?.messageId === undefined ? check?.results : undefined
  const fixable = check?.tone === "failed" && mine !== undefined && mine !== handed
  const opens =
    changes !== undefined ||
    reports ||
    check?.detail !== undefined ||
    (check?.results?.length ?? 0) > 0
  const summary = (
    <>
      <span className="flex size-4 shrink-0 items-center justify-center">
        <CheckIcon
          tone={check?.tone ?? "none"}
          none={<FileDiff aria-hidden="true" className="size-3.5" />}
        />
      </span>
      {changes !== undefined && (
        <span className="flex shrink-0 items-baseline gap-1.5">
          <span className="font-medium text-foreground">{plural(changes.files, "file")}</span>
          <ChangeCount added={changes.additions} removed={changes.deletions} />
        </span>
      )}
      {changes?.testsChanged === true && (
        <>
          <Dot />
          <span className="shrink-0 text-foreground">Existing tests changed</span>
        </>
      )}
      {changes !== undefined && check !== undefined && <Dot />}
      {check !== undefined && (
        <span role="status" className="flex min-w-0 items-baseline gap-1">
          {check.command !== undefined && (
            <code className="truncate font-mono text-xs">{check.command}</code>
          )}
          <span className="shrink-0">
            {check.name !== undefined && `${check.name} `}
            {check.text}
          </span>
        </span>
      )}
    </>
  )
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      asChild
      className="@container/now min-w-0 text-2sm text-muted-foreground"
    >
      <section aria-label="What came of this turn">
        <div className="flex min-h-6 min-w-0 items-center gap-x-2 @max-lg/now:flex-wrap">
          {opens ? (
            <CollapsibleTrigger className="flex min-h-6 min-w-0 cursor-pointer items-center gap-2 rounded-md transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
              {summary}
            </CollapsibleTrigger>
          ) : (
            <div className="flex min-h-6 min-w-0 items-center gap-2">{summary}</div>
          )}
          <div className="flex shrink-0 items-center gap-x-2 @max-lg/now:order-1 @max-lg/now:basis-full @max-lg/now:pl-6 @max-lg/now:[&>span:first-child]:hidden">
            {check?.messageId !== undefined && check.tone === "failed" && (
              <>
                <Dot />
                <span>sent with your next message</span>
              </>
            )}
            {fixable && onInsert !== undefined && (
              <NowAction
                title="Adds the output to your message"
                onClick={() => {
                  onInsert(checksMessage(mine), checksLabel(mine))
                  setHanded(mine)
                  setChecksState(session.id, undefined)
                }}
              >
                Fix it
              </NowAction>
            )}
            {changes !== undefined && (
              <NowAction onClick={() => showTurnChanges(session.id, changes.messageId)}>
                Review
              </NowAction>
            )}
            {changes !== undefined && uncommitted > 0 && session.status !== "ended" && (
              <NowAction onClick={() => requestCommit(session.id)}>Commit</NowAction>
            )}
          </div>
          {opens && (
            <Hint label={open ? "Show less" : "Show more"}>
              <CollapsibleTrigger
                aria-label={open ? "Show less" : "Show more"}
                className="group/more ml-auto flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform group-aria-expanded/more:rotate-90"
                />
              </CollapsibleTrigger>
            </Hint>
          )}
        </div>
        <StepContent className="pt-2">
          <div className="divide-y divide-border/80 overflow-hidden rounded-xl border border-border/80 text-xs text-foreground">
            {changes !== undefined && <ChangedFiles session={session} changes={changes} />}
            {check?.detail !== undefined && (
              <p className="px-3.5 py-2.5 whitespace-pre-wrap">{check.detail}</p>
            )}
            {reports ? (
              <CheckReport session={session} />
            ) : (
              check?.results !== undefined && (
                <CheckResults sessionId={session.id} results={check.results} />
              )
            )}
          </div>
        </StepContent>
      </section>
    </Collapsible>
  )
}

function Dot() {
  return (
    <span aria-hidden="true" className="shrink-0 opacity-60">
      ·
    </span>
  )
}

function ChangedFiles({
  session,
  changes,
}: {
  readonly session: Session
  readonly changes: TurnChanges
}) {
  const diff = useAtomValue(scopeDiffAtom(session.id, { turn: changes.messageId }))
  return (
    <AsyncView
      result={diff}
      errorTitle="Could not load the files"
      loading={<div aria-busy="true" style={{ height: 12 + changes.files * 30 }} />}
    >
      {({ files }) =>
        files.length === 0 ? (
          <p className="px-3.5 py-2.5 text-muted-foreground">These changes are gone.</p>
        ) : (
          <ScrollArea viewportClassName="max-h-76">
            <ul className="py-1.5">
              {files.map(({ filePath, hunks }) => (
                <li key={filePath}>
                  <button
                    type="button"
                    className="flex h-7.5 w-full min-w-0 cursor-pointer items-center gap-2 px-3.5 text-left font-mono outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
                    onClick={() => {
                      showTurnChanges(session.id, changes.messageId)
                      wantComment(session.id, { path: filePath, body: "" })
                    }}
                  >
                    <FileTypeIcon path={filePath} className="size-3.5" />
                    <span className="flex min-w-0 flex-1">
                      <PathParts path={filePath} />
                    </span>
                    <ChangeCount {...countChanges(hunks)} />
                  </button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )
      }
    </AsyncView>
  )
}
