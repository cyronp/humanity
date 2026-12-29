import { useAtomValue } from "@effect/atom-react"
import {
  type Bookmark,
  type BookmarkDraft,
  type BookmarkKind,
  matchesBookmark,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type FormEvent, useDeferredValue, useId, useMemo, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { openReplay } from "@/features/replay/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { useTool } from "@/features/workflow/useWorkflow"
import {
  bookmarkDialog,
  bookmarksAtom,
  bookmarksDialog,
  removeBookmarkAtom,
  saveBookmarkAtom,
} from "./atoms.ts"

const EVERY = "every"
const REFRESH = { reactivityKeys: [keys.bookmarks] }

const KIND: Readonly<Record<BookmarkKind, string>> = {
  message: "Message",
  decision: "Decision",
  replay: "Replay",
}

const NONE: ReadonlyArray<PaletteCommand> = []

export function BookmarkDialogs() {
  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "bookmarks.open",
        title: "Bookmarks",
        group: "View",
        keywords: ["saved", "messages", "notes", "favorites"],
        run: () => bookmarksDialog.show({ projectId: undefined }),
      },
    ],
    [],
  )
  usePaletteCommands("bookmarks", useTool("library") ? commands : NONE)
  return (
    <>
      <FeatureDialog
        state={bookmarkDialog}
        title="Bookmark"
        description="Find it again from the list of bookmarks, in the command palette."
      >
        {(draft, close) => (
          <BookmarkForm key={`${draft.kind}:${draft.targetId}`} draft={draft} onDone={close} />
        )}
      </FeatureDialog>
      <FeatureDialog
        state={bookmarksDialog}
        title="Bookmarks"
        description="What you kept from your threads."
      >
        {({ projectId }, close) => (
          <BookmarkList key={projectId ?? EVERY} projectId={projectId} onDone={close} />
        )}
      </FeatureDialog>
    </>
  )
}

function BookmarkForm({
  draft,
  onDone,
}: {
  readonly draft: BookmarkDraft
  readonly onDone: () => void
}) {
  const id = useId()
  const [title, setTitle] = useState(draft.title)
  const [note, setNote] = useState(draft.note)
  const [problem, setProblem] = useState<string>()
  const save = useAction(saveBookmarkAtom)
  const error = problem ?? save.error

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (title.trim() === "") return setProblem("Give it a title.")
    const exit = await save.run({
      payload: { bookmark: { ...draft, title: title.trim(), note } },
      ...REFRESH,
    })
    if (Exit.isSuccess(exit)) onDone()
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <div className="well flex flex-col gap-4 p-3.5 smooth-16">
        <LabeledField label="Title" htmlFor={`${id}-title`}>
          <Input
            id={`${id}-title`}
            autoFocus
            value={title}
            maxLength={200}
            onChange={(event) => {
              setTitle(event.target.value)
              setProblem(undefined)
            }}
          />
        </LabeledField>
        <LabeledField label="Note (optional)" htmlFor={`${id}-note`}>
          <Textarea
            id={`${id}-note`}
            value={note}
            rows={3}
            maxLength={2_000}
            onChange={(event) => setNote(event.target.value)}
          />
        </LabeledField>
      </div>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.pending}>
          Save bookmark
        </Button>
      </DialogFooter>
    </form>
  )
}

function BookmarkList({
  projectId,
  onDone,
}: {
  readonly projectId: string | undefined
  readonly onDone: () => void
}) {
  const result = useAtomValue(bookmarksAtom)
  const projects = useAtomValue(threadProjectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const [scope, setScope] = useState(projectId ?? EVERY)
  const [query, setQuery] = useState("")
  const sought = useDeferredValue(query.trim())
  return (
    <>
      <div className="flex flex-wrap gap-2 px-1 pb-2">
        <Choice
          label="Project"
          value={scope}
          onChange={setScope}
          options={[
            { value: EVERY, label: "Every project" },
            ...list.map((project) => ({ value: project.id as string, label: project.name })),
          ]}
        />
        <Input
          type="search"
          aria-label="Search bookmarks"
          placeholder="Search titles and notes"
          className="min-w-40 flex-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="px-3.5 py-1">
        <AsyncView result={result} errorTitle="Could not read the bookmarks">
          {(bookmarks) => {
            const shown = bookmarks.filter(
              (each) =>
                (scope === EVERY || each.projectId === scope) &&
                (sought === "" || matchesBookmark(each, sought)),
            )
            if (shown.length === 0) {
              return (
                <p className="py-6 text-center text-2sm text-muted-foreground">
                  {bookmarks.length === 0
                    ? "None yet. Keep a message from the menu under it."
                    : "No bookmark matches."}
                </p>
              )
            }
            return (
              <ul className="divide-y divide-border/60">
                {shown.map((bookmark) => (
                  <BookmarkRow key={bookmark.id} bookmark={bookmark} onOpened={onDone} />
                ))}
              </ul>
            )
          }}
        </AsyncView>
      </ScrollArea>
    </>
  )
}

function BookmarkRow({
  bookmark,
  onOpened,
}: {
  readonly bookmark: Bookmark
  readonly onOpened: () => void
}) {
  const navigate = useNavigate()
  const remove = useAction(removeBookmarkAtom)
  const replays = useTool("replay")
  const { id, title, note, kind, available, sessionId, projectId, messageId } = bookmark
  const open = () => {
    onOpened()
    if (kind === "replay" && replays) openReplay({ sessionId, entryId: bookmark.targetId })
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId, sessionId },
      ...(messageId === null ? {} : { search: { message: messageId } }),
    })
  }
  return (
    <li className="flex items-start gap-2 py-2.5">
      <div className="min-w-0 flex-1">
        {available ? (
          <button
            type="button"
            onClick={open}
            className="max-w-full rounded-sm text-left text-sm wrap-anywhere outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {title}
          </button>
        ) : (
          <p className="text-sm wrap-anywhere text-muted-foreground">{title}</p>
        )}
        {note !== "" && (
          <p className="text-2sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">{note}</p>
        )}
        <p className="truncate text-xs text-muted-foreground">
          {available
            ? `${KIND[kind]} in ${bookmark.threadTitle}`
            : `Unavailable: its ${kind === "replay" ? "replay entry" : kind} was removed`}
          {" · "}
          {new Date(bookmark.createdAt).toLocaleDateString()}
        </p>
        {remove.error !== undefined && <InlineError>{remove.error}</InlineError>}
      </div>
      {available && (
        <Button
          size="xs"
          variant="ghost"
          onClick={() =>
            bookmarkDialog.show({
              sessionId,
              kind,
              targetId: bookmark.targetId,
              messageId,
              title,
              note,
            })
          }
        >
          Edit
        </Button>
      )}
      <Button
        size="xs"
        variant={available ? "ghost" : "outline"}
        disabled={remove.pending}
        aria-label={`Remove “${title}”`}
        onClick={() => void remove.run({ payload: { id }, ...REFRESH })}
      >
        Remove
      </Button>
    </li>
  )
}
