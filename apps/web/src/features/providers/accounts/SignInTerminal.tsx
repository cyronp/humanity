import { useAtomValue } from "@effect/atom-react"
import { DEFAULT_TERMINAL_PREFERENCES, type TerminalInfo } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { terminalPreferencesAtom } from "@/features/terminal/atoms"
import { TerminalView } from "@/features/terminal/TerminalView"

const noop = () => undefined

/** The terminal a sign-in runs in, for the code or the key it may ask for. */
export function SignInTerminal({
  info,
  className,
}: {
  readonly info: TerminalInfo
  readonly className?: string
}) {
  const result = useAtomValue(terminalPreferencesAtom)
  const preferences = AsyncResult.isSuccess(result) ? result.value : DEFAULT_TERMINAL_PREFERENCES
  return (
    <div className={cn("relative h-40 overflow-hidden border smooth-12", className)}>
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
