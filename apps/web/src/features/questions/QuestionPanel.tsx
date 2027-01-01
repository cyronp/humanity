import {
  answerFor,
  collectAnswers,
  EMPTY_QUESTION_DRAFT,
  type PendingConfirmation,
  type Question,
  type QuestionAnswers,
  type QuestionDraft,
  toggleOption,
  typeOwnAnswer,
} from "@humanity/contracts"
import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire"
import { cn } from "cn"
import { Check } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import {
  Questionnaire,
  QuestionnaireChoices,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSubmit,
} from "@/components/ui/questionnaire"
import { TRAY_BUTTON, Tray, TrayFooter, TrayHeader, TrayWell } from "@/features/review/Tray"
import { decideConfirmationAtom } from "@/features/session/atoms"
import { useIsActivePane } from "@/lib/activePane"
import { useAction } from "@/lib/useAction"

function RowMark({
  index,
  chosen,
  multi,
}: {
  readonly index: number
  readonly chosen: boolean
  readonly multi: boolean
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center text-xs tabular-nums",
        multi ? "rounded-md" : "rounded-full",
        chosen ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
      )}
    >
      {chosen ? <Check className="size-3" /> : index + 1}
    </span>
  )
}

const ROW =
  "flex w-full items-start gap-2.5 rounded-lg py-2 pr-3 pl-3 text-left text-sm data-[active=true]:bg-foreground/5 has-[input[type=checkbox]:focus-visible]:ring-2 has-[input[type=radio]:focus-visible]:ring-2 has-[input]:ring-ring has-[input]:ring-inset"

const itemName = (index: number) => `question-${index}`

