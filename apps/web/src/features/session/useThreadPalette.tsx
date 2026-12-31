import { useAtomSet } from "@effect/atom-react"
import {
  acceptsMessages,
  DEFAULT_ACCOUNT,
  isNoProject,
  MANUAL_SOURCE,
  PROVIDER_NAMES,
  type Session,
} from "@humanity/contracts"
import { Exit } from "effect"
import { type RefObject, useEffect, useMemo } from "react"
import type { ComposerHandle } from "@/features/chat/Composer"
import { FileResults } from "@/features/files/FileResults"
import {
  type PaletteCommand,
  type PaletteOutcome,
  type PaletteResultsProps,
  type PaletteSource,
  recordThreadVisit,
  usePaletteCommands,
  usePaletteSource,
} from "@/features/palette/registry"
import { SkillResults } from "@/features/palette/SkillResults"
import { AUTONOMY_OPTIONS } from "@/features/policy/AutonomyPicker"
import {
  DEFAULT_MODEL,
  offeredProviders,
  type PickerModel,
  shortModelName,
} from "@/features/providers/models"
import { PROVIDERS, type ProviderId, ProviderIcon } from "@/features/providers/ProviderIcon"
import { EFFORT_OPTIONS } from "@/features/providers/effort"
import { useProviderAccounts, useProviderModels } from "@/features/providers/useProviderModels"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { copyToClipboard } from "@/lib/clipboard"
import { shortcutLabel } from "@/lib/shortcuts"
import { openWorkFolderAtom } from "@/features/system/atoms"
import { useTool } from "@/features/workflow/useWorkflow"
import { pushAtom, syncAtom } from "./atoms.ts"
import { bugReportPanel } from "@/features/bug-report/request"
import { openKeep, threadPlace } from "@/features/keep/atoms"
import { openReplay } from "@/features/replay/atoms"
import { visualPanel } from "@/features/visual/atoms"
import { contextInspector } from "./contextParts.ts"
import { useCheckSuites, useRunChecks } from "./ChecksButton.tsx"
import { withSecretsCheck } from "@/features/secrets/secretsPrompt"
import { chooseScope } from "./panel/diffScope.ts"
import { guestPanel } from "./panel/guests.ts"
import { requestGitView } from "./panel/gitViewRequest.ts"
import { REVIEW_CHANGES } from "./panel/reviewRequest.ts"

const notesPanel = guestPanel<{ readonly sessionId: string }>("notes")

const outcomeOf = (exit: Exit.Exit<unknown, unknown>): PaletteOutcome =>
  Exit.isSuccess(exit) ? undefined : { error: describeCause(exit.cause) }

const copy = (text: string) => void copyToClipboard(text)

const SCOPE_COMMANDS = [
  { choice: "uncommitted", title: "Show the uncommitted changes", keywords: ["working tree"] },
  { choice: "branch", title: "Show the branch's changes", keywords: ["commits", "main", "base"] },
  { choice: "last-turn", title: "Show the last turn's changes", keywords: ["agent", "edited"] },
] as const

