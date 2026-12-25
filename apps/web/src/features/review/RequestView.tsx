import {
  type Approval,
  effectiveSettingsOf,
  parseQuestions,
  type Project,
  QUESTION_TOOL,
  sensitivePathNamed,
  type Session,
} from "@humanity/contracts"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"

export function RequestView({
  approval,
  session,
  project,
}: {
  readonly approval: Approval
  readonly session: Session
  readonly project: Project | undefined
}) {
  if (approval._tag === "change") return <ChangeCard change={approval.change} layout="pane" />
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <QuestionPanel confirmation={confirmation} questions={questions} autoFocus={false} />
        </div>
      )
    }
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={session.projectId}
      layout="pane"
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
