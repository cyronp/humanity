import {
  type Approval,
  effectiveSettingsOf,
  parseQuestions,
  planIn,
  type Project,
  QUESTION_TOOL,
  sensitivePathNamed,
  type Session,
  setupCall,
} from "@humanity/contracts"
import { PlanPanel } from "@/features/plans/PlanPanel"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"
import { SecretPanel } from "./SecretPanel.tsx"

export function RequestView({
  approval,
  session,
  project,
}: {
  readonly approval: Approval
  readonly session: Session
  readonly project: Project | undefined
}) {
  if (approval._tag === "change") return <ChangeCard change={approval.change} />
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return <QuestionPanel confirmation={confirmation} questions={questions} />
    }
  }
  const plan = planIn(confirmation.toolName, confirmation.input)
  if (plan !== undefined) {
    return <PlanPanel confirmation={confirmation} plan={plan} session={session} />
  }
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup?.tool === "request_secret") {
    return <SecretPanel confirmation={confirmation} call={setup} />
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={session.projectId}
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