export function useThreadPalette(
  session: Session,
  composer: RefObject<ComposerHandle | null>,
): void {
  useEffect(() => recordThreadVisit(session.id), [session.id])

  const busy = session.status === "running" || session.status === "waiting_for_human"
  const writable = acceptsMessages(session) && session.status !== "ended"
  const modelItems = useModelItems(session, busy, composer)
  const push = useAtomSet(pushAtom, { mode: "promiseExit" })
  const sync = useAtomSet(syncAtom, { mode: "promiseExit" })
  const suites = useCheckSuites(session)
  const runChecks = useRunChecks(session)
  const openWorkFolder = useAtomSet(openWorkFolderAtom, { mode: "promiseExit" })
  const replays = useTool("replay")
  const visualChecks = useTool("visualChecks")
  const remembers = useTool("memory")

  const commands = useMemo((): ReadonlyArray<PaletteCommand> => {
    const plain = isNoProject(session.projectId)
    const openFolder: PaletteCommand = {
      id: "thread.open-folder",
      title: "Open the thread's folder in the file manager",
      group: plain ? "This thread" : "Source control",
      detail: session.worktreePath,
      keywords: ["explorer", "finder", "reveal", "worktree", "folder"],
      run: async () =>
        outcomeOf(await openWorkFolder({ payload: { sessionId: session.id, projectId: null } })),
    }
    const off = new Set([
      ...(replays ? [] : ["thread.replay"]),
      ...(visualChecks ? [] : ["thread.visual"]),
      ...(remembers ? [] : ["thread.remember"]),
    ])
    const tools: ReadonlyArray<PaletteCommand> = [
      {
        id: "thread.replay",
        title: "Replay this thread",
        group: "This thread",
        keywords: ["timeline", "history", "checkpoint", "bisect", "what broke"],
        run: () => openReplay({ sessionId: session.id }),
      },
      {
        id: "thread.visual",
        title: "Open the visual checks",
        group: "This thread",
        keywords: ["screenshot", "before", "after", "responsive", "viewport"],
        run: () => visualPanel.show({ sessionId: session.id }),
      },
      {
        id: "thread.notes",
        title: "Open thread notes",
        group: "This thread",
        keywords: ["notes", "scratchpad", "memo"],
        run: () => notesPanel.show({ sessionId: session.id }),
      },
      {
        id: "thread.context",
        title: "See what the agent reads",
        group: "This thread",
        keywords: ["context", "tokens", "inspector", "memory"],
        run: () => contextInspector.show({ sessionId: session.id }),
      },
      {
        id: "thread.bug",
        title: "Report a bug",
        group: "This thread",
        keywords: ["issue", "markdown", "steps", "reproduce"],
        run: () => bugReportPanel.show({ sessionId: session.id, from: { title: "" } }),
      },
      {
        id: "thread.remember",
        title: "Keep a rule or a decision",
        group: "This thread",
        keywords: ["memory", "remember", "save", "preference"],
        run: () =>
          openKeep(threadPlace(session.id), {
            projectId: session.projectId,
            text: "",
            source: MANUAL_SOURCE,
          }),
      },
    ]
    const evidence = tools.filter(({ id }) => !off.has(id))
    const repository = (): ReadonlyArray<PaletteCommand> => [
      openFolder,
      ...SCOPE_COMMANDS.map(({ choice, title, keywords }): PaletteCommand => ({
        id: `git.changes.${choice}`,
        title,
        group: "Source control",
        keywords: ["diff", "changes", "review", ...keywords],
        run: () => {
          requestGitView(session.id, "changes")
          chooseScope(session.id, choice)
        },
      })),
      ...(writable
        ? [
            {
              id: "git.review",
              title: "Ask for a review of the changes",
              group: "Source control",
              keywords: ["code review", "comments", "diff", "agent"],
              run: () => composer.current?.insert({ kind: "block", text: REVIEW_CHANGES }),
            } satisfies PaletteCommand,
          ]
        : []),
      {
        id: "git.copy-branch",
        title: "Copy the branch name",
        group: "Source control",
        detail: session.branch,
        keywords: ["git", "clipboard"],
        run: () => copy(session.branch),
      },
      ...(session.status === "ended"
        ? []
        : [
            {
              id: "git.sync",
              title: "Sync with origin",
              group: "Source control",
              keywords: ["git", "pull", "fetch", "rebase", "update"],
              run: async () =>
                outcomeOf(
                  await withSecretsCheck((allowSecrets) =>
                    sync({
                      payload: { sessionId: session.id, ...(allowSecrets ? { allowSecrets } : {}) },
                      reactivityKeys: [
                        keys.sync(session.id),
                        keys.publication(session.id),
                        keys.sessionDiff(session.id),
                        keys.sessionCommits(session.id),
                        keys.git(session.projectId),
                      ],
                    }),
                  ),
                ),
            } satisfies PaletteCommand,
            ...(suites.length === 0
              ? []
              : suites.length === 1
                ? [
                    {
                      id: "git.checks",
                      title: "Run checks",
                      group: "Source control",
                      detail: suites[0]?.command,
                      keywords: ["lint", "typecheck", "test", "ci", "verify"],
                      run: () => void runChecks(),
                    } satisfies PaletteCommand,
                  ]
                : [
                    {
                      id: "git.checks",
                      title: "Run checks",
                      group: "Source control",
                      detail: suites.map((suite) => suite.name).join(", "),
                      keywords: ["lint", "typecheck", "test", "ci", "verify"],
                      page: {
                        title: "Run checks",
                        items: [
                          {
                            id: "git.checks.all",
                            title: "All checks",
                            group: "Run checks",
                            run: () => void runChecks(),
                          },
                          ...suites.map((suite): PaletteCommand => ({
                            id: `git.checks.${suite.name}`,
                            title: suite.name,
                            group: "Run checks",
                            detail: suite.command,
                            run: () => void runChecks(suite.name),
                          })),
                        ],
                      },
                    } satisfies PaletteCommand,
                  ]),
            {
              id: "git.push",
              title: "Push",
              group: "Source control",
              keywords: ["git", "upload", "publish", "origin"],
              run: async () =>
                outcomeOf(
                  await withSecretsCheck((allowSecrets) =>
                    push({
                      payload: { sessionId: session.id, ...(allowSecrets ? { allowSecrets } : {}) },
                      reactivityKeys: [
                        keys.publication(session.id),
                        keys.sessionCommits(session.id),
                        keys.git(session.projectId),
                        keys.sync(session.id),
                      ],
                    }),
                  ),
                ),
            } satisfies PaletteCommand,
          ]),
    ]
    const sourceControl = plain ? [openFolder] : repository()
    if (!writable) return [...evidence, ...sourceControl]
    const mode = AUTONOMY_OPTIONS.find((option) => option.value === session.autonomy)
    return [
      ...evidence,
      {
        id: "thread.mode",
        title: "Permissions",
        group: "This thread",
        detail: mode?.label,
        shortcut: shortcutLabel("composer.permissions"),
        keywords: ["mode", "autonomy", "plan first", "ask me", "accept edits", "auto mode"],
        page: {
          title: "Permissions",
          items: AUTONOMY_OPTIONS.map((option): PaletteCommand => ({
            id: `thread.mode.${option.value}`,
            title: option.label,
            group: "Permissions",
            checked: option.value === session.autonomy,
            run: () => composer.current?.changeAutonomy(option.value),
          })),
        },
      },
      {
        id: "thread.model",
        title: "Change the model",
        group: "This thread",
        shortcut: shortcutLabel("composer.model"),
        keywords: ["provider", "switch", "agent", "account"],
        page: { title: "Change the model", placeholder: "Search models…", items: modelItems },
      },
      {
        id: "thread.effort",
        title: "Reasoning effort",
        group: "This thread",
        detail: EFFORT_OPTIONS.find((option) => option.value === (session.effort ?? "default"))
          ?.label,
        keywords: ["thinking", "effort"],
        page: {
          title: "Reasoning effort",
          items: EFFORT_OPTIONS.map((option): PaletteCommand => ({
            id: `thread.effort.${option.value}`,
            title: option.label,
            group: "Reasoning effort",
            detail: option.description,
            checked: option.value === (session.effort ?? "default"),
            run: () =>
              composer.current?.changeEffort(option.value === "default" ? null : option.value),
          })),
        },
      },
      ...sourceControl,
    ]
  }, [
    suites,
    composer,
    modelItems,
    openWorkFolder,
    push,
    remembers,
    replays,
    runChecks,
    session,
    sync,
    visualChecks,
    writable,
  ])
  usePaletteCommands("thread-extras", commands)

  const files = useMemo(
    (): PaletteSource => ({
      Results: (props: PaletteResultsProps) => <FileResults sessionId={session.id} {...props} />,
    }),
    [session.id],
  )
  usePaletteSource("files", files)

  const skills = useMemo(
    (): PaletteSource | undefined =>
      writable
        ? {
            Results: (props: PaletteResultsProps) => (
              <SkillResults
                projectId={session.projectId}
                onPick={(skill) =>
                  composer.current?.insert({ kind: "skill", invocation: skill.invocation })
                }
                {...props}
              />
            ),
          }
        : undefined,
    [composer, session.projectId, writable],
  )
  usePaletteSource("skills", skills)
}

