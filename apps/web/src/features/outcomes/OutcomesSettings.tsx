import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_MODEL_INTELLIGENCE,
  type AgentProvider,
  type Attempt,
  type ModelOutcome,
  type OutcomeFilter,
  type OutcomeHistory,
  PROVIDER_NAMES,
  ReasoningEffort,
  summarizeOutcomes,
  TASK_CATEGORIES,
  TASK_CATEGORY_LABELS,
  type TaskCategory,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { ConfirmRemove } from "@/components/ConfirmRemove"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { projectsAtom } from "@/features/projects/atoms"
import { effortLabel } from "@/features/providers/effort"
import type { PickerModel } from "@/features/providers/models"
import { PROVIDER_IDS, ProviderIcon } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { closeSettings } from "@/features/settings/settings"
import { SwitchSetting } from "@/features/settings/SettingsFields"
import { SettingsFrame, SettingsGroup, SettingsPane } from "@/features/settings/SettingsLayout"
import { formatSpan } from "@/features/usage/usage"
import { formatTokens } from "@/features/session/usage"
import { failureMessage } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  excludeOutcomesAtom,
  markUndoneAtom,
  outcomeHistoryAtom,
  outcomePreferencesAtom,
  resetOutcomesAtom,
  setOutcomePreferencesAtom,
  setTaskCategoryAtom,
} from "./atoms.ts"
import {
  attemptNote,
  attemptsShown,
  costOf,
  firstPass,
  OUTCOME_PERIODS,
  outcomeName,
  type OutcomePeriod,
  periodStart,
} from "./outcomes.ts"

const ANY = "any"
const PAGE = 30
const REFRESH = { reactivityKeys: [keys.outcomes] }

export function OutcomesSettings() {
  const history = useAtomValue(outcomeHistoryAtom)
  const saved = useAtomValue(outcomePreferencesAtom)
  const preferences = AsyncResult.isSuccess(saved) ? saved.value : DEFAULT_MODEL_INTELLIGENCE
  const save = useAction(setOutcomePreferencesAtom)
  const reset = useAction(resetOutcomesAtom)
  const set = (change: Partial<typeof preferences>) =>
    void save.run({ payload: { preferences: { ...preferences, ...change } }, ...REFRESH })

  return (
    <SettingsFrame
      id="settings-outcomes"
      title="Outcomes"
      description="How each model did on your own work, by the checks of your projects. All of it stays on this computer."
    >
      <SettingsPane>
        <SettingsGroup title="Results">
          <AsyncView result={history} errorTitle="Could not read the outcomes">
            {(value) => <Outcomes history={value} />}
          </AsyncView>
        </SettingsGroup>
        <SettingsGroup title="Collection">
          <SwitchSetting
            label="Keep outcomes of new threads"
            detail="Which model ran, what its checks said and what it used. Never the prompt or the code."
            checked={preferences.collect}
            onCheckedChange={(collect) => set({ collect })}
          />
          {save.error !== undefined && <InlineError>{save.error}</InlineError>}
          <div className="pt-3">
            <ConfirmRemove
              label="Delete all outcomes"
              title="Delete all outcomes?"
              description="Your threads and their checks stay."
              confirmLabel="Delete"
              errorTitle="Could not delete them"
              trigger={
                <Button variant="outline" size="sm">
                  Delete all outcomes…
                </Button>
              }
              onConfirm={async () =>
                failureMessage(await reset.run({ payload: undefined, ...REFRESH }))
              }
            />
          </div>
        </SettingsGroup>
      </SettingsPane>
    </SettingsFrame>
  )
}

