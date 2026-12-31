import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import type { ProjectId } from "@humanity/contracts"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { LivingMark } from "@/components/brand/LivingMark"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { cloneProjectAtom } from "@/features/github/atoms"
import { AppHeader } from "@/features/layout/AppHeader"
import { addLocalProjectAtom, projectsAtom } from "@/features/projects/atoms"
import { useProviderStatuses } from "@/features/providers/useProviderModels"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { WorkflowSwitches } from "@/features/workflow/WorkflowSwitches"
import { AgentsStep } from "./AgentsStep.tsx"
import { closeOnboarding, type OnboardingStep, openOnboarding } from "./state.ts"
import { type Pick, togglePick } from "./picks.ts"
import { ProjectsStep } from "./ProjectsStep.tsx"

const TITLES: Readonly<Record<OnboardingStep, string>> = {
  agents: "Which agents do you use?",
  workflow: "Which tools do you want?",
  projects: "What do you want to work on?",
}

const STEPS: ReadonlyArray<OnboardingStep> = ["agents", "workflow", "projects"]

export function Onboarding({ step }: { readonly step: OnboardingStep }) {
  const [picks, setPicks] = useState<ReadonlyArray<Pick>>([])
  const [last, setLast] = useState({ step, came: "" })
  if (last.step !== step) {
    const forward = STEPS.indexOf(step) > STEPS.indexOf(last.step)
    setLast({ step, came: forward ? "slide-in-from-right-6" : "slide-in-from-left-6" })
  }
  const moved =
    last.came === "" ? undefined : cn("animate-in duration-200 ease-out fade-in-0", last.came)
  useCloseOnNavigation()
  return (
    <>
      <AppHeader>{null}</AppHeader>
      <div
        className={cn(
          "m-auto flex w-full flex-col items-center px-4 transition-[max-width] duration-200 ease-out pt-14 pb-[max(1.5rem,8svh)]",
          step === "workflow" ? "max-w-2xl" : "max-w-lg",
        )}
      >
        <LivingMark size={48} />
        <h1
          key={step}
          className={cn(
            "mt-5 mb-6 text-center text-2xl font-semibold tracking-tight text-balance",
            moved,
          )}
        >
          {TITLES[step]}
        </h1>
        <section
          aria-label="First-time setup"
          className="tray w-full overflow-clip border p-1 smooth-20"
        >
          <div key={step} className={cn(moved)}>
            {step === "agents" && <Agents />}
            {step === "workflow" && <WorkflowStep />}
            {step === "projects" && <Projects picks={picks} onPicks={setPicks} />}
          </div>
        </section>
      </div>
    </>
  )
}

function Agents() {
  const statuses = useProviderStatuses()
  const connected = Object.entries(statuses).flatMap(([provider, status]) =>
    AsyncResult.isSuccess(status) && status.value.connection._tag === "Connected" ? [provider] : [],
  )
  const ready = connected.length > 0
  return (
    <>
      <AgentsStep claudeReady={connected.includes("claude-code")} />
      <Footer note={ready ? "1 of 3" : "Sign in to one to continue"}>
        {!ready && <SkipButton />}
        <Button
          className="rounded-full px-3.5 text-2sm"
          disabled={!ready}
          onClick={() => openOnboarding("workflow")}
        >
          Continue
        </Button>
      </Footer>
    </>
  )
}

function WorkflowStep() {
  return (
    <>
      <div className="well overflow-hidden smooth-16">
        <ScrollArea viewportClassName="scroll-fade-y max-h-[min(34rem,58svh)]">
          <div className="settings-fields flex flex-col px-3.5 py-3">
            <WorkflowSwitches />
          </div>
        </ScrollArea>
      </div>
      <Footer
        start={
          <Button
            variant="muted"
            className="rounded-full px-3.5 text-2sm"
            onClick={() => openOnboarding("agents")}
          >
            Back
          </Button>
        }
        note="2 of 3. Settings has these too."
      >
        <Button className="rounded-full px-3.5 text-2sm" onClick={() => openOnboarding("projects")}>
          Continue
        </Button>
      </Footer>
    </>
  )
}

interface Failure {
  readonly name: string
  readonly message: string
}

