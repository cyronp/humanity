import { ProjectId } from "@humanity/contracts"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { NewChat } from "@/features/home/NewChat"

interface HomeSearch {
  readonly project?: ProjectId | undefined
  readonly prompt?: string | undefined
  readonly draftOf?: string | undefined
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    ...(typeof search["project"] === "string" && search["project"] !== ""
      ? { project: ProjectId.make(search["project"]) }
      : {}),
    ...(typeof search["prompt"] === "string" && search["prompt"] !== ""
      ? { prompt: search["prompt"] }
      : {}),
    ...(typeof search["draftOf"] === "string" && search["draftOf"] !== ""
      ? { draftOf: search["draftOf"] }
      : {}),
  }),
  component: HomePage,
})

function HomePage() {
  const { project, prompt, draftOf } = Route.useSearch()
  const navigate = useNavigate({ from: "/" })
  const [initialPrompt] = useState(prompt)
  const [initialDraftOf] = useState(draftOf)
  useEffect(() => {
    if (prompt !== undefined || draftOf !== undefined) {
      void navigate({
        search: (previous) => ({ ...previous, prompt: undefined, draftOf: undefined }),
        replace: true,
      })
    }
  }, [prompt, draftOf, navigate])
  return <NewChat projectId={project} initialPrompt={initialPrompt} draftOf={initialDraftOf} />
}
