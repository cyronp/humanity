import { useAtomValue } from "@effect/atom-react"
import {
  type BuiltInProvider,
  CLI_COMMANDS,
  DEFAULT_CLI_PATH_PREFERENCES,
  PROVIDER_NAMES,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useId } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { SettingsGroup, SettingsRow, SettingsRows } from "@/features/settings/SettingsLayout"
import { HumanityClient, keys } from "@/lib/rpc"
import { CommitInput } from "@/components/CommitInput"
import { BackupModel, LaunchOptions } from "./AgentSetup.tsx"
import { agentCliAtom } from "./cli.ts"
import { useAction } from "@/lib/useAction"

const cliPathsAtom = HumanityClient.query("Preferences.getCliPaths", undefined, {
  reactivityKeys: [keys.preferences],
})

const setCliPathsAtom = HumanityClient.mutation("Preferences.setCliPaths")

export function ProviderOptions({
  provider,
  children,
}: {
  readonly provider: BuiltInProvider
  readonly children?: ReactNode
}) {
  return (
    <SettingsGroup title="Options">
      <SettingsRows>
        <CliPathSetting provider={provider} />
        {provider === "claude-code" && <BackupModel />}
        <LaunchOptions provider={provider} />
        {children}
      </SettingsRows>
    </SettingsGroup>
  )
}

function CliPathSetting({ provider }: { readonly provider: BuiltInProvider }) {
  const result = useAtomValue(cliPathsAtom)
  const cli = useAtomValue(agentCliAtom(provider))
  const { run: save, error } = useAction(setCliPathsAtom)
  const labelId = useId()
  const paths = AsyncResult.isSuccess(result) ? result.value : DEFAULT_CLI_PATH_PREFERENCES
  const saved = paths[provider]
  const found = AsyncResult.isSuccess(cli) ? cli.value.path : null
  const command = CLI_COMMANDS[provider]

  const change = async (next: string | null) => {
    await save({
      payload: { paths: { ...paths, [provider]: next } },
      reactivityKeys: [keys.preferences, keys.agentCli(provider), keys.provider(provider)],
    })
  }

  return (
    <SettingsRow
      label="CLI path"
      labelId={labelId}
      stacked
      detail={
        saved === null
          ? `Empty finds \`${command}\` on your PATH and in its installer's folders${found === null ? "" : `: ${found}`}.`
          : found !== null && found !== saved
            ? `${saved} is gone, so ${PROVIDER_NAMES[provider]} runs from ${found}.`
            : `${PROVIDER_NAMES[provider]} runs from this file instead of the one on your PATH.`
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <CommitInput
            aria-labelledby={labelId}
            className="min-w-0 flex-1 font-mono text-xs"
            placeholder={found ?? command}
            value={saved ?? ""}
            disabled={!AsyncResult.isSuccess(result)}
            onCommit={(next) => {
              if (next !== (saved ?? "")) void change(next === "" ? null : next)
            }}
          />
          {saved !== null && (
            <Button variant="outline" size="sm" onClick={() => void change(null)}>
              Use the PATH
            </Button>
          )}
        </div>
        {error !== undefined && <ErrorNote title="The path was not saved" message={error} />}
      </div>
    </SettingsRow>
  )
}
