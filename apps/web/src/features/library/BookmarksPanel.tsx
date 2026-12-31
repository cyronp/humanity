import { useAtomValue } from "@effect/atom-react"
import { type Bookmark, type BookmarkKind, matchesBookmark } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useDeferredValue, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { EditKept } from "@/features/keep/KeptHere"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { GuestHeader, PaneWell } from "@/features/session/panel/Pane"
import { openReplay } from "@/features/replay/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { useTool } from "@/features/workflow/useWorkflow"
import { bookmarksAtom, removeBookmarkAtom } from "./atoms.ts"

const EVERY = "every"
const REFRESH = { reactivityKeys: [keys.bookmarks] }

const KIND: Readonly<Record<BookmarkKind, string>> = {
  message: "Message",
  decision: "Decision",
  replay: "Replay",
}

/** What you kept from your threads. It stays open while you go from one to the next. */
export default function BookmarksPanel({
  projectId,
  onClose,
  leave,
}: {
  readonly projectId: string | undefined
  readonly onClose: () => void
  /** Uncovers the page, where the panel covers it. */
  readonly leave: () => void
}) {
  const result = useAtomValue(bookmarksAtom)
  const projects = useAtomValue(threadProjectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const [scope, setScope] = useState(projectId ?? EVERY)
  const [query, setQuery] = useState("")
  const sought = useDeferredValue(query.trim())
  return (
    <>
      <GuestHeader name="Bookmarks" onClose={onClose}>
        <span className="shrink-0 pl-1.5 font-medium">Bookmarks</span>
        <Choice
          label="Project"
          className="max-w-44 min-w-24 shrink-[4]"
          value={scope}
          onChange={setScope}
          options={[
            { value: EVERY, label: "Every project" },
            ...list.map((project) => ({ value: project.id as string, label: project.name })),
          ]}
        />
      </GuestHeader>
      <PaneWell>
        <div className="border-b border-(--frame) p-1.5">
          <Input
            type="search"
            aria-label="Search bookmarks"
            placeholder="Search titles and notes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <ScrollArea className="min-h-0 flex-1" viewportClassName="px-3.5 py-1">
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
                      ? "None yet. Use “Keep this” on a message."
                      : "No bookmark matches."}
                  </p>
                )
              }
              return (
                <ul className="divide-y divide-border/60">
                  {shown.map((bookmark) => (
                    <BookmarkRow key={bookmark.id} bookmark={bookmark} onOpened={leave} />
                  ))}
                </ul>
              )
            }}
          </AsyncView>
        </ScrollArea>
      </PaneWell>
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
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <li className="py-2.5">
        <EditKept kept={{ kind: "bookmark", bookmark }} onDone={() => setEditing(false)} />
      </li>
    )
  }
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
        <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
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
