import { createFileRoute } from "@tanstack/react-router"
import { keepingBeside, parseThreadSearch } from "@/features/panes/panes"
import { ThreadPanes } from "@/features/panes/ThreadPanes"

export const Route = createFileRoute("/projects/$projectId/sessions/$sessionId")({
  validateSearch: parseThreadSearch,
  search: { middlewares: [({ search, next }) => keepingBeside(search, next(search))] },
  component: SessionRoute,
})

function SessionRoute() {
  const { projectId, sessionId } = Route.useParams()
  return <ThreadPanes projectId={projectId} sessionId={sessionId} search={Route.useSearch()} />
}
