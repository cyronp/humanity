import { useAtomValue } from "@effect/atom-react"
import {
  BuiltInProvider,
  DEFAULT_TERMINAL_PREFERENCES,
  type ProviderAccount,
  type TerminalInfo,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Check } from "lucide-react"
import { type ReactNode, useCallback, useId, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { accountLine } from "@/features/providers/accounts/summary"
import { useAccounts } from "@/features/providers/accounts/useAccounts"
import { useSignIn } from "@/features/providers/accounts/useSignIn"
import { PROVIDERS } from "@/features/providers/ProviderIcon"
import { openSettings } from "@/features/settings/settings"
import { terminalPreferencesAtom } from "@/features/terminal/atoms"
import { TerminalView } from "@/features/terminal/TerminalView"
import { usePollWhile } from "@/lib/usePollWhile"
import { useHistoryImport } from "./historyImport.ts"
import { Expand } from "@/components/motion/Expand"

export function AgentsStep({ claudeReady }: { readonly claudeReady: boolean }) {
  return (
    <div className="well overflow-hidden smooth-16">
      <ScrollArea viewportClassName="max-h-[min(24rem,50svh)]">
        <ul aria-label="Agents" className="flex flex-col p-1">
          {BuiltInProvider.literals.map((provider) => (
            <ProviderRows key={provider} provider={provider} />
          ))}
        </ul>
      </ScrollArea>
      {claudeReady && <HistorySwitch />}
    </div>
  )
}

function ProviderRows({ provider }: { readonly provider: BuiltInProvider }) {
  const { result, refresh, refreshing } = useAccounts(provider)
  const accounts = AsyncResult.isSuccess(result) ? result.value : undefined
  const waiting = accounts?.some(({ status }) => status.connection._tag !== "Connected") === true
  const poll = useCallback(() => void refresh(false), [refresh])
  usePollWhile(waiting, poll, refreshing)

  const { name } = PROVIDERS[provider]
  if (accounts === undefined) {
    return (
      <AgentRow
        provider={provider}
        name={name}
        note={AsyncResult.isFailure(result) ? "Could not be checked" : "Checking…"}
      >
        {AsyncResult.isFailure(result) ? (
          <SetUpButton provider={provider} />
        ) : (
          <Spinner className="mr-2 size-4 text-muted-foreground" />
        )}
      </AgentRow>
    )
  }
  return accounts.map((account) => (
    <AccountRow
      key={account.id}
      provider={provider}
      account={account}
      name={accounts.length > 1 ? `${name} · ${account.name}` : name}
    />
  ))
}

function AccountRow({
  provider,
  account,
  name,
}: {
  readonly provider: BuiltInProvider
  readonly account: ProviderAccount
  readonly name: string
}) {
  const signIn = useSignIn(provider, account)
  const [showing, setShowing] = useState(false)
  const { status } = account
  const state = status.connection._tag
  const open = signIn.terminal !== undefined && (showing || signIn.stopped)

  const note =
    state !== "SignedOut"
      ? accountLine(provider, status)
      : signIn.stopped
        ? "The sign-in stopped before it finished"
        : signIn.waiting
          ? "Waiting for you to sign in, in your browser"
          : "Not signed in"

  return (
    <AgentRow
      provider={provider}
      name={name}
      note={note}
      below={
        <>
          {signIn.error !== undefined && (
            <InlineError className="px-2.5 pb-2">{signIn.error}</InlineError>
          )}
          <Expand open={open}>
            {signIn.terminal !== undefined && <SignInTerminal info={signIn.terminal} />}
          </Expand>
        </>
      }
    >
      {state === "Connected" ? (
        <Check className="mr-2 size-4 text-success" role="img" aria-label="Ready" />
      ) : state === "Unavailable" ? (
        <SetUpButton provider={provider} />
      ) : signIn.stopped ? (
        <Button
          variant="secondary"
          className="rounded-xl px-3 text-2sm"
          onClick={() => void signIn.start()}
        >
          Try again
        </Button>
      ) : signIn.waiting ? (
        <>
          {signIn.terminal !== undefined && (
            <Button
              variant="muted"
              className="rounded-xl px-2 text-2sm"
              aria-expanded={showing}
              onClick={() => setShowing(!showing)}
            >
              {showing ? "Hide" : "Details"}
            </Button>
          )}
          <Button variant="muted" className="rounded-xl px-2 text-2sm" onClick={signIn.cancel}>
            Cancel
          </Button>
          <Spinner className="mr-2 size-4 text-muted-foreground" />
        </>
      ) : (
        <Button
          variant="secondary"
          className="rounded-xl px-3 text-2sm"
          aria-label={`Sign in to ${name}`}
          onClick={() => void signIn.start()}
        >
          Sign in
        </Button>
      )}
    </AgentRow>
  )
}

function SetUpButton({ provider }: { readonly provider: BuiltInProvider }) {
  return (
    <Button
      variant="muted"
      className="rounded-xl px-3 text-2sm"
      aria-label={`Set up ${PROVIDERS[provider].name}`}
      onClick={() => openSettings("providers", provider)}
    >
      Set up
    </Button>
  )
}

function AgentRow({
  provider,
  name,
  note,
  children,
  below,
}: {
  readonly provider: BuiltInProvider
  readonly name: string
  readonly note: string
  readonly children: ReactNode
  readonly below?: ReactNode
}) {
  const { Icon } = PROVIDERS[provider]
  return (
    <li>
      <div className="flex min-h-13 items-center gap-3 pr-1.5 pl-2.5">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="truncate text-xs text-muted-foreground" title={note} aria-live="polite">
            {note}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">{children}</div>
      </div>
      {below}
    </li>
  )
}

const noop = () => undefined

function SignInTerminal({ info }: { readonly info: TerminalInfo }) {
  const result = useAtomValue(terminalPreferencesAtom)
  const preferences = AsyncResult.isSuccess(result) ? result.value : DEFAULT_TERMINAL_PREFERENCES
  return (
    <div className="relative mx-1 mb-2 h-40 overflow-hidden border smooth-12">
      <TerminalView
        info={info}
        active
        preferences={preferences}
        onCommand={noop}
        onContextMenu={noop}
      />
    </div>
  )
}

function HistorySwitch() {
  const history = useHistoryImport()
  const id = useId()
  return (
    <div className="mx-3.5 border-t py-2.5">
      <div className="flex items-center gap-3">
        <label htmlFor={id} className="flex-1 pl-7 text-2sm text-muted-foreground">
          Bring in my Claude Code threads
        </label>
        <Switch
          id={id}
          checked={history.enabled}
          disabled={!history.ready}
          onCheckedChange={(checked) => void history.setEnabled(checked)}
        />
      </div>
      {history.error !== undefined && <InlineError>{history.error}</InlineError>}
    </div>
  )
}
