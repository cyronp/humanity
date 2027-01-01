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
import type { ReactNode } from "react"
import { PlanPanel } from "@/features/plans/PlanPanel"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"
import { SecretPanel } from "./SecretPanel.tsx"

export function RequestView({
  approval,
  session,
  project,
  shelf,
  aside = false,
}: {
  readonly approval: Approval
  readonly session: Session
  readonly project: Project | undefined
  readonly shelf?: ReactNode
  /** Shown beside something the human may be typing in: takes neither the focus nor single keys. */
  readonly aside?: boolean
}) {
  const shortcuts = !aside
  if (approval._tag === "change") {
    return <ChangeCard change={approval.change} shelf={shelf} shortcuts={shortcuts} />
  }
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return (
        <QuestionPanel
          confirmation={confirmation}
          questions={questions}
          shelf={shelf}
          takesFocus={!aside}
        />
      )
    }
  }
  const plan = planIn(confirmation.toolName, confirmation.input)
  if (plan !== undefined) {
    return (
      <PlanPanel
        confirmation={confirmation}
        plan={plan}
        session={session}
        shelf={shelf}
        shortcuts={shortcuts}
      />
    )
  }
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup?.tool === "request_secret") {
    return <SecretPanel confirmation={confirmation} call={setup} shelf={shelf} />
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={session.projectId}
      shelf={shelf}
      shortcuts={shortcuts}
      sensitivePath={sensitivePathNamed(
        project === undefined ? [] : effectiveSettingsOf(project).sensitivePaths,
        confirmation.toolName,
        confirmation.input,
        session.worktreePath,
      )}
    />
  )
}
