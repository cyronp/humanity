import {
  FORGE_ASKS,
  forgeCall,
  isTerminalCommandTool,
  type PendingConfirmation,
  parseMcpToolName,
  type ProjectId,
  PREVIEW_ACT_TOOL,
  PREVIEW_EVALUATE_TOOL,
  PREVIEW_NAVIGATE_TOOL,
  RUN_CHECKS_TOOL,
  type SecretFinding,
  type GitVerb,
  gitVerbsIn,
  SHELL_TOOL,
  setupCall,
  suggestedRule,
  TERMINAL_CLOSE_TOOL,
  TERMINAL_OPEN_TOOL,
  TERMINAL_RESTART_TOOL,
  isNoProject,
  outsidePathOf,
} from "@humanity/contracts"
import { Exit } from "effect"
import { ShieldAlert } from "lucide-react"
import { memo, type ReactNode } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@/components/ui/code-block"
import { decideConfirmationAtom } from "@/features/session/atoms"
import { addPermissionRuleAtom } from "@/features/projects/atoms"
import { keys } from "@/lib/rpc"
import { JsonBlock } from "@/features/tools/renderers/common"
import { DecisionActions, type Guard, type Verdict } from "./DecisionActions.tsx"
import { DecisionCard } from "./DecisionCard.tsx"
import { ForgeRequest, forgeBranches } from "./ForgeRequest.tsx"
import { SetupRequest } from "./SetupRequest.tsx"
import { AsksAlwaysFlag, SecretsFlag } from "./RequestFlag.tsx"
import { useDecisionShortcuts } from "./decisionShortcuts.ts"
import { useAction } from "@/lib/useAction"

const asRecord = (input: unknown): Record<string, unknown> =>
  input !== null && typeof input === "object" ? (input as Record<string, unknown>) : {}

const BARE =
  "rounded-none border-0 bg-transparent text-foreground **:data-[slot=code-block-content]:px-4.5! **:data-[slot=code-block-content]:py-3! dark:bg-transparent"

function CallPreview({ confirmation }: { readonly confirmation: PendingConfirmation }) {
  const input = asRecord(confirmation.input)
  const forge = forgeCall(confirmation.toolName, confirmation.input)
  if (forge !== undefined) return <ForgeRequest call={forge} input={input} />
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup !== undefined) return <SetupRequest call={setup} />
  const command = input["command"]
  const url = confirmation.toolName === PREVIEW_NAVIGATE_TOOL ? input["url"] : undefined
  const script = confirmation.toolName === PREVIEW_EVALUATE_TOOL ? input["script"] : undefined
  const text = [url, script, command].find((each) => typeof each === "string")
  if (confirmation.toolName === PREVIEW_ACT_TOOL && typeof input["description"] === "string") {
    return <p className="px-4.5 py-3 font-mono text-xs break-words">{input["description"]}</p>
  }
  if (text === undefined) return <JsonBlock value={confirmation.input} className={BARE} />
  return (
    <CodeBlock size="sm" className={BARE}>
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent wrap className="break-all">
        <span>
          {text === command && <span className="text-muted-foreground select-none">$ </span>}
          {text}
        </span>
      </CodeBlockContent>
    </CodeBlock>
  )
}

const terminalAction = (name: string) =>
  name === TERMINAL_OPEN_TOOL
    ? "open"
    : name === TERMINAL_CLOSE_TOOL
      ? "close"
      : name === TERMINAL_RESTART_TOOL
        ? "restart"
        : "send"

const toolLabel = (name: string, input: unknown): string | undefined => {
  if (forgeCall(name, input) !== undefined) return forgeBranches(asRecord(input))
  if (setupCall(name, input) !== undefined) return undefined
  if (
    name === SHELL_TOOL ||
    name === RUN_CHECKS_TOOL ||
    name === PREVIEW_NAVIGATE_TOOL ||
    name === PREVIEW_ACT_TOOL ||
    name === PREVIEW_EVALUATE_TOOL
  )
    return undefined
  if (isTerminalCommandTool(name)) {
    const terminal = asRecord(input)["terminal"]
    return `terminal ${terminalAction(name)}${typeof terminal === "string" ? ` ${terminal}` : ""}`
  }
  const mcp = parseMcpToolName(name)
  return mcp === undefined ? name : `${mcp.server} / ${mcp.tool}`
}