export function QuestionPanel({
  confirmation,
  questions,
  shelf,
  takesFocus = true,
}: {
  readonly confirmation: PendingConfirmation
  readonly questions: ReadonlyArray<Question>
  readonly shelf?: ReactNode
  readonly takesFocus?: boolean
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const [step, setStep] = useState(0)
  const [drafts, setDrafts] = useState<ReadonlyArray<QuestionDraft>>(() =>
    questions.map(() => EMPTY_QUESTION_DRAFT),
  )
  const [active, setActive] = useState(0)
  const [came, setCame] = useState<string>()
  const form = useRef<HTMLFormElement>(null)

  const inActivePane = useIsActivePane()
  const takeFocus = useEffectEvent(() => {
    if (inActivePane && takesFocus)
      form.current?.querySelector<HTMLElement>("fieldset[data-active]")?.focus()
  })
  useEffect(() => takeFocus(), [])

  const answers = collectAnswers(questions, drafts)

  const send = async (
    payload:
      | { readonly decision: "allow"; readonly answers: QuestionAnswers }
      | { readonly decision: "deny" },
  ) => {
    if (pending) return
    await decide({ payload: { confirmationId: confirmation.id, ...payload } })
  }

  const setDraft = (index: number, next: QuestionDraft) =>
    setDrafts((current) => current.map((existing, at) => (at === index ? next : existing)))

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as HTMLElement
    if (target instanceof HTMLInputElement && target.type === "text") return
    const options = questions[step]?.options.length ?? 0
    if (event.key !== String(options + 1)) return
    event.preventDefault()
    event.currentTarget
      .querySelector<HTMLInputElement>("fieldset[data-active] input[type=text]")
      ?.focus()
  }

  return (
    <div className="flex flex-col gap-2">
      {error !== undefined && <ErrorNote title="The answer was not sent" message={error} />}
      <Tray shelf={shelf}>
        <Questionnaire
          ref={form}
          item={itemName(step)}
          onItemChange={(name) => {
            const next = Number(name.slice("question-".length))
            setCame(next > step ? "slide-in-from-right-4" : "slide-in-from-left-4")
            setStep(next)
            setActive(0)
          }}
          shortcuts="numbers"
          onKeyDown={onKeyDown}
          onSubmit={(event) => {
            event.preventDefault()
            if (answers !== undefined) void send({ decision: "allow", answers })
          }}
          className="gap-0 outline-none"
        >
          {questions.map((question, index) => {
            const draft = drafts[index] ?? EMPTY_QUESTION_DRAFT
            const multi = question.multiSelect === true
            const answered = answerFor(question, draft) !== ""
            const last = index === questions.length - 1
            const isActive = (row: number) => index === step && active === row
            return (
              <QuestionnaireItem
                key={itemName(index)}
                name={itemName(index)}
                multiple={multi}
                required
                aria-label={`The agent asks: ${question.question}`}
                className={cn(
                  "gap-0",
                  came !== undefined &&
                    index === step &&
                    cn("animate-in duration-150 ease-out fade-in-0", came),
                )}
              >
                <QuestionnairePrimitive.Title className="contents">
                  <TrayHeader
                    title={question.question}
                    detail={
                      question.link !== undefined && /^https?:/i.test(question.link) ? (
                        <a
                          href={question.link}
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2"
                        >
                          {question.link}
                        </a>
                      ) : multi ? (
                        "Pick all that apply."
                      ) : undefined
                    }
                  >
                    {questions.length > 1 && (
                      <QuestionnaireProgress className="min-h-0 min-w-0 shrink-0 leading-5 font-normal">
                        {index + 1} of {questions.length}
                      </QuestionnaireProgress>
                    )}
                  </TrayHeader>
                </QuestionnairePrimitive.Title>
                <TrayWell className="p-1.5">
                  <QuestionnaireChoices className="flex flex-col gap-0">
                    {question.options.map((option, at) => {
                      const chosen = draft.selected.includes(option.label)
                      return (
                        <QuestionnairePrimitive.Choice
                          key={option.label}
                          value={option.label}
                          checked={chosen}
                          onChange={() =>
                            setDraft(index, toggleOption(question, draft, option.label))
                          }
                          data-active={isActive(at)}
                          onMouseMove={() => setActive(at)}
                          className={cn(ROW, "relative")}
                        >
                          <QuestionnairePrimitive.ChoiceInput
                            onFocus={() => setActive(at)}
                            className="absolute inset-0 z-10 size-full cursor-pointer opacity-0"
                          />
                          <RowMark index={at} chosen={chosen} multi={multi} />
                          <QuestionnairePrimitive.ChoiceLabel className="min-w-0">
                            <span className="mr-1.5">{option.label}</span>
                            {option.description !== undefined && (
                              <span className="text-2sm text-muted-foreground">
                                {option.description}
                              </span>
                            )}
                          </QuestionnairePrimitive.ChoiceLabel>
                        </QuestionnairePrimitive.Choice>
                      )
                    })}
                    <div
                      data-active={isActive(question.options.length)}
                      onMouseMove={() => setActive(question.options.length)}
                      className={cn(ROW, "items-center")}
                    >
                      <RowMark
                        index={question.options.length}
                        chosen={draft.own.trim() !== ""}
                        multi={multi}
                      />
                      <QuestionnairePrimitive.Input
                        value={draft.own}
                        onChange={(event) =>
                          setDraft(index, typeOwnAnswer(question, draft, event.target.value))
                        }
                        onFocus={() => setActive(question.options.length)}
                        placeholder="Something else"
                        aria-label="Your own answer"
                        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
                      />
                    </div>
                  </QuestionnaireChoices>
                </TrayWell>
                <TrayFooter>
                  <Hint label="Skips the question">
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => void send({ decision: "deny" })}
                      disabled={pending}
                      className={cn(TRAY_BUTTON, "px-2.5")}
                    >
                      Talk about it
                    </Button>
                  </Hint>
                  <div className="ml-auto flex items-center gap-1">
                    <QuestionnairePrevious
                      variant="muted"
                      size="sm"
                      className={TRAY_BUTTON}
                      disabled={pending}
                    >
                      Back
                    </QuestionnairePrevious>
                    {last ? (
                      <QuestionnaireSubmit
                        size="sm"
                        className={TRAY_BUTTON}
                        disabled={pending || answers === undefined}
                      >
                        Submit
                      </QuestionnaireSubmit>
                    ) : (
                      <QuestionnaireNext
                        size="sm"
                        className={TRAY_BUTTON}
                        disabled={pending || !answered}
                      >
                        Next
                      </QuestionnaireNext>
                    )}
                  </div>
                </TrayFooter>
              </QuestionnaireItem>
            )
          })}
        </Questionnaire>
      </Tray>
    </div>
  )
}
