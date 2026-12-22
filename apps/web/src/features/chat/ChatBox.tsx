import { cn } from "cn"
import { ArrowUp, ChevronDown, Clock, type LucideIcon, Square } from "lucide-react"
import { type ComponentProps, type KeyboardEvent, type ReactNode, useState } from "react"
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
import { ComposerShelf } from "./ComposerShelf.tsx"

export function ChatBox({
  className,
  behind,
  shelf,
  sending = false,
  ...props
}: ComponentProps<typeof InputGroup> & {
  readonly behind?: ReactNode
  readonly shelf?: ReactNode
  readonly sending?: boolean
}) {
  return (
    <div className="@container/composer flex flex-col">
      <ComposerShelf>{shelf}</ComposerShelf>
      <div className="relative">
        {behind}
        <InputGroup
          aria-busy={sending || undefined}
          className={cn(
            "z-10 rounded-2xl border-border shadow-sm",
            "[--chat-box:var(--card)]",
            "bg-(--chat-box) has-disabled:bg-(--chat-box) dark:bg-(--chat-box) dark:has-disabled:bg-(--chat-box)",
            "has-disabled:opacity-100 has-[[data-slot=input-group-control]:disabled]:opacity-50",
            "has-[[data-slot=input-group-control]:focus-visible]:border-ring/60 has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/15",
            "*:transition-opacity aria-busy:*:opacity-60 aria-busy:*:delay-200",
            className,
          )}
          {...props}
        />
      </div>
    </div>
  )
}

export function ChatBoxFooter({ className, ...props }: ComponentProps<typeof InputGroupAddon>) {
  return (
    <InputGroupAddon
      align="block-end"
      className={cn("min-w-0 gap-1 px-2 pb-2", className)}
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
    <InputGroupButton
      type="submit"
      size="icon-sm"
      variant={ready || sending ? "default" : "secondary"}
      className={cn("rounded-full", className)}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {sending ? <Spinner /> : timed ? <Clock /> : <ArrowUp />}
    </InputGroupButton>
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
        <DropdownMenuTrigger asChild disabled={disabled}>
          <InputGroupButton
            type="button"
            size="icon-sm"
            variant="default"
            className="-ml-px w-6 rounded-l-none rounded-r-full"
            aria-label="Ways to send"
            title="Ways to send"
          >
            <ChevronDown className="size-3.5" />
          </InputGroupButton>
        </DropdownMenuTrigger>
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
  quiet = false,
}: {
  readonly onStop: () => void
  readonly stopping: boolean
  readonly quiet?: boolean
}) {
  return (
    <InputGroupButton
      type="button"
      size="icon-sm"
      variant={quiet ? "outline" : "ghost"}
      className={cn(
        "rounded-full focus-visible:ring-destructive/40",
        quiet
          ? "text-destructive hover:text-destructive"
          : "bg-destructive text-white hover:bg-destructive/90 hover:text-white dark:bg-destructive/80 dark:hover:bg-destructive",
      )}
      disabled={stopping}
      onClick={onStop}
      aria-label={stopping ? "Stopping the agent" : "Stop the agent"}
      title="Stop the agent (Esc)"
    >
      {stopping ? <Spinner /> : <Square className="size-3 fill-current" />}
    </InputGroupButton>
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
  className,
}: {
  readonly typing: boolean
  readonly className?: string
}) {
  const shown = useKeyHintShown()
  const [{ sendKey }] = useUiPreferences()
  if (!shown) return null
  return (
    <span
      aria-hidden
      className={cn(
        "items-center gap-1 text-xs whitespace-nowrap text-muted-foreground transition-opacity duration-200 motion-reduce:transition-none",
        typing ? "opacity-100" : "opacity-0",
        className,
      )}
    >
      {sendKey === "enter" ? (
        <>
          <Kbd className={KEY}>Enter</Kbd> to send{" "}
          <span className="text-muted-foreground/60">·</span> <Kbd className={KEY}>Shift</Kbd>+
          <Kbd className={KEY}>Enter</Kbd> new line
        </>
      ) : (
        <>
          <Kbd className={KEY}>{modKey()}</Kbd>+<Kbd className={KEY}>Enter</Kbd> to send{" "}
          <span className="text-muted-foreground/60">·</span> <Kbd className={KEY}>Enter</Kbd> new
          line
        </>
      )}
    </span>
  )
}
