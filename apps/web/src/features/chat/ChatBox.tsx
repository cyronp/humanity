import { cn } from "cn"
import { ArrowUp, ChevronDown, Clock, type LucideIcon, Square } from "lucide-react"
import { type ComponentProps, type KeyboardEvent, type ReactNode, useState } from "react"
import { Hint } from "@/components/Hint"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InputGroup, InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { modKey } from "@/lib/shortcuts"
import { type SendKey, uiPreferences, useUiPreferences } from "@/lib/uiPreferences"
import { readStored, writeStored } from "@/lib/storage"
import { Shelf } from "./ComposerShelf.tsx"
import { Swap } from "@/components/motion/Swap"

export function ChatBox({
  className,
  behind,
  shelf,
  sending = false,
  children,
  ...props
}: ComponentProps<typeof InputGroup> & {
  readonly behind?: ReactNode
  readonly shelf?: ReactNode
  readonly sending?: boolean
}) {
  return (
    <div className="@container/composer flex flex-col">
      <Shelf>{shelf}</Shelf>
      <div className="relative">
        {behind}
        <InputGroup
          aria-busy={sending || undefined}
          className={cn(
            "z-10 h-auto flex-col rounded-2xl border-border/65 bg-popover dark:bg-popover supports-backdrop-filter:bg-popover/80 supports-backdrop-filter:backdrop-blur-xl dark:supports-backdrop-filter:bg-popover/80",
            "has-disabled:bg-popover/80 has-disabled:opacity-100 dark:has-disabled:bg-popover/80 has-[[data-slot=input-group-control]:disabled]:*:opacity-50",
            "has-[[data-slot=input-group-control]:focus-visible]:border-border/65 has-[[data-slot=input-group-control]:focus-visible]:ring-0",
            "*:transition-opacity aria-busy:*:opacity-60 aria-busy:*:delay-200",
            className,
          )}
          {...props}
        >
          {children}
        </InputGroup>
      </div>
    </div>
  )
}

export function ChatBoxWell({ children }: { readonly children: ReactNode }) {
  return <div className="flex w-full min-w-0 flex-col overflow-hidden rounded-xl">{children}</div>
}

export function ChatBoxFooter({ className, ...props }: ComponentProps<typeof InputGroupAddon>) {
  return (
    <InputGroupAddon
      align="block-end"
      className={cn("min-w-0 gap-1 p-2 pt-1", className)}
      {...props}
    />
  )
}

export function SendButton({
  ready,
  disabled,
  label,
  sending = false,
  timed = false,
  className,
}: {
  readonly ready: boolean
  readonly disabled: boolean
  readonly label: string
  readonly sending?: boolean
  readonly timed?: boolean
  readonly className?: string
}) {
  return (
    <Hint label={label}>
      <InputGroupButton
        type="submit"
        size="icon-sm"
        variant={ready || sending ? "send" : "secondary"}
        className={cn("rounded-full", !ready && !sending && "bg-foreground/10", className)}
        disabled={disabled}
        aria-label={label}
      >
        <Swap id={sending ? "sending" : timed ? "timed" : "send"}>
          {sending ? <Spinner /> : timed ? <Clock /> : <ArrowUp />}
        </Swap>
      </InputGroupButton>
    </Hint>
  )
}

export interface SendWay {
  readonly id: string
  readonly icon: LucideIcon
  readonly label: string
  readonly detail: string
  readonly keys?: ReadonlyArray<string>
  readonly disabled?: boolean
  readonly onSelect: () => void
}

