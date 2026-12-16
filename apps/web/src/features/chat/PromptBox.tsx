import type { ProjectId } from "@humanity/contracts"
import type { ReactNode } from "react"
import { type KeyboardEvent, useEffect, useId, useState } from "react"
import {
  type ComposerDraft,
  EMPTY_COMPOSER_DRAFT,
  readComposerDraft,
  writeComposerDraft,
} from "@/features/session/drafts"
import { usePromptInsert } from "@/features/extensions/usePromptInsert"
import {
  AttachmentTray,
  dropTargetClass,
  storedAttachments,
  useAttachmentDraft,
} from "./attachments.tsx"
import { ChatBox, ChatBoxFooter, noteMessageSent, sendKeyPressed } from "./ChatBox.tsx"
import { FileMentionMenu, fileMentionIds } from "./FileMentionMenu.tsx"
import { MentionTextarea } from "./MentionTextarea.tsx"
import { type HistoryCursor, stepHistory } from "./composerKeys.ts"
import { SlashMenu, slashMenuIds } from "./SlashMenu.tsx"
import { type FileSearch, type SymbolSearch, useFileMention } from "./useFileMention.ts"
import { useSlashMenu } from "./useSlashMenu.ts"

export const usePromptDraft = ({
  initialText = "",
  search,
  searchSymbols,
  recentScope,
  disabled,
  persistKey,
  projectId,
}: {
  readonly persistKey?: string | undefined
  readonly projectId?: ProjectId | undefined
  readonly initialText?: string
  readonly search: FileSearch
  readonly searchSymbols?: SymbolSearch | undefined
  readonly recentScope: string
  readonly disabled: boolean
}) => {
  const [restored] = useState<ComposerDraft>(() =>
    persistKey === undefined ? EMPTY_COMPOSER_DRAFT : readComposerDraft(persistKey),
  )
  const [text, setText] = useState(restored.text === "" ? initialText : restored.text)
  const files = useAttachmentDraft(restored.attachments)
  const { textarea, insert } = usePromptInsert(text, setText)
  const mentions = useFileMention({
    text,
    setText,
    textarea,
    search,
    searchSymbols,
    recentScope,
    disabled,
    initialChosen: restored.chosen,
  })
  const slash = useSlashMenu({ projectId, text, setText, textarea, disabled })
  const { chosen } = mentions
  const items = files.items
  useEffect(() => {
    if (persistKey === undefined) return
    writeComposerDraft(persistKey, { text, chosen, attachments: storedAttachments(items) })
  }, [persistKey, text, chosen, items])
  const extras = {
    ...(files.uploads.length === 0 ? {} : { attachments: files.uploads }),
    ...(mentions.picked.length === 0 ? {} : { mentions: mentions.picked }),
  }
  const sent = () => {
    noteMessageSent()
    setText("")
    mentions.sent()
    files.clear()
  }
  return { text, setText, files, textarea, insert, mentions, slash, extras, sent }
}

export type PromptDraft = ReturnType<typeof usePromptDraft>

export function PromptBox({
  draft,
  disabled,
  onSubmit,
  placeholder,
  label,
  autoFocus,
  className,
  footer,
  dock,
  history,
  onSteer,
}: {
  readonly draft: PromptDraft
  readonly history?: ReadonlyArray<string> | undefined
  readonly onSteer?: (() => void) | undefined
  readonly disabled: boolean
  readonly onSubmit: () => void
  readonly placeholder: string
  readonly label: string
  readonly autoFocus?: boolean
  readonly className?: string
  readonly footer: ReactNode
  readonly dock?: ReactNode
}) {
  const { text, setText, textarea, mentions, files, slash } = draft
  const idBase = useId()
  const mentionIds = fileMentionIds(idBase)
  const skillIds = slashMenuIds(idBase)
  const [cursor, setCursor] = useState<HistoryCursor>()
  const recalled = cursor === undefined ? undefined : history?.[cursor]

  const recall = (event: KeyboardEvent<HTMLTextAreaElement>, direction: "older" | "newer") => {
    if (history === undefined || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
      return false
    }
    const showing = text === "" || (recalled !== undefined && text === recalled)
    if (!showing) return false
    const step = stepHistory(history, recalled === undefined ? undefined : cursor, direction)
    if (step === undefined) return false
    event.preventDefault()
    setCursor(step.cursor)
    setText(step.text)
    requestAnimationFrame(() => {
      const length = step.text.length
      textarea.current?.setSelectionRange(length, length)
    })
    return true
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slash.onKeyDown(event)) return
    if (mentions.onKeyDown(event)) return
    if (event.key === "ArrowUp" && recall(event, "older")) return
    if (event.key === "ArrowDown" && recall(event, "newer")) return
    if (event.key === "Enter" && event.altKey && onSteer !== undefined) {
      event.preventDefault()
      onSteer()
      return
    }
    if (sendKeyPressed(event)) {
      event.preventDefault()
      onSubmit()
    }
  }

  return (
    <ChatBox
      className={dropTargetClass}
      dock={dock}
      behind={
        slash.menu !== undefined ? (
          <SlashMenu menu={slash.menu} idBase={idBase} />
        ) : (
          mentions.menu !== undefined && <FileMentionMenu menu={mentions.menu} idBase={idBase} />
        )
      }
      {...(disabled ? {} : files.dropProps)}
    >
      <AttachmentTray draft={files} />
      <MentionTextarea
        ref={textarea}
        value={text}
        mentions={mentions.picked}
        {...mentions.textareaProps}
        aria-controls={
          slash.menu !== undefined
            ? skillIds.list
            : mentions.menu === undefined
              ? undefined
              : mentionIds.list
        }
        aria-activedescendant={
          slash.menu !== undefined
            ? slash.menu.skills.length === 0
              ? undefined
              : skillIds.option(slash.menu.highlighted)
            : mentions.menu === undefined || mentions.menu.highlighted < 0
              ? undefined
              : mentionIds.option(mentions.menu.highlighted)
        }
        onKeyDown={onKeyDown}
        onPaste={disabled ? undefined : files.onPaste}
        placeholder={placeholder}
        disabled={disabled}
        rows={3}
        autoFocus={autoFocus}
        className={className}
        aria-label={label}
      />
      <ChatBoxFooter>{footer}</ChatBoxFooter>
    </ChatBox>
  )
}