function SecretFindings({ findings }: { readonly findings: ReadonlyArray<SecretFinding> }) {
  return (
    <ul aria-label="Possible secrets" className="flex flex-col px-4.5 pb-3 text-xs">
      {findings.map((finding, index) => (
        <li
          key={`${finding.file}:${finding.line ?? ""}:${index}`}
          className="flex items-center gap-3 py-0.5"
        >
          <span className="truncate font-mono text-destructive">
            {finding.file}
            {finding.line === null ? "" : `:${finding.line}`}
          </span>
          <span className="shrink-0 text-muted-foreground">{finding.kind}</span>
          {finding.excerpt !== "" && (
            <span className="ml-auto shrink-0 font-mono text-muted-foreground">
              {finding.excerpt}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

const commandOf = (input: unknown): string | undefined => {
  const command = asRecord(input)["command"]
  return typeof command === "string" ? command : undefined
}

const gitVerb = (command: string | undefined): GitVerb | undefined => {
  const verbs = command === undefined ? [] : gitVerbsIn(command)
  return verbs.includes("push") ? "push" : verbs[0]
}

const promptFor = (confirmation: PendingConfirmation, secrets: boolean): string => {
  const command = commandOf(confirmation.input)
  const verb = secrets ? gitVerb(command) : undefined
  if (verb !== undefined) return `Allow this ${verb}?`
  const forge = forgeCall(confirmation.toolName, confirmation.input)
  if (forge !== undefined) return `${forge.asks}?`
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup !== undefined) return `${setup.asks}?`
  if (confirmation.toolName === PREVIEW_NAVIGATE_TOOL) return "Allow opening this page?"
  if (confirmation.toolName === PREVIEW_ACT_TOOL) return "Allow this on the page?"
  if (confirmation.toolName === PREVIEW_EVALUATE_TOOL) return "Allow this JavaScript in the page?"
  if (confirmation.toolName === RUN_CHECKS_TOOL) return "Allow running the checks?"
  return command === undefined ? "Allow this call?" : "Allow this command?"
}

const anywayLabel = (confirmation: PendingConfirmation): string => {
  if (confirmation.toolName === FORGE_ASKS.pr_create) return "Push anyway"
  const verb = gitVerb(commandOf(confirmation.input))
  return verb === "push" ? "Push anyway" : verb === "commit" ? "Commit anyway" : "Allow anyway"
}

export const ConfirmationCard = memo(function ConfirmationCard({
  confirmation,
  sensitivePath,
  shortcuts = false,
  projectId,
  pager,
  shelf,
}: {
  readonly confirmation: PendingConfirmation
  readonly sensitivePath?: string | undefined
  readonly shortcuts?: boolean
  readonly projectId?: ProjectId | undefined
  readonly pager?: ReactNode
  readonly shelf?: ReactNode
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const addRule = useAction(addPermissionRuleAtom)
  const outsidePath = outsidePathOf(confirmation.toolName, confirmation.input)
  const rule =
    projectId === undefined ||
    outsidePath !== undefined ||
    isNoProject(projectId) ||
    sensitivePath !== undefined ||
    (confirmation.secrets?.length ?? 0) > 0
      ? undefined
      : suggestedRule(confirmation.toolName, confirmation.input)
  const allowMatching = async () => {
    if (projectId === undefined || rule === undefined || pending || addRule.pending) return
    const added = await addRule.run({
      payload: { projectId, rule },
      reactivityKeys: [keys.projects],
    })
    if (Exit.isSuccess(added)) await submit({ decision: "allow" })
  }
  useDecisionShortcuts(shortcuts ? `[data-confirmation-id="${confirmation.id}"]` : undefined)

  const submit = async (verdict: Verdict) => {
    if (pending) return
    await decide({ payload: { confirmationId: confirmation.id, ...verdict } })
  }

  const input = asRecord(confirmation.input)
  const description =
    typeof input["description"] === "string" && confirmation.toolName !== PREVIEW_ACT_TOOL
      ? input["description"].trim()
      : ""
  const named = isTerminalCommandTool(confirmation.toolName) && description !== ""
  const tool = named ? undefined : toolLabel(confirmation.toolName, confirmation.input)
  const secrets = confirmation.secrets ?? []
  const carriesSecrets = secrets.length > 0
  const setup = setupCall(confirmation.toolName, confirmation.input)
  const asksAnyway = setup?.guard !== undefined || setup?.onlyHuman === true
  const guard: Guard | undefined = carriesSecrets
    ? "secret"
    : sensitivePath !== undefined || outsidePath !== undefined || asksAnyway
      ? "always-asks"
      : undefined

  return (
    <DecisionCard
      label={`The agent wants to run ${confirmation.toolName}`}
      data-confirmation-id={confirmation.id}
      prompt={promptFor(confirmation, carriesSecrets)}
      detail={
        <>
          {tool !== undefined && (
            <span className="font-mono text-xs" title={confirmation.toolName}>
              {tool}
            </span>
          )}
          {tool !== undefined && description !== "" && " · "}
          {description}
        </>
      }
      flag={
        carriesSecrets ? (
          <SecretsFlag count={secrets.length} />
        ) : outsidePath !== undefined ? (
          <AsksAlwaysFlag icon={ShieldAlert} why="Files outside the folder always ask.">
            Outside this thread's folder: <span className="font-mono">{outsidePath}</span>
          </AsksAlwaysFlag>
        ) : sensitivePath !== undefined ? (
          <AsksAlwaysFlag icon={ShieldAlert} why="This path always asks.">
            Names <span className="font-mono">{sensitivePath}</span>
          </AsksAlwaysFlag>
        ) : setup?.guard === "later" ? (
          <AsksAlwaysFlag icon={ShieldAlert} why={setup.why ?? "It runs later without asking you."}>
            Runs later
          </AsksAlwaysFlag>
        ) : asksAnyway ? (
          <AsksAlwaysFlag icon={ShieldAlert} why={setup?.why ?? "Only you can answer it."} />
        ) : undefined
      }
      pager={pager}
      shelf={shelf}
      footer={
        <>
          <DecisionActions
            toolName={confirmation.toolName}
            pending={pending}
            onDecide={(verdict) => void submit(verdict)}
            shortcuts={shortcuts}
            rulePattern={rule?.pattern}
            onAllowMatching={rule === undefined ? undefined : () => void allowMatching()}
            guard={guard}
            allowLabel={carriesSecrets ? anywayLabel(confirmation) : undefined}
          />
          {error !== undefined && <ErrorNote title="The decision was not sent" message={error} />}
          {addRule.error !== undefined && (
            <ErrorNote title="The rule was not added" message={addRule.error} />
          )}
        </>
      }
    >
      <CallPreview confirmation={confirmation} />
      {carriesSecrets && <SecretFindings findings={secrets} />}
    </DecisionCard>
  )
})
