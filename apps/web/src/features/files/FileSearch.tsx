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
  Regex,
  Replace,
  ReplaceAll,
  Undo2,
  WholeWord,
} from "lucide-react"
import { useEffect, useState } from "react"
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
import { describeCause } from "@/lib/errors"
import { replaceInFilesAtom, searchFilesAtom } from "./atoms.ts"
import { FileIcon } from "./FileIcon.tsx"
import { matchRange, replacementFor } from "./fileSearchView.ts"
import { nameOf } from "./tree.ts"

const SEARCH_DELAY_MS = 250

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
  icons,
  onReveal,
  replacing = false,
  onReplacingChange,
  isDirty = () => false,
  onReplaced = () => {},
  writeBack,
}: {
  readonly sessionId: SessionId
  readonly icons: boolean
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
  const [query, setQuery] = useState("")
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
      <div className="flex flex-col gap-1.5 border-b p-2">
        <div className="flex items-center gap-1">
          {onReplacingChange !== undefined && (
            <Toggle
              size="sm"
              pressed={replacing}
              onPressedChange={onReplacingChange}
              aria-label="Replace"
              title="Replace"
              className="w-6 min-w-6 px-0"
            >
              <ChevronRight className={cn("transition-transform", replacing && "rotate-90")} />
            </Toggle>
          )}
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search in files"
            aria-label="Search in files"
            className="h-7 min-w-0 flex-1 text-sm"
            spellCheck={false}
          />
          <Toggle
            size="sm"
            pressed={caseSensitive}
            onPressedChange={setCaseSensitive}
            aria-label="Match case"
            title="Match case"
          >
            <CaseSensitive />
          </Toggle>
          <Toggle
            size="sm"
            pressed={wholeWord}
            onPressedChange={setWholeWord}
            aria-label="Match whole word"
            title="Match whole word"
          >
            <WholeWord />
          </Toggle>
          <Toggle
            size="sm"
            pressed={regex}
            onPressedChange={setRegex}
            aria-label="Use a regular expression"
            title="Use a regular expression"
          >
            <Regex />
          </Toggle>
        </div>
        {showReplace && (
          <div className="flex items-center gap-1">
            <Input
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              placeholder={regex ? "Replace, $1 for a group" : "Replace"}
              aria-label="Replace with"
              className="ml-7 h-7 min-w-0 flex-1 text-sm"
              spellCheck={false}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={working || result === undefined || result.matches === 0}
              onClick={() => setConfirming(true)}
              aria-label="Replace all"
              title="Replace all"
            >
              {working ? <Spinner /> : <ReplaceAll />}
            </Button>
          </div>
        )}
        <Input
          value={include}
          onChange={(event) => setInclude(event.target.value)}
          placeholder="Files to include, e.g. *.ts, src/**"
          aria-label="Files to include"
          className="h-7 text-xs"
          spellCheck={false}
        />
        <Input
          value={exclude}
          onChange={(event) => setExclude(event.target.value)}
          placeholder="Files to exclude"
          aria-label="Files to exclude"
          className="h-7 text-xs"
          spellCheck={false}
        />
      </div>
      {replaced !== undefined && (
        <ReplacedNote
          replaced={replaced}
          working={working}
          onUndo={writeBack === undefined ? undefined : () => void undo()}
          onDismiss={() => setReplaced(undefined)}
        />
      )}
      <div className="min-h-0 flex-1 overflow-auto py-1 text-[0.8125rem] scrollbar-thin">
        {query === "" ? null : shown === undefined ? (
          <div className="flex items-center gap-2 px-3 py-2 text-muted-foreground">
            <Spinner /> Searching…
          </div>
        ) : shown.error !== undefined ? (
          <p className="px-3 py-2 text-destructive">{shown.error}</p>
        ) : result === undefined || result.matches === 0 ? (
          <p className="px-3 py-2 text-muted-foreground">No results.</p>
        ) : (
          <>
            <p className="px-3 pb-1 text-xs text-muted-foreground">
              {plural(result.matches, "result")} in {result.files.length} file
              {result.files.length === 1 ? "" : "s"}
              {result.truncated && ", more left out: narrow the search"}
              {showReplace && result.truncated && ". Replace all covers every match in these files"}
            </p>
            {result.files.map((file) => {
              const open = !collapsed.has(file.path)
              const unsaved = showReplace && isDirty(file.path)
              return (
                <div key={file.path} className="group/file relative">
                  <button
                    type="button"
                    className="flex w-full items-center gap-1 px-2 py-0.5 text-left hover:bg-muted/60"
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
                    <span className="truncate font-medium">{nameOf(file.path)}</span>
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
                        "ml-auto shrink-0 rounded-full bg-muted px-1.5 text-xs tabular-nums",
                        showReplace && !unsaved && "group-hover/file:invisible",
                      )}
                    >
                      {file.matches.length}
                    </span>
                  </button>
                  {showReplace && !unsaved && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={working}
                      onClick={() => void runReplace([file.path])}
                      aria-label={`Replace in ${file.path}`}
                      title="Replace in this file"
                      className="absolute top-0 right-1 hidden group-hover/file:flex"
                    >
                      <Replace />
                    </Button>
                  )}
                  {open &&
                    file.matches.map((match) => {
                      const range = matchRange(match, query, { caseSensitive, regex })
                      return (
                        <button
                          key={`${match.line}:${match.column}`}
                          type="button"
                          className="flex w-full items-baseline gap-2 py-0.5 pr-2 pl-8 text-left font-mono text-xs hover:bg-muted/60"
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
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {result === undefined
                ? "Replace all?"
                : `Replace ${plural(result.matches, "result")} in ${plural(result.files.length, "file")}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {`“${query}” becomes “${replacement}”. Files with unsaved edits in the editor are left alone; you can undo the rest right after.`}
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
    <div role="status" className="flex flex-col gap-1 border-b bg-muted/40 px-3 py-2 text-xs">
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
