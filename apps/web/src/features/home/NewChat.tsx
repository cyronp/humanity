import { cn } from "cn"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type Autonomy,
  onlyInAuto,
  type Project,
  type ProjectId,
  type ReasoningEffort,
  type Session,
  type TerminalOwner,
} from "@humanity/contracts"
import { Link, useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { COMPARE_RUNS, isNoProject, NO_PROJECT, NO_PROJECT_ID } from "@humanity/contracts"
import { Columns3, FolderPlus, History, RotateCcw } from "lucide-react"
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react"
import { DitherHorizon } from "@/components/brand/DitherHorizon"
import { LivingMark } from "@/components/brand/LivingMark"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { AddMenu } from "@/features/chat/AddMenu"
import { KeyHint, SendButton } from "@/features/chat/ChatBox"
import { ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { PromptBox, usePromptDraft } from "@/features/chat/PromptBox"
import { compareRuns } from "@/features/compare/compare"
import { branchesAtom, searchProjectFilesAtom } from "@/features/git/atoms"
import { BranchPicker } from "@/features/git/BranchPicker"
import { AppHeader } from "@/features/layout/AppHeader"
import { WorkspaceFrame } from "@/features/layout/WorkspaceFrame"
import { AutonomyPicker } from "@/features/policy/AutonomyPicker"
import { openAddRepository } from "@/features/projects/addRepository"
import { projectsAtom } from "@/features/projects/atoms"
import { knownPresetsAtom, presetsAtom } from "@/features/presets/atoms"
import { PresetChip } from "@/features/presets/PresetChip"
import { startingPreset } from "@/features/presets/presets"
import { ProjectSwitcher } from "@/features/projects/ProjectSwitcher"
import { ModelPicker } from "@/features/providers/ModelPicker"
import type { ModelChoice } from "@/features/providers/models"
import { allSessionsAtom, createGroupAtom, createSessionAtom } from "@/features/session/atoms"
import { useConnectionLost } from "@/lib/connectionNotice"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { useProviderStatuses } from "@/features/providers/useProviderModels"
import { useTool } from "@/features/workflow/useWorkflow"
import { HomePulse } from "./HomePulse.tsx"
import { SinceAway } from "./SinceAway.tsx"
import { usePinnedDefaults } from "./pinnedDefaults.ts"
import { type ThreadDefaults, threadDefaults } from "./threadDefaults.ts"
import { appPanel } from "@/features/layout/appPanelState"
import { openSettings } from "@/features/settings/settings"
import { SaveTemplateRow, TemplateModelRow } from "@/features/library/TemplateRows"
import { useWantedModel } from "@/features/library/templates"
import { useTemplateCommands } from "@/features/library/useTemplates"
import { VoiceBars } from "@/features/voice/VoiceBars"
import { VoiceButton } from "@/features/voice/VoiceButton"
import { registerComposer } from "@/features/chat/composerBus"

const MARK_SIZE = 72
const HERO_MARK_SIZE = 120

export function NewChat({
  projectId,
  initialPrompt,
  draftOf,
}: {
  readonly projectId: ProjectId | undefined
  readonly initialPrompt?: string | undefined
  readonly draftOf?: string | undefined
}) {
  const projects = useAtomValue(projectsAtom)
  const [waited] = useState(AsyncResult.isInitial(projects))
  const sessions = useAtomValue(allSessionsAtom)
  const statuses = useProviderStatuses()
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const recent = AsyncResult.isSuccess(sessions) ? sessions.value : []
  const lastProjectId = lastPrompted(recent)
  const { pinned } = usePinnedDefaults()
  const startable = [...list, NO_PROJECT]
  const project =
    startable.find((candidate) => candidate.id === projectId) ??
    startable.find((candidate) => candidate.id === lastProjectId) ??
    list[0]
  const defaults = threadDefaults(
    recent,
    Object.fromEntries(
      PROVIDER_IDS.flatMap((provider) => {
        const status = statuses[provider]
        return AsyncResult.isSuccess(status) ? [[provider, status.value.models]] : []
      }),
    ),
    pinned,
    project,
  )

  const loaded = AsyncResult.isSuccess(projects)
  const projectKey = project?.id
  const terminalOwner = useMemo(
    (): TerminalOwner | undefined =>
      !loaded
        ? undefined
        : projectKey === undefined || isNoProject(projectKey)
          ? { _tag: "Home" }
          : { _tag: "Project", projectId: projectKey },
    [loaded, projectKey],
  )

  return (
    <WorkspaceFrame
      terminals={terminalOwner === undefined ? undefined : { owner: terminalOwner }}
      header={(actions) => <AppHeader actions={actions}>{null}</AppHeader>}
    >
      <ScrollArea
        className="min-h-0 flex-1"
        viewportClassName="[&>div]:flex! [&>div]:min-h-full [&>div]:flex-col"
      >
        {loaded && project === undefined ? (
          <NoProjects />
        ) : (
          <div className="flex shrink-0 grow flex-col items-center px-4">
            <div className="flex max-w-full grow basis-0 flex-col items-center justify-end pt-13">
              <LivingMark
                size={MARK_SIZE}
                working={recent.some((session) => session.status === "running")}
              />
              <h1 className="mt-5 mb-6 flex max-w-full flex-wrap items-center justify-center text-center text-2xl font-semibold tracking-tight">
                What should we work on
                {project === undefined ? "?" : isNoProject(project.id) ? "" : " in"}
                {project !== undefined && (
                  <ProjectSwitcher
                    current={project}
                    iconClassName="size-6"
                    className="ml-1 h-10 max-w-80 rounded-xl text-2xl font-semibold tracking-tight"
                  />
                )}
              </h1>
            </div>
            {AsyncResult.match(projects, {
              onInitial: () => (
                <>
                  <Skeleton className="h-32 w-full max-w-184 rounded-2xl" />
                  <UnderComposer />
                </>
              ),
              onFailure: ({ cause }) => (
                <>
                  <div className="w-full max-w-184">
                    <ErrorNote title="Could not load projects" message={describeCause(cause)} />
                  </div>
                  <UnderComposer />
                </>
              ),
              onSuccess: () =>
                project === undefined ? null : (
                  <div
                    className={cn("contents", waited && "*:animate-in *:duration-150 *:fade-in-0")}
                  >
                    <NewChatForm
                      project={project}
                      defaults={defaults}
                      initialPrompt={initialPrompt}
                      draftOf={draftOf}
                    />
                  </div>
                ),
            })}
          </div>
        )}
      </ScrollArea>
    </WorkspaceFrame>
  )
}

const lastPrompted = (sessions: ReadonlyArray<Session>): ProjectId | undefined =>
  sessions[0]?.projectId

function UnderComposer({
  hint,
  children,
}: {
  readonly hint?: ReactNode
  readonly children?: ReactNode
}) {
  const briefing = useTool("briefing")
  return (
    <div className="flex max-w-full grow basis-0 flex-col items-center pt-3 pb-10">
      {hint}
      <HomePulse />
      {children}
      {briefing && <SinceAway />}
    </div>
  )
}

function NoProjects() {
  return (
    <div className="relative flex min-h-full flex-1 flex-col items-center justify-center gap-6 overflow-hidden px-4 pt-14 pb-48 text-center">
      <LivingMark size={HERO_MARK_SIZE} />
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Start with a repository</h1>
        <p className="max-w-sm text-2sm text-balance text-muted-foreground">
          Add one from this machine and hand your agents their first task.
        </p>
      </div>
      <div className="flex flex-col items-center gap-2">
        <Button size="lg" className="px-4" onClick={openAddRepository}>
          <FolderPlus />
          Add repository
        </Button>
        <Button asChild variant="muted" size="sm">
          <Link to="/" search={{ project: NO_PROJECT_ID }}>
            Start without a project
          </Link>
        </Button>
      </div>
      <DitherHorizon className="h-48" />
    </div>
  )
}

const NO_RUNS: ReadonlyArray<ModelChoice> = []

function NewChatForm({
  project,
  defaults,
  initialPrompt,
  draftOf,
}: {
  readonly project: Project
  readonly defaults: ThreadDefaults
  readonly initialPrompt: string | undefined
  readonly draftOf: string | undefined
}) {
  const create = useAtomSet(createSessionAtom, { mode: "promiseExit" })
  const createGroup = useAtomSet(createGroupAtom, { mode: "promiseExit" })
  const plain = isNoProject(project.id)
  const [chosenExtra, setExtra] = useState<ReadonlyArray<ModelChoice>>([])
  const compares = useTool("arena") && !plain
  const library = useTool("library")
  const about = useWantedModel()
  const dictation = useTool("dictation")
  const extra = compares ? chosenExtra : NO_RUNS
  const navigate = useNavigate()
  const [chosenModel, setModel] = useState<ModelChoice>()
  const [chosenEffort, setEffort] = useState<ReasoningEffort | null>()
  const [chosenAutonomy, setAutonomy] = useState<Autonomy>()
  const [chosenPreset, setPreset] = useState<string | null>()
  const presetList = useAtomValue(presetsAtom)
  const knownPresets = useAtomValue(knownPresetsAtom)
  const presets = AsyncResult.isSuccess(presetList) ? knownPresets : undefined
  const preset = startingPreset(knownPresets, chosenPreset, project)
  const presetId = chosenPreset === undefined ? {} : { presetId: preset?.id ?? null }
  const effort = chosenEffort === undefined ? defaults.effort : chosenEffort
  const [chosenBranch, setChosenBranch] = useState<{ projectId: ProjectId; name: string }>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const searchFiles = useAtomSet(searchProjectFilesAtom, { mode: "promiseExit" })
  const draft = usePromptDraft({
    initialText: initialPrompt ?? "",
    startFrom: draftOf,
    search: (query, recent) => searchFiles({ payload: { projectId: project.id, query, recent } }),
    recentScope: project.id,
    disabled: pending,
    projectId: project.id,
    onTemplate: ({ model: wanted }) => {
      if (wanted !== null && about(wanted).available) setModel(wanted)
    },
    presets,
    onPreset: (picked) => setPreset(picked.id),
    onCommandAction: (action) => {
      if (action.type === "autonomy") setAutonomy(action.autonomy)
      if (action.type === "create-preset") openSettings("presets")
    },
  })
  const { files, insert, voice } = draft
  const { provider, model } = chosenModel ?? defaults
  const onlyAuto = onlyInAuto(provider)
  const autonomy = onlyAuto ? "auto" : (chosenAutonomy ?? defaults.autonomy)
  const lost = useConnectionLost()
  const fileAdd = files.add
  const composerKey = `project-${project.id}`
  useEffect(
    () =>
      registerComposer(composerKey, {
        block: (block, label) => insert({ kind: "block", text: block, label }),
        attach: (added) => void fileAdd(added),
        dropAttachment: files.remove,
      }),
    [composerKey, insert, fileAdd, files.remove],
  )
  useTemplateCommands(draft.templates, draft.applyTemplate)

  const branches = useAtomValue(branchesAtom(project.id))
  const chosen = chosenBranch?.projectId === project.id ? chosenBranch.name : undefined
  const current = AsyncResult.isSuccess(branches)
    ? branches.value.find((branch) => branch.isCurrent && !branch.isRemote)?.name
    : undefined
  const shownBranch = chosen ?? current ?? project.defaultBranch

  const prompt = draft.message
  const blocked = prompt === "" || pending || lost || files.reading

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (blocked || (!voice.active && draft.holdForBlanks())) return
    const said = await draft.heard()
    if (said === "") return
    setPending(true)
    setError(undefined)
    if (extra.length > 0) {
      const group = await createGroup({
        payload: {
          projectId: project.id,
          ...(chosen === undefined ? {} : { baseBranch: chosen }),
          prompt: said,
          ...draft.extras,
          autonomy,
          ...presetId,
          runs: [...compareRuns({ provider, model }, extra, effort)],
        },
        reactivityKeys: [keys.sessions(project.id), keys.git(project.id)],
      })
      setPending(false)
      if (Exit.isFailure(group)) {
        setError(describeCause(group.cause))
        return
      }
      draft.sent()
      setExtra([])
      const [first] = group.value
      if (first !== undefined) {
        void navigate({
          to: "/projects/$projectId/sessions/$sessionId",
          params: { projectId: project.id, sessionId: first.id },
        })
      }
      return
    }
    const exit = await create({
      payload: {
        projectId: project.id,
        ...(chosen === undefined ? {} : { baseBranch: chosen }),
        prompt: said,
        ...draft.extras,
        autonomy,
        ...presetId,
        provider,
        ...(model === null ? {} : { model }),
        ...(effort === null ? {} : { effort }),
      },
      reactivityKeys: [keys.sessions(project.id), keys.git(project.id)],
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    draft.sent()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: project.id, sessionId: exit.value.id },
    })
  }

  return (
    <>
      <form onSubmit={submit} className="w-full max-w-184">
        <PromptBox
          draft={draft}
          disabled={false}
          sending={pending}
          shelf={
            <>
              {extra.length > 0 && !pending && (
                <ShelfRow
                  icon={<Columns3 />}
                  title={`${extra.length + 1} runs to compare,`}
                  detail="each in a worktree of its own."
                />
              )}
              {pending && (
                <ShelfRow
                  icon={<Spinner className="size-3.5" aria-hidden="true" />}
                  title={
                    extra.length > 0
                      ? `Starting ${extra.length + 1} runs…`
                      : chosen === undefined || chosen === current
                        ? "Starting the thread…"
                        : `Switching your checkout to ${chosen}…`
                  }
                  detail={extra.length > 0 ? "Each gets a worktree of its own." : undefined}
                />
              )}
              <TemplateModelRow
                draft={draft}
                current={{ provider, model }}
                onSwitch={(wanted) => setModel(wanted)}
              />
              {library && draft.saving && <SaveTemplateRow draft={draft} projectId={project.id} />}
              <ShelfError
                title="The thread was not started."
                message={error}
                onDismiss={() => setError(undefined)}
              >
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={blocked}
                  onClick={() => void submit()}
                >
                  <RotateCcw />
                  Try again
                </Button>
              </ShelfError>
            </>
          }
          onSubmit={() => void submit()}
          placeholder={
            plain
              ? "Ask anything. / commands, $ skills."
              : "Ask anything. / commands, $ skills, @ files."
          }
          label="First message to the agent"
          autoFocus
          minHeight={80}
          className="max-h-72"
          footer={
            <>
              {voice.active ? (
                <VoiceBars voice={voice} />
              ) : (
                <>
                  <AddMenu
                    projectId={project.id}
                    onFiles={(picked) => void files.add(picked)}
                    onInsert={insert}
                    templates={library ? draft.templates : undefined}
                    onTemplate={draft.applyTemplate}
                    onSaveTemplate={
                      draft.text.trim() === "" ? undefined : () => draft.setSaving(true)
                    }
                    presets={presets}
                    onPreset={(picked) => setPreset(picked.id)}
                    disabled={pending}
                  />
                  {preset !== undefined && (
                    <PresetChip
                      preset={preset}
                      onRemove={() => {
                        setPreset(null)
                        draft.textarea.current?.focus()
                      }}
                      disabled={pending}
                    />
                  )}
                  {!plain && (
                    <BranchPicker
                      project={project}
                      value={shownBranch}
                      onChange={(name) => setChosenBranch({ projectId: project.id, name })}
                      disabled={pending}
                    />
                  )}
                  <AutonomyPicker
                    value={autonomy}
                    projectId={project.id}
                    onChange={setAutonomy}
                    onlyAuto={onlyAuto}
                    disabled={pending}
                  />
                </>
              )}
              <div className="ml-auto flex min-w-0 items-center gap-1">
                {!voice.active && (
                  <ModelPicker
                    provider={provider}
                    value={model}
                    onChange={setModel}
                    effort={effort}
                    onEffortChange={setEffort}
                    disabled={pending}
                    compare={
                      compares
                        ? { others: extra, max: COMPARE_RUNS.max, onOthersChange: setExtra }
                        : undefined
                    }
                  />
                )}
                {dictation && (
                  <VoiceButton
                    voice={voice}
                    onTalk={draft.dictate}
                    onFocusBox={() => draft.textarea.current?.focus()}
                    disabled={pending}
                  />
                )}
                <SendButton
                  ready={!blocked}
                  disabled={blocked}
                  sending={pending}
                  label={
                    pending
                      ? "Creating the thread"
                      : extra.length > 0
                        ? `Start ${extra.length + 1} runs to compare`
                        : "Start the thread"
                  }
                />
              </div>
            </>
          }
        />
      </form>
      <UnderComposer
        hint={!pending && <KeyHint typing={prompt !== ""} className="flex justify-center" />}
      >
        {!pending && (
          <div className="flex flex-wrap justify-center gap-1 pt-1">
            {!plain && (
              <Button
                type="button"
                variant="muted"
                size="sm"
                onClick={() => appPanel.show({ kind: "import", projectId: project.id })}
              >
                <History />
                Continue from the terminal
              </Button>
            )}
          </div>
        )}
      </UnderComposer>
    </>
  )
}