function useModelItems(
  session: Session,
  locked: boolean,
  composer: RefObject<ComposerHandle | null>,
): ReadonlyArray<PaletteCommand> {
  const { models: reported, connected } = useProviderModels()
  const accounts = useProviderAccounts()
  return useMemo(() => {
    const currentAccount = session.accountId ?? DEFAULT_ACCOUNT
    const providers = offeredProviders(
      Object.keys(PROVIDERS) as Array<ProviderId>,
      session.provider,
      connected,
      locked,
    )
    const selected = session.model ?? DEFAULT_MODEL
    return providers.flatMap((provider) => {
      const signedIn = accounts[provider].filter((account) => account.connected)
      const choices: ReadonlyArray<{
        readonly accountId: string
        readonly accountName: string | undefined
        readonly models: ReadonlyArray<PickerModel>
      }> =
        signedIn.length === 0
          ? [{ accountId: currentAccount, accountName: undefined, models: reported[provider] }]
          : signedIn
              .filter(
                (account) =>
                  !locked || provider !== session.provider || account.id === currentAccount,
              )
              .map((account) => ({
                accountId: account.id,
                accountName: signedIn.length > 1 ? account.name : undefined,
                models: account.models,
              }))
      return choices.flatMap(({ accountId, accountName, models }) =>
        models
          .filter((model) => !model.legacy || model.value === selected)
          .map((model): PaletteCommand => {
            const current =
              provider === session.provider &&
              model.value === selected &&
              accountId === currentAccount
            return {
              id: `thread.model.${provider}.${accountId}.${model.value}`,
              title: shortModelName(model),
              group:
                accountName === undefined
                  ? PROVIDER_NAMES[provider]
                  : `${PROVIDER_NAMES[provider]} · ${accountName}`,
              detail:
                accountName === undefined
                  ? PROVIDER_NAMES[provider]
                  : `${PROVIDER_NAMES[provider]} · ${accountName}`,
              keywords: [model.value, PROVIDER_NAMES[provider], accountName ?? ""],
              icon: <ProviderIcon provider={provider} className="size-4" />,
              checked: current,
              run: () =>
                composer.current?.changeModel({
                  provider,
                  model: model.value === DEFAULT_MODEL ? null : model.value,
                  accountId,
                }),
            }
          }),
      )
    })
  }, [accounts, composer, connected, locked, reported, session])
}
