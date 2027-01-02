import type { BuiltInProvider } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { RefreshCw } from "lucide-react"
import type { ReactNode } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { SETTINGS_HEADING } from "@/features/settings/SettingsResults"
import { describeCause } from "@/lib/errors"
import { AgentSetup } from "./AgentSetup.tsx"
import { AddAccount } from "./AddAccount.tsx"
import { CliNotice, CliVersion, useCliUpdate } from "./CliStatus.tsx"
import { PROVIDERS } from "./ProviderIcon.tsx"
import { ProviderOptions } from "./ProviderOptions.tsx"

export function ProviderAccountList<Account extends { readonly id: string }>({
  provider,
  result,
  refreshing,
  refreshError,
  onRefresh,
  onAdd,
  renderAccount,
  options,
}: {
  readonly provider: BuiltInProvider
  readonly result: AsyncResult.AsyncResult<ReadonlyArray<Account>, unknown>
  readonly refreshing: boolean
  readonly refreshError: string | undefined
  readonly onRefresh: () => void
  readonly onAdd: Parameters<typeof AddAccount>[0]["onAdd"]
  readonly renderAccount: (account: Account) => ReactNode
  readonly options?: ReactNode
}) {
  const { name, beta } = PROVIDERS[provider]
  const loaded = AsyncResult.isSuccess(result)
  const cli = useCliUpdate(provider, onRefresh)

  return (
    <section aria-label={`${name} accounts`} className="flex flex-col">
      <div className="flex flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={SETTINGS_HEADING}>Accounts</h3>
          <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
            <CliVersion update={cli} />
            {beta && <span className="text-xs text-muted-foreground">Beta</span>}
          </span>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing || !loaded}>
            <RefreshCw className={cn(refreshing && "animate-spin")} />
            {refreshing ? "Checking…" : "Check again"}
          </Button>
          {loaded && <AddAccount provider={provider} onAdd={onAdd} />}
        </div>

        <div className="pt-3 empty:hidden">
          <CliNotice update={cli} />
        </div>

        {AsyncResult.match(result, {
          onInitial: () => (
            <p className="flex items-center gap-2 py-4 text-2sm text-muted-foreground">
              <Spinner />
              Checking accounts…
            </p>
          ),
          onFailure: (failure) => (
            <div className="py-4">
              <ErrorNote title="Could not load accounts" message={describeCause(failure.cause)} />
            </div>
          ),
          onSuccess: ({ value }) => (
            <ul className="flex flex-col divide-y divide-border/60">
              {value.map((account) => (
                <li key={account.id}>{renderAccount(account)}</li>
              ))}
            </ul>
          ),
        })}
      </div>

      {refreshError !== undefined && (
        <div className="pt-2">
          <ErrorNote title="Could not check again" message={refreshError} />
        </div>
      )}
      <ProviderOptions provider={provider}>{options}</ProviderOptions>
      <AgentSetup provider={provider} />
    </section>
  )
}
