import {
  isTerminalCommandTool,
  type PendingConfirmation,
  parseMcpToolName,
  type ProjectId,
  PREVIEW_NAVIGATE_TOOL,
  RUN_CHECKS_TOOL,
  type SecretFinding,
  suggestedRule,
  TERMINAL_CLOSE_TOOL,
  TERMINAL_OPEN_TOOL,
  TERMINAL_RESTART_TOOL,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Globe, KeyRound, ListChecks, ShieldAlert, SquareTerminal } from "lucide-react"
import { memo } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Badge } from "@/components/ui/badge"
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
import { DecisionActions, type Verdict } from "./DecisionActions.tsx"
import { DecisionCard } from "./DecisionCard.tsx"
import { useDecisionShortcuts } from "./decisionShortcuts.ts"
import { useAction } from "@/lib/useAction"

const asRecord = (input: unknown): Record<string, unknown> =>
  input !== null && typeof input === "object" ? (input as Record<string, unknown>) : {}

function CallPreview({ confirmation }: { readonly confirmation: PendingConfirmation }) {
  const input = asRecord(confirmation.input)
  const command = input["command"]
  const url = input["url"]
  if (confirmation.toolName === PREVIEW_NAVIGATE_TOOL && typeof url === "string") {
    return (
      <CodeBlock size="sm" className="bg-muted">
        <CodeBlockActions>
          <CodeBlockCopyButton value={url} />
        </CodeBlockActions>
        <CodeBlockContent wrap className="break-all">
          {url}
        </CodeBlockContent>
      </CodeBlock>
    )
  }
  if (typeof command === "string") {
    return (
      <div className="flex flex-col gap-1">
        <CodeBlock size="sm" className="bg-muted">
          <CodeBlockActions>
            <CodeBlockCopyButton value={command} />
          </CodeBlockActions>
          <CodeBlockContent wrap className="break-all">
            <span>
              <span className="text-muted-foreground select-none">$ </span>
              {command}
            </span>
          </CodeBlockContent>
        </CodeBlock>
      </div>
    )
  }
  return <JsonBlock value={confirmation.input} className="max-h-48" />
}

const terminalAction = (name: string) =>
  name === TERMINAL_OPEN_TOOL
    ? "open"
    : name === TERMINAL_CLOSE_TOOL
      ? "close"
      : name === TERMINAL_RESTART_TOOL
        ? "restart"
        : "send"

function ToolName({ name, input }: { readonly name: string; readonly input: unknown }) {
  if (isTerminalCommandTool(name)) {
    const terminal = asRecord(input)["terminal"]
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-[10px]">
          <SquareTerminal className="size-2.5" />
          Terminal
        </Badge>
        <span className="truncate font-mono">
          {terminalAction(name)}
          {typeof terminal === "string" && (
            <span className="text-muted-foreground"> {terminal}</span>
          )}
        </span>
      </span>
    )
  }
  if (name === RUN_CHECKS_TOOL) {
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-[10px]">
          <ListChecks className="size-2.5" />
          Checks
        </Badge>
        <span className="truncate font-mono">run</span>
      </span>
    )
  }
  if (name === PREVIEW_NAVIGATE_TOOL) {
    return (
      <span className="flex min-w-0 items-center gap-1" title={name}>
        <Badge variant="outline" className="h-4 gap-0.5 px-1 text-[10px]">
          <Globe className="size-2.5" />
          Browser
        </Badge>
        <span className="truncate font-mono">open</span>
      </span>
    )
  }
  const mcp = parseMcpToolName(name)
  if (mcp === undefined) return <span className="font-mono">{name}</span>
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Badge variant="outline" className="h-4 px-1 text-[10px]">
        MCP
      </Badge>
      <span className="truncate font-mono">
        {mcp.server}
        <span className="text-muted-foreground/60"> / </span>
        {mcp.tool}
      </span>
    </span>
  )
}

function SecretFindings({ findings }: { readonly findings: ReadonlyArray<SecretFinding> }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
      <p className="flex items-center gap-1.5 font-medium text-destructive">
        <KeyRound className="size-3.5 shrink-0" />
        {findings.length === 1
          ? "This would carry a possible secret"
          : `This would carry ${findings.length} possible secrets`}
        , so it asks in every mode.
      </p>
      <ul className="flex flex-col gap-0.5 font-mono">
        {findings.map((finding, index) => (
          <li key={`${finding.file}:${finding.line ?? ""}:${index}`} className="flex gap-2">
            <span className="truncate">
              {finding.file}
              {finding.line === null ? "" : `:${finding.line}`}
            </span>
            <span className="shrink-0 font-sans text-muted-foreground">{finding.kind}</span>
            {finding.excerpt !== "" && (
              <span className="ml-auto shrink-0 text-muted-foreground">{finding.excerpt}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export const ConfirmationCard = memo(function ConfirmationCard({
  confirmation,
  sensitivePath,
  shortcuts = false,
  projectId,
}: {
  readonly confirmation: PendingConfirmation
  readonly sensitivePath?: string | undefined
  readonly shortcuts?: boolean
  readonly projectId?: ProjectId | undefined
}) {
  const { run: decide, error, pending } = useAction(decideConfirmationAtom)
  const addRule = useAction(addPermissionRuleAtom)
  const rule =
    projectId === undefined ||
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
  const description = typeof input["description"] === "string" ? input["description"].trim() : ""

  return (
    <DecisionCard
      label={`The agent wants to run ${confirmation.toolName}`}
      data-confirmation-id={confirmation.id}
      kind={<ToolName name={confirmation.toolName} input={confirmation.input} />}
      title={
        <p className="text-sm font-medium">
          {description !== "" ? description : `Run ${confirmation.toolName}`}
        </p>
      }
      footer={
        <>
          <DecisionActions
            toolName={confirmation.toolName}
            pending={pending}
            onDecide={(verdict) => void submit(verdict)}
            shortcuts={shortcuts}
            rulePattern={rule?.pattern}
            onAllowMatching={rule === undefined ? undefined : () => void allowMatching()}
          />
          {error !== undefined && <ErrorNote title="The decision was not sent" message={error} />}
          {addRule.error !== undefined && (
            <ErrorNote title="The rule was not added" message={addRule.error} />
          )}
        </>
      }
    >
      <div className="flex flex-col gap-2 px-4 pb-3">
        {sensitivePath !== undefined && (
          <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
            <ShieldAlert className="size-3.5 shrink-0" />
            <span>
              It names <span className="font-mono">{sensitivePath}</span>, which this project marks
              as sensitive, so it asks in every mode.
            </span>
          </p>
        )}
        {confirmation.secrets !== undefined && confirmation.secrets.length > 0 && (
          <SecretFindings findings={confirmation.secrets} />
        )}
        <CallPreview confirmation={confirmation} />
      </div>
    </DecisionCard>
  )
})