function Projects({
  picks,
  onPicks,
}: {
  readonly picks: ReadonlyArray<Pick>
  readonly onPicks: (picks: ReadonlyArray<Pick>) => void
}) {
  const result = useAtomValue(projectsAtom)
  const projects = AsyncResult.isSuccess(result) ? result.value : []
  const refreshProjects = useAtomRefresh(projectsAtom)
  const addLocal = useAtomSet(addLocalProjectAtom, { mode: "promiseExit" })
  const clone = useAtomSet(cloneProjectAtom, { mode: "promiseExit" })
  const navigate = useNavigate()
  const [adding, setAdding] = useState<Pick>()
  const [failures, setFailures] = useState<ReadonlyArray<Failure>>([])
  const first = useRef<ProjectId>(undefined)
  const canStart = picks.length > 0 || projects.length > 0

  const add = async (pick: Pick) =>
    pick.source.kind === "local"
      ? addLocal({ payload: { path: pick.source.path }, reactivityKeys: [keys.projects] })
      : clone(pick.source.target)

  const start = async () => {
    setFailures([])
    const failed: Array<Pick> = []
    const messages: Array<Failure> = []
    for (const pick of picks) {
      setAdding(pick)
      const exit = await add(pick)
      if (Exit.isSuccess(exit)) {
        first.current ??= exit.value?.id
        if (pick.source.kind === "clone") refreshProjects()
      } else {
        failed.push(pick)
        messages.push({ name: pick.name, message: describeCause(exit.cause) })
      }
    }
    setAdding(undefined)
    onPicks(failed)
    setFailures(messages)
    if (failed.length > 0) return
    if (first.current !== undefined) {
      await navigate({ to: "/", search: { project: first.current } })
    }
    closeOnboarding()
  }

  return (
    <>
      <fieldset disabled={adding !== undefined} className="min-w-0 disabled:opacity-60">
        <ProjectsStep
          projects={projects}
          picks={picks}
          onToggle={(pick) => {
            setFailures([])
            onPicks(togglePick(picks, pick))
          }}
        />
      </fieldset>
      {failures.map(({ name, message }) => (
        <InlineError key={name} className="px-3.75 pt-2 pb-1">
          {name}: {message}
        </InlineError>
      ))}
      <Footer
        start={
          <Button
            variant="muted"
            className="rounded-full px-3.5 text-2sm"
            disabled={adding !== undefined}
            onClick={() => openOnboarding("workflow")}
          >
            Back
          </Button>
        }
        note={
          adding !== undefined ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <Spinner className="size-3.5 shrink-0" />
              <span className="truncate">
                {adding.source.kind === "clone" ? "Cloning" : "Adding"} {adding.name}…
              </span>
            </span>
          ) : picks.length > 0 ? (
            `${picks.length} picked`
          ) : null
        }
      >
        {!canStart && <SkipButton />}
        <Button
          className="rounded-full px-3.5 text-2sm"
          disabled={!canStart || adding !== undefined}
          onClick={() => void start()}
        >
          Start
        </Button>
      </Footer>
    </>
  )
}

function SkipButton() {
  return (
    <Button variant="muted" className="rounded-full px-3 text-2sm" onClick={closeOnboarding}>
      Skip
    </Button>
  )
}

function Footer({
  start,
  note,
  children,
}: {
  readonly start?: ReactNode
  readonly note: ReactNode
  readonly children: ReactNode
}) {
  return (
    <footer className="flex items-center gap-1 pt-1">
      {start}
      <div
        aria-live="polite"
        className={cn(
          "min-w-0 flex-1 truncate pr-2.5 text-xs text-muted-foreground",
          start === undefined ? "pl-3.75" : "pl-1",
        )}
      >
        {note}
      </div>
      {children}
    </footer>
  )
}

/** Opening a thread or a project from the sidebar leaves the setup. */
function useCloseOnNavigation() {
  const place = useRouterState({
    select: ({ location }) =>
      `${location.pathname} ${(location.search as { readonly project?: string }).project ?? ""}`,
  })
  const opened = useRef(place)
  useEffect(() => {
    if (place !== opened.current) closeOnboarding()
  }, [place])
}
