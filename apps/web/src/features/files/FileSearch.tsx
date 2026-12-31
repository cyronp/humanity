import { useAtomSet } from "@effect/atom-react"
import {
  type FileReplaceResult,
  type FileSearchResult,
  type SavedFile,
  type SessionId,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import {
  CaseSensitive,
  ChevronRight,
  ListFilter,
  Regex,
  Replace,
  Undo2,
  WholeWord,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { Hint } from "@/components/Hint"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Toggle } from "@/components/ui/toggle"
import { ScrollArea } from "@/components/ui/scroll-area"
import { describeCause } from "@/lib/errors"
import { replaceInFilesAtom, searchFilesAtom } from "./atoms.ts"
import { SectionLabel } from "./ChangedFiles.tsx"
import { FileIcon } from "./FileIcon.tsx"
import { matchRange, replacementFor } from "./fileSearchView.ts"
import { nameOf } from "./tree.ts"

const SEARCH_DELAY_MS = 250

const FIELD = "h-7 min-w-0 flex-1 rounded-[10px] text-2sm md:text-2sm"

export interface WriteBack {
  readonly path: string
  readonly content: string
  readonly bom: boolean
  readonly baseVersion: string | null
  readonly overwrite: boolean
}

interface Replaced {
  readonly result: FileReplaceResult
  readonly unsaved: ReadonlyArray<string>
  readonly undone?: boolean
  readonly error?: string
}

export function FileSearch({
  sessionId,
  query,
  icons,
  names,
  onReveal,
  replacing = false,
  onReplacingChange,
  isDirty = () => false,
  onReplaced = () => {},
  writeBack,
}: {
  readonly sessionId: SessionId
  readonly query: string
  readonly icons: boolean
  readonly names?: ReactNode
  readonly onReveal: (path: string, line: number, column: number, length: number) => void
  readonly replacing?: boolean
  readonly onReplacingChange?: ((replacing: boolean) => void) | undefined
  readonly isDirty?: (path: string) => boolean
  readonly onReplaced?: () => void
  readonly writeBack?: (request: WriteBack) => Promise<Exit.Exit<SavedFile, unknown>>
}) {
  const search = useAtomSet(searchFilesAtom, { mode: "promiseExit" })
  const replaceFiles = useAtomSet(replaceInFilesAtom, { mode: "promiseExit" })
  const [replacement, setReplacement] = useState("")
  const [generation, setGeneration] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)
  const [replaced, setReplaced] = useState<Replaced>()
  const [filtering, setFiltering] = useState(false)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [regex, setRegex] = useState(false)
  const [include, setInclude] = useState("")
  const [exclude, setExclude] = useState("")
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [found, setFound] = useState<{
    readonly key: string
    readonly result?: FileSearchResult
    readonly error?: string
  }>()

  const key = JSON.stringify([query, caseSensitive, wholeWord, regex, include, exclude, generation])

  useEffect(() => {
    if (query === "") return
    let current = true
    const timer = setTimeout(() => {
      void search({
        payload: {
          sessionId,
          options: {
            query,
            caseSensitive,
            wholeWord,
            regex,
            ...(include.trim() === "" ? {} : { include }),
            ...(exclude.trim() === "" ? {} : { exclude }),
          },
        },
      }).then((exit) => {
        if (!current) return
        setFound(
          Exit.isSuccess(exit)
            ? { key, result: exit.value }
            : { key, error: describeCause(exit.cause) },
        )
      })
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [caseSensitive, exclude, include, key, query, regex, search, sessionId, wholeWord])

  const shown = found?.key === key ? found : undefined
  const result = shown?.result
  const showReplace = replacing && onReplacingChange !== undefined
  const filters = filtering || include !== "" || exclude !== ""
  const options = { query, caseSensitive, wholeWord, regex }

  const runReplace = async (paths: ReadonlyArray<string>) => {
    const unsaved = paths.filter(isDirty)
    const writable = paths.filter((path) => !isDirty(path))
    setWorking(true)
    const exit = await replaceFiles({
      payload: {
        sessionId,
        options: {
          ...options,
          ...(include.trim() === "" ? {} : { include }),
          ...(exclude.trim() === "" ? {} : { exclude }),
        },
        replacement,
        paths: writable,
      },
    })
    setWorking(false)
    if (Exit.isFailure(exit)) {
      setReplaced({
        result: { files: [], replacements: 0, skipped: [] },
        unsaved,
        error: describeCause(exit.cause),
      })
      return
    }
    setReplaced({ result: exit.value, unsaved })
    setGeneration((current) => current + 1)
    onReplaced()
  }

  const undo = async () => {
    if (replaced === undefined || writeBack === undefined) return
    setWorking(true)
    const failed: Array<string> = []
    for (const file of replaced.result.files) {
      const exit = await writeBack({
        path: file.path,
        content: file.previous,
        bom: file.bom,
        baseVersion: file.version,
        overwrite: false,
      })
      if (Exit.isFailure(exit)) failed.push(file.path)
    }
    setWorking(false)
    setReplaced({
      ...replaced,
      undone: true,
      ...(failed.length === 0
        ? {}
        : { error: `Changed again since, so left as they are: ${failed.join(", ")}` }),
    })
    setGeneration((current) => current + 1)
    onReplaced()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-1.5 px-2 pt-1.5 pb-1">
        <div className="flex items-center gap-0.5 **:data-[slot=toggle]:size-7 **:data-[slot=toggle]:min-w-7 **:data-[slot=toggle]:rounded-[10px] **:data-[slot=toggle]:px-0 **:data-[slot=toggle]:text-muted-foreground **:data-[slot=toggle]:data-[state=on]:text-foreground">
          <span
            role="status"
            className="min-w-0 flex-1 truncate pl-1.5 text-xs text-muted-foreground"
          >
            {query === ""
              ? "Type what to find"
              : result === undefined
                ? shown === undefined && "Searching…"
                : result.matches === 0
                  ? "Not in any file"
                  : `${plural(result.matches, "result")} in ${plural(result.files.length, "file")}`}
          </span>
          <Hint label="Match case">
            <Toggle
              size="sm"
              pressed={caseSensitive}
              onPressedChange={setCaseSensitive}
              aria-label="Match case"
            >
              <CaseSensitive />
            </Toggle>
          </Hint>
          <Hint label="Match whole word">
            <Toggle
              size="sm"
              pressed={wholeWord}
              onPressedChange={setWholeWord}
              aria-label="Match whole word"
            >
              <WholeWord />
            </Toggle>
          </Hint>
          <Hint label="Use a regular expression">
            <Toggle
              size="sm"
              pressed={regex}
              onPressedChange={setRegex}
              aria-label="Use a regular expression"
            >
              <Regex />
            </Toggle>
          </Hint>
          <Hint label="Only some files">
            <Toggle
              size="sm"
              pressed={filters}
              onPressedChange={(next) => {
                setFiltering(next)
                if (next) return
                setInclude("")
                setExclude("")
              }}
              aria-label="Only some files"
            >
              <ListFilter />
            </Toggle>
          </Hint>
          {onReplacingChange !== undefined && (
            <Hint label="Replace">
              <Toggle
                size="sm"
                pressed={replacing}
                onPressedChange={onReplacingChange}
                aria-label="Replace"
              >
                <Replace />
              </Toggle>
            </Hint>
          )}
        </div>
        {showReplace && (
          <div className="flex items-center gap-1">
            <Input
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              placeholder={regex ? "Replace with, $1 for a group" : "Replace with"}
              aria-label="Replace with"
              className={FIELD}
              spellCheck={false}
            />
            <Button
              size="sm"
              className="rounded-full px-3"
              disabled={working || result === undefined || result.matches === 0}
              onClick={() => setConfirming(true)}
            >
              {working && <Spinner />}
              Replace all
            </Button>
          </div>
        )}
        {filters && (
          <div className="flex gap-1">
            <Input
              value={include}
              onChange={(event) => setInclude(event.target.value)}
              placeholder="Only in, e.g. src/**"
              aria-label="Files to include"
              className={FIELD}
              spellCheck={false}
            />
            <Input
              value={exclude}
              onChange={(event) => setExclude(event.target.value)}
              placeholder="Leave out"
              aria-label="Files to exclude"
              className={FIELD}
              spellCheck={false}
            />
          </div>
        )}
      </div>
      {replaced !== undefined && (
        <ReplacedNote
          replaced={replaced}
          working={working}
          onUndo={writeBack === undefined ? undefined : () => void undo()}
          onDismiss={() => setReplaced(undefined)}
        />
      )}
      <ScrollArea className="min-h-0 flex-1 text-2sm" viewportClassName="py-1">
        {names}
        {query === "" || shown === undefined ? null : shown.error !== undefined ? (
          <p className="px-3.5 py-2 text-destructive">{shown.error}</p>
        ) : result === undefined || result.matches === 0 ? null : (
          <>
            <SectionLabel>In the text</SectionLabel>
            {result.truncated && (
              <p className="px-3.5 pb-1 text-xs text-muted-foreground">
                More left out: narrow the search.
                {showReplace && " Replace all covers every match in these files."}
              </p>
            )}
            {result.files.map((file) => {
              const open = !collapsed.has(file.path)
              const unsaved = showReplace && isDirty(file.path)
              return (
                <div key={file.path} className="group/file relative px-1">
                  <button
                    type="button"
                    className="flex h-7 w-full items-center gap-1 rounded-lg px-1.5 text-left hover:bg-foreground/5"
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current)
                        if (open) next.add(file.path)
                        else next.delete(file.path)
                        return next
                      })
                    }
                    title={file.path}
                  >
                    <ChevronRight
                      className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
                    />
                    {icons && <FileIcon path={file.path} folder={false} expanded={false} />}
                    <span className="shrink-0 truncate">{nameOf(file.path)}</span>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {file.path.includes("/")
                        ? file.path.slice(0, file.path.lastIndexOf("/"))
                        : ""}
                    </span>
                    {unsaved && (
                      <span className="shrink-0 text-xs text-warning" title="Save it first">
                        unsaved
                      </span>
                    )}
                    <span
                      className={cn(
                        "ml-auto shrink-0 pr-1 text-xs text-muted-foreground tabular-nums",
                        showReplace &&
                          !unsaved &&
                          "group-focus-within/file:invisible group-hover/file:invisible",
                      )}
                    >
                      {file.matches.length}
                    </span>
                  </button>
                  {showReplace && !unsaved && (
                    <Hint label="Replace in this file">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        disabled={working}
                        onClick={() => void runReplace([file.path])}
                        aria-label={`Replace in ${file.path}`}
                        className="absolute top-0.5 right-1.5 hidden group-focus-within/file:flex group-hover/file:flex"
                      >
                        <Replace />
                      </Button>
                    </Hint>
                  )}
                  {open &&
                    file.matches.map((match) => {
                      const range = matchRange(match, query, { caseSensitive, regex })
                      return (
                        <button
                          key={`${match.line}:${match.column}`}
                          type="button"
                          data-match=""
                          className="flex min-h-6 w-full items-center gap-2 rounded-lg pr-2 pl-6 text-left font-mono text-xs hover:bg-foreground/5"
                          onClick={() =>
                            onReveal(file.path, match.line, match.column, range?.length ?? 0)
                          }
                        >
                          <span className="shrink-0 text-muted-foreground tabular-nums">
                            {match.line}
                          </span>
                          <span className="min-w-0 truncate">
                            {range === undefined ? (
                              match.preview
                            ) : (
                              <>
                                {match.preview.slice(0, range.start)}
                                {showReplace ? (
                                  <>
                                    <del className="rounded-sm bg-destructive/20 text-foreground decoration-destructive">
                                      {match.preview.slice(range.start, range.start + range.length)}
                                    </del>
                                    <ins className="rounded-sm bg-success/20 text-foreground no-underline">
                                      {replacementFor(
                                        match.preview.slice(
                                          range.start,
                                          range.start + range.length,
                                        ),
                                        options,
                                        replacement,
                                      )}
                                    </ins>
                                  </>
                                ) : (
                                  <mark className="rounded-sm bg-warning/25 text-foreground">
                                    {match.preview.slice(range.start, range.start + range.length)}
                                  </mark>
                                )}
                                {match.preview.slice(range.start + range.length)}
                              </>
                            )}
                          </span>
                        </button>
                      )
                    })}
                </div>
              )
            })}
          </>
        )}
      </ScrollArea>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {result === undefined
                ? "Replace all?"
                : `Replace ${plural(result.matches, "result")} in ${plural(result.files.length, "file")}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {`“${query}” becomes “${replacement}”. Skips files with unsaved edits. You can undo this.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirming(false)
                if (result !== undefined) void runReplace(result.files.map((file) => file.path))
              }}
            >
              Replace all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ReplacedNote({
  replaced,
  working,
  onUndo,
  onDismiss,
}: {
  readonly replaced: Replaced
  readonly working: boolean
  readonly onUndo: (() => void) | undefined
  readonly onDismiss: () => void
}) {
  const { result, unsaved } = replaced
  const skipped = [
    ...unsaved.map((path) => `${path}: unsaved in the editor`),
    ...result.skipped.map((each) => `${each.path}: ${each.reason}`),
  ]
  return (
    <div role="status" className="flex flex-col gap-1 px-3.5 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          {replaced.undone === true
            ? "Put back what was there."
            : result.replacements === 0
              ? "Nothing was replaced."
              : `Replaced ${plural(result.replacements, "result")} in ${plural(result.files.length, "file")}. The agent is told at its next turn.`}
        </span>
        {replaced.undone !== true && result.files.length > 0 && onUndo !== undefined && (
          <Button variant="ghost" size="xs" disabled={working} onClick={onUndo}>
            <Undo2 />
            Undo
          </Button>
        )}
        <Button variant="ghost" size="xs" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      {skipped.map((line) => (
        <span key={line} className="truncate text-warning" title={line}>
          {line}
        </span>
      ))}
      {replaced.error !== undefined && <span className="text-destructive">{replaced.error}</span>}
    </div>
  )
}