export function SendMenu({
  ways,
  disabled,
  onClosed,
  children,
}: {
  readonly ways: ReadonlyArray<SendWay>
  readonly disabled: boolean
  readonly onClosed: () => void
  readonly children: ReactNode
}) {
  return (
    <div className="flex shrink-0 items-center">
      {children}
      <DropdownMenu>
        <Hint label="Ways to send">
          <DropdownMenuTrigger asChild disabled={disabled}>
            <InputGroupButton
              type="button"
              size="icon-sm"
              variant="send"
              className="-ml-px w-6 rounded-l-none rounded-r-full"
              aria-label="Ways to send"
            >
              <ChevronDown className="size-3.5" />
            </InputGroupButton>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent
          side="top"
          align="end"
          className="w-80 max-w-[calc(100vw-2rem)]"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            onClosed()
          }}
        >
          {ways.map((way) => (
            <DropdownMenuItem
              key={way.id}
              className="items-start"
              disabled={way.disabled === true}
              onSelect={way.onSelect}
            >
              <way.icon className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span>{way.label}</span>
                <span className="text-xs text-muted-foreground">{way.detail}</span>
              </span>
              {way.keys !== undefined && (
                <KbdGroup>
                  {way.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </KbdGroup>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function StopButton({
  onStop,
  stopping,
}: {
  readonly onStop: () => void
  readonly stopping: boolean
}) {
  return (
    <Hint label="Stop the agent (Esc)">
      <InputGroupButton
        type="button"
        size="icon-sm"
        variant="stop"
        className="animate-in rounded-full duration-150 ease-out fade-in-0 zoom-in-75"
        disabled={stopping}
        onClick={onStop}
        aria-label={stopping ? "Stopping the agent" : "Stop the agent"}
      >
        <Swap id={stopping ? "stopping" : "stop"}>
          {stopping ? <Spinner /> : <Square className="size-3 fill-current" />}
        </Swap>
      </InputGroupButton>
    </Hint>
  )
}

const KEY_HINT_KEY = "humanity.key-hint-sends"

const KEY_HINT_SENDS = 3

const readSends = (): number => Number(readStored(KEY_HINT_KEY)) || 0

export const noteMessageSent = () => writeStored(KEY_HINT_KEY, String(readSends() + 1))

const KEY = "h-4 min-w-4 px-1 text-2xs leading-none"

export const useKeyHintShown = (): boolean => useState(() => readSends() < KEY_HINT_SENDS)[0]

export const isSendKey = (
  event: {
    readonly key: string
    readonly shiftKey: boolean
    readonly ctrlKey: boolean
    readonly metaKey: boolean
    readonly isComposing: boolean
  },
  sendKey: SendKey,
): boolean => {
  if (event.key !== "Enter" || event.isComposing) return false
  return sendKey === "enter" ? !event.shiftKey : event.ctrlKey || event.metaKey
}

export const sendKeyPressed = (event: KeyboardEvent<HTMLTextAreaElement>): boolean =>
  isSendKey(
    {
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      isComposing: event.nativeEvent.isComposing,
    },
    uiPreferences().sendKey,
  )

export function KeyHint({
  typing,
  suggesting = false,
  className,
}: {
  readonly typing: boolean
  readonly suggesting?: boolean
  readonly className?: string
}) {
  const shown = useKeyHintShown()
  const [{ sendKey }] = useUiPreferences()
  if (!shown && !suggesting) return null
  return (
    <span
      aria-hidden
      className={cn(
        "items-center gap-1 text-xs whitespace-nowrap text-muted-foreground transition-opacity duration-200 motion-reduce:transition-none",
        typing || suggesting ? "opacity-100" : "opacity-0",
        className,
      )}
    >
      {suggesting ? (
        <>
          <Kbd className={KEY}>Tab</Kbd> to use suggestion
        </>
      ) : sendKey === "enter" ? (
        <>
          <Kbd className={KEY}>Enter</Kbd> to send <span>·</span> <Kbd className={KEY}>Shift</Kbd>+
          <Kbd className={KEY}>Enter</Kbd> new line
        </>
      ) : (
        <>
          <Kbd className={KEY}>{modKey()}</Kbd>+<Kbd className={KEY}>Enter</Kbd> to send{" "}
          <span>·</span> <Kbd className={KEY}>Enter</Kbd> new line
        </>
      )}
    </span>
  )
}