function Outcomes({ history }: { readonly history: OutcomeHistory }) {
  const projects = useAtomValue(projectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const { models } = useProviderModels()
  const known = Object.values(models).flat()
  const [now] = useState(() => new Date())
  const [projectId, setProjectId] = useState<string>(ANY)
  const [category, setCategory] = useState<TaskCategory | typeof ANY>(ANY)
  const [provider, setProvider] = useState<AgentProvider | typeof ANY>(ANY)
  const [model, setModel] = useState<string>(ANY)
  const [effort, setEffort] = useState<ReasoningEffort | "default" | typeof ANY>(ANY)
  const [period, setPeriod] = useState<OutcomePeriod>("all")
  const [openKey, setOpenKey] = useState<string>()
  const [limit, setLimit] = useState(PAGE)

  if (history.attempts.length === 0) {
    return (
      <p className="py-4 text-2sm text-muted-foreground">
        Nothing yet. A thread counts once its project&apos;s checks ran on a finished turn. Set
        checks under Projects, or run the same prompt on several models with “Compare models”.
      </p>
    )
  }

  const filter: OutcomeFilter = {
    ...(projectId === ANY ? {} : { projectId }),
    ...(category === ANY ? {} : { category }),
    ...(provider === ANY ? {} : { provider }),
    ...(model === ANY ? {} : { model }),
    ...(effort === ANY ? {} : { effort }),
    from: periodStart(period, now),
  }
  const { models: rows, separate, decisions } = summarizeOutcomes(history, filter)
  const attempts = attemptsShown(history.attempts, filter)
  const open = rows.find((row) => row.key === openKey)
  const listed =
    open === undefined
      ? attempts
      : attempts.filter((each) => open.sessions.includes(each.sessionId))
  const named = [...new Set(history.attempts.map((each) => each.model ?? ""))].filter(
    (value) => value !== "",
  )
  const undone = history.selections.filter(
    (each) =>
      (each.state === "single" || each.state === "combined" || each.state === "undone") &&
      attempts.some((attempt) => attempt.groupId === each.groupId),
  )
  const apart = [
    [separate.mixed, "used several models"],
    [separate.combined, "combined several runs"],
    [separate.forked, "forked from another thread"],
    [separate.imported, "imported"],
    [separate.excluded, "left out by you"],
  ].filter(([count]) => count !== 0)

  return (
    <div className="flex flex-col gap-4 pt-1">
      <div role="group" aria-label="Filters" className="flex flex-wrap gap-2">
        <Choice
          label="Project"
          value={projectId}
          onChange={setProjectId}
          options={[
            { value: ANY, label: "Every project" },
            ...list.map((project) => ({ value: project.id as string, label: project.name })),
          ]}
        />
        <Choice
          label="Kind of work"
          value={category}
          onChange={setCategory}
          options={[
            { value: ANY, label: "Any work" },
            ...TASK_CATEGORIES.map((value) => ({ value, label: TASK_CATEGORY_LABELS[value] })),
          ]}
        />
        <Choice
          label="Agent"
          value={provider}
          onChange={setProvider}
          options={[
            { value: ANY, label: "Any agent" },
            ...PROVIDER_IDS.map((value) => ({ value, label: PROVIDER_NAMES[value] })),
          ]}
        />
        {named.length > 1 && (
          <Choice
            label="Model"
            value={model}
            onChange={setModel}
            options={[
              { value: ANY, label: "Any model" },
              ...named.map((value) => ({ value, label: value })),
            ]}
          />
        )}
        <Choice
          label="Reasoning"
          value={effort}
          onChange={setEffort}
          options={[
            { value: ANY, label: "Any reasoning" },
            { value: "default", label: effortLabel(null) },
            ...ReasoningEffort.literals.map((value) => ({ value, label: effortLabel(value) })),
          ]}
        />
        <Choice label="Period" value={period} onChange={setPeriod} options={OUTCOME_PERIODS} />
      </div>

      {rows.length === 0 ? (
        <p className="text-2sm text-muted-foreground">No thread of one model matches.</p>
      ) : (
        <OutcomeTable rows={rows} known={known} openKey={openKey} onOpen={setOpenKey} />
      )}

      <p className="text-xs text-muted-foreground">
        The first complete run of the checks counts, not a later retry. The range is what the true
        rate may be, given so few attempts.
        {apart.length > 0 &&
          ` Counted for no model: ${apart.map(([count, why]) => `${count} ${why}`).join(", ")}.`}
        {decisions.undecided > 0 &&
          ` ${decisions.undecided} Arena ${decisions.undecided === 1 ? "comparison has" : "comparisons have"} no pick yet.`}
      </p>

      <section aria-label="Attempts" className="flex flex-col">
        <h4 className="pb-1 text-xs font-medium text-muted-foreground">
          {open === undefined
            ? "Threads"
            : `Threads of ${outcomeName(open, known)}, ${effortLabel(open.effort)}`}
        </h4>
        <ul className="divide-y divide-border/60">
          {listed.slice(0, limit).map((attempt) => (
            <AttemptRow
              key={attempt.sessionId}
              attempt={attempt}
              project={list.find((project) => project.id === attempt.projectId)?.name}
              name={outcomeName(attempt, known)}
            />
          ))}
        </ul>
        {listed.length > limit && (
          <Button
            variant="muted"
            size="sm"
            className="self-start"
            onClick={() => setLimit((current) => current + PAGE)}
          >
            Show more
          </Button>
        )}
      </section>

      {undone.length > 0 && (
        <Selections selections={undone} attempts={history.attempts} known={known} />
      )}
    </div>
  )
}

const CELL = "px-2 py-1.5 text-right align-top whitespace-nowrap tabular-nums"

function OutcomeTable({
  rows,
  known,
  openKey,
  onOpen,
}: {
  readonly rows: ReadonlyArray<ModelOutcome>
  readonly known: ReadonlyArray<PickerModel>
  readonly openKey: string | undefined
  readonly onOpen: (key: string | undefined) => void
}) {
  return (
    <div
      className="overflow-x-auto rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      role="region"
      aria-label="Outcomes by model"
      tabIndex={0}
    >
      <table className="w-full border-collapse text-left text-2sm">
        <caption className="sr-only">Outcomes by model and reasoning effort</caption>
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th scope="col" className="py-1.5 pr-2 font-medium">
              Model
            </th>
            {[
              "Passed first try",
              "Attempts",
              "Time to verified",
              "Arena picks",
              "Tokens",
              "Cost",
            ].map((label) => (
              <th key={label} scope="col" className={`${CELL} font-medium`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const pass = firstPass(row)
            const cost = costOf(row)
            return (
              <tr key={row.key} className="border-b border-border/60 last:border-0">
                <th
                  scope="row"
                  className="sticky left-0 bg-background py-1.5 pr-2 align-top font-normal whitespace-nowrap"
                >
                  <button
                    type="button"
                    aria-pressed={openKey === row.key}
                    title="Show its threads"
                    onClick={() => onOpen(openKey === row.key ? undefined : row.key)}
                    className="flex items-center gap-1.5 rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring aria-pressed:font-medium"
                  >
                    <ProviderIcon provider={row.provider} className="size-3.5 shrink-0" />
                    {outcomeName(row, known)}
                  </button>
                  <span className="text-xs text-muted-foreground">{effortLabel(row.effort)}</span>
                </th>
                <Cell value={pass.rate} detail={pass.detail} />
                <Cell
                  value={String(row.attempts)}
                  detail={row.incomplete === 0 ? undefined : `${row.incomplete} not evaluated`}
                />
                <Cell
                  value={
                    row.medianVerifiedMs === null ? "Unknown" : formatSpan(row.medianVerifiedMs)
                  }
                  detail={
                    row.medianWaitingMs === null || row.medianWaitingMs < 1000
                      ? undefined
                      : `${formatSpan(row.medianWaitingMs)} waiting for you`
                  }
                />
                <Cell
                  value={row.comparedGroups === 0 ? "–" : `${row.chosen} of ${row.comparedGroups}`}
                />
                <Cell value={formatTokens(row.tokens)} />
                <Cell value={cost.cost} detail={cost.detail} />
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Cell({ value, detail }: { readonly value: string; readonly detail?: string | undefined }) {
  return (
    <td className={CELL}>
      {value}
      {detail !== undefined && (
        <span className="block text-xs text-muted-foreground">{detail}</span>
      )}
    </td>
  )
}

function AttemptRow({
  attempt,
  project,
  name,
}: {
  readonly attempt: Attempt
  readonly project: string | undefined
  readonly name: string
}) {
  const navigate = useNavigate()
  const change = useAction(setTaskCategoryAtom)
  const exclude = useAction(excludeOutcomesAtom)
  const { sessionId, projectId, excluded } = attempt
  const error = change.error ?? exclude.error
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-2sm">
      <div className="min-w-0 flex-1 basis-56">
        <button
          type="button"
          className="block max-w-full truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => {
            closeSettings()
            void navigate({
              to: "/projects/$projectId/sessions/$sessionId",
              params: { projectId, sessionId },
            })
          }}
        >
          {attempt.title}
        </button>
        <p className="truncate text-xs text-muted-foreground">
          {[
            project,
            name,
            attemptNote(attempt),
            excluded ? "Left out" : undefined,
            new Date(attempt.submittedAt).toLocaleDateString(),
          ]
            .filter((part) => part !== undefined)
            .join(" · ")}
        </p>
      </div>
      <Choice
        label={`Kind of work of ${attempt.title}`}
        value={attempt.category}
        onChange={(category) => void change.run({ payload: { sessionId, category }, ...REFRESH })}
        options={TASK_CATEGORIES.map((value) => ({ value, label: TASK_CATEGORY_LABELS[value] }))}
      />
      <Button
        size="xs"
        variant="ghost"
        disabled={exclude.pending}
        onClick={() =>
          void exclude.run({
            payload: { sessionIds: [sessionId], excluded: !excluded },
            ...REFRESH,
          })
        }
      >
        {excluded ? "Count it" : "Leave out"}
      </Button>
      {error !== undefined && <InlineError className="basis-full">{error}</InlineError>}
    </li>
  )
}

function Selections({
  selections,
  attempts,
  known,
}: {
  readonly selections: OutcomeHistory["selections"]
  readonly attempts: ReadonlyArray<Attempt>
  readonly known: ReadonlyArray<PickerModel>
}) {
  const mark = useAction(markUndoneAtom)
  return (
    <section aria-label="Arena picks" className="flex flex-col">
      <h4 className="pb-1 text-xs font-medium text-muted-foreground">Arena picks</h4>
      <ul className="divide-y divide-border/60">
        {selections.map((selection) => {
          const chosen = attempts.find((each) => each.sessionId === selection.sessionId)
          const title = attempts.find((each) => each.groupId === selection.groupId)?.title
          const undone = selection.state === "undone"
          return (
            <li key={selection.groupId} className="flex items-center gap-2 py-2 text-2sm">
              <p className="min-w-0 flex-1">
                <span className="block truncate">{title}</span>
                <span className="text-xs text-muted-foreground">
                  {undone
                    ? "The applied result was undone, so nobody won"
                    : selection.state === "combined"
                      ? "A combined result, so nobody won"
                      : `Picked ${chosen === undefined ? "a deleted run" : outcomeName(chosen, known)}`}
                </span>
              </p>
              <Button
                size="xs"
                variant="ghost"
                disabled={mark.pending}
                onClick={() =>
                  void mark.run({
                    payload: { groupId: selection.groupId, undone: !undone },
                    ...REFRESH,
                  })
                }
              >
                {undone ? "Count the pick" : "I undid this"}
              </Button>
            </li>
          )
        })}
      </ul>
      {mark.error !== undefined && <InlineError>{mark.error}</InlineError>}
    </section>
  )
}
