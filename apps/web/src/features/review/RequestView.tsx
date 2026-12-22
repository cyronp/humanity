import {
  type Approval,
  effectiveSettingsOf,
  parseQuestions,
  type Project,
  QUESTION_TOOL,
  sensitivePathNamed,
  type Session,
} from "@humanity/contracts"
import { cn } from "cn"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"
import type { DecisionLayout } from "./DecisionCard.tsx"

export function RequestView({
  approval,
  session,
  project,
  layout,
}: {
  readonly approval: Approval
  readonly session: Session
  readonly project: Project | undefined
  readonly layout: DecisionLayout
}) {
  if (approval._tag === "change") return <ChangeCard change={approval.change} layout={layout} />
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return (
        <div className={cn(layout === "pane" ? "min-h-0 flex-1 overflow-y-auto p-4" : "p-2")}>
          <QuestionPanel
            confirmation={confirmation}
            questions={questions}
            autoFocus={layout === "inline"}
          />
        </div>
      )
    }
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={session.projectId}
      layout={layout}
      shortcuts
      sensitivePath={sensitivePathNamed(
        project === undefined ? [] : effectiveSettingsOf(project).sensitivePaths,
        confirmation.toolName,
        confirmation.input,
        session.worktreePath,
      )}
    />
  )
}
