import type { ProjectId } from "@humanity/contracts"
import { ClipboardList, History, X } from "lucide-react"
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { ResizeHandle } from "@/components/ResizeHandle"
import { Button } from "@/components/ui/button"
import { appendBlock, type PromptInsertion } from "@/features/extensions/prompt"
import {
  type ComposerDraft,
  EMPTY_COMPOSER_DRAFT,
  readComposerDraft,
  writeComposerDraft,
} from "@/features/session/drafts"
import { usePromptInsert } from "@/features/extensions/usePromptInsert"
import { withDictation } from "@/features/voice/speech"
import {
  AttachmentTray,
  dropTargetClass,
  storedAttachments,
  useAttachmentDraft,
} from "./attachments.tsx"
import { BlockChip } from "./BlockChip.tsx"
import {
  type BlockLabel,
  composeMessage,
  type DraftBlock,
  isLongPaste,
  pasteLabel,
  spliceText,
} from "./blocks.ts"
import { ChatBox, ChatBoxFooter, ChatBoxWell, noteMessageSent, sendKeyPressed } from "./ChatBox.tsx"
import { ShelfError, ShelfRow } from "./ComposerShelf.tsx"
import { FileMentionMenu, fileMentionIds } from "./FileMentionMenu.tsx"
import { MentionTextarea } from "./MentionTextarea.tsx"
import { COMPOSER_MAX_HEIGHT, settledHeight } from "./composerHeight.ts"
import { type HistoryCursor, stepHistory, takesSuggestion } from "./composerKeys.ts"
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
  startFrom = persistKey,
  projectId,
}: {
  readonly persistKey?: string | undefined
  readonly startFrom?: string | undefined
  readonly projectId?: ProjectId | undefined
  readonly initialText?: string
  readonly search: FileSearch
  readonly searchSymbols?: SymbolSearch | undefined
  readonly recentScope: string
  readonly disabled: boolean
}) => {
  const [restored] = useState<ComposerDraft>(() =>
    startFrom === undefined ? EMPTY_COMPOSER_DRAFT : readComposerDraft(startFrom),
  )
  const [text, setText] = useState(restored.text === "" ? initialText : restored.text)
  const files = useAttachmentDraft(restored.attachments)
  const [height, setHeight] = useState<number | null>(null)
  const [blocks, setBlocks] = useState<ReadonlyArray<DraftBlock>>(restored.blocks)
  const { textarea, insert: insertText } = usePromptInsert(text, setText)
  const focusAt = (caret: number) =>
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(caret, caret)
    })
  const fold = (blockText: string, label: BlockLabel): string => {
    const id = crypto.randomUUID()
    setBlocks((current) => [...current, { id, text: blockText, ...label }])
    return id
  }
  const insert = (insertion: PromptInsertion) => {
    if (insertion.kind !== "block" || insertion.label === undefined) return insertText(insertion)
    fold(insertion.text, insertion.label)
    requestAnimationFrame(() => textarea.current?.focus())
  }
  const removeBlock = (id: string) =>
    setBlocks((current) => current.filter((block) => block.id !== id))
  const unfold = (block: DraftBlock) => {
    removeBlock(block.id)
    const element = textarea.current
    const edit =
      block.kind === "paste"
        ? spliceText(
            text,
            block.text,
            element?.selectionStart ?? text.length,
            element?.selectionEnd ?? text.length,
          )
        : appendBlock(text, block.text)
    setText(edit.text)
    focusAt(edit.caret)
  }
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
  const fill = (next: string, mentioned: ReadonlyArray<string> = []) => {
    if (mentioned.length > 0) mentions.choose(mentioned)
    setText(next)
    focusAt(next.length)
  }
  const dictate = (dictated: string) => {
    const next = withDictation(
      // Words may have been typed since the recording started.
      textarea.current?.value ?? text,
      textarea.current?.selectionEnd ?? text.length,
      dictated,
    )
    setText(next.text)
    focusAt(next.caret)
  }
  const slash = useSlashMenu({ projectId, text, setText, textarea, disabled })
  const { chosen } = mentions
  const items = files.items
  useEffect(() => {
    if (persistKey === undefined) return
    writeComposerDraft(persistKey, {
      text,
      chosen,
      attachments: storedAttachments(items),
      blocks,
    })
  }, [persistKey, text, chosen, items, blocks])
  const extras = {
    ...(files.uploads.length === 0 ? {} : { attachments: files.uploads }),
    ...(mentions.picked.length === 0 ? {} : { mentions: mentions.picked }),
  }
  const sent = () => {
    noteMessageSent()
    setText("")
    setHeight(null)
    setBlocks([])
    mentions.sent()
    files.clear()
  }
  return {
    text,
    setText,
    height,
    setHeight,
    message: composeMessage(text, blocks),
    blocks,
    fold,
    unfold,
    removeBlock,
    files,
    textarea,
    insert,
    fill,
    dictate,
    mentions,
    slash,
    extras,
    sent,
  }
}

const AROUND_THE_BOX = 240

export type PromptDraft = ReturnType<typeof usePromptDraft>

export function PromptBox({
  draft,
  disabled,
  onSubmit,
  placeholder,
  suggestion,
  label,
  autoFocus,
  minHeight,
  className,
  footer,
  shelf,
  sending = false,
  history,
  onAltSend,
  onEscape,
}: {
  readonly draft: PromptDraft
  readonly history?: ReadonlyArray<string> | undefined
  readonly onAltSend?: (() => void) | undefined
  readonly onEscape?: (() => void) | undefined
  readonly disabled: boolean
  readonly onSubmit: () => void
  readonly placeholder: string
  readonly suggestion?: string | undefined
  readonly label: string
  readonly autoFocus?: boolean
  readonly minHeight: number
  readonly className?: string
  readonly footer: ReactNode
  readonly shelf?: ReactNode
  readonly sending?: boolean
}) {
  const { text, setText, height, setHeight, textarea, mentions, files, slash, blocks } = draft
  const idBase = useId()
  const mentionIds = fileMentionIds(idBase)
  const skillIds = slashMenuIds(idBase)
  const [cursor, setCursor] = useState<HistoryCursor>()
  const recalled = cursor === undefined ? undefined : history?.[cursor]
  const recalling = recalled !== undefined && text === recalled
  const [pasted, setPasted] = useState<string>()
  const folded = blocks.find((block) => block.id === pasted)

  const fill = (next: string) => {
    setText(next)
    requestAnimationFrame(() => textarea.current?.setSelectionRange(next.length, next.length))
  }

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
    fill(step.text)
    return true
  }

  const acceptSuggestion = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestion === undefined || text !== "" || sending) return false
    const { key, shiftKey, ctrlKey, metaKey, altKey } = event
    const { isComposing } = event.nativeEvent
    if (!takesSuggestion({ key, shiftKey, ctrlKey, metaKey, altKey, isComposing })) return false
    event.preventDefault()
    fill(suggestion)
    return true
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slash.onKeyDown(event)) return
    if (mentions.onKeyDown(event)) return
    if (acceptSuggestion(event)) return
    if (event.key === "ArrowUp" && recall(event, "older")) return
    if (event.key === "ArrowDown" && recall(event, "newer")) return
    if (event.key === "Enter" && event.altKey && onAltSend !== undefined) {
      event.preventDefault()
      onAltSend()
      return
    }
    if (event.key === "Escape" && onEscape !== undefined && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onEscape()
      return
    }
    if (sendKeyPressed(event)) {
      event.preventDefault()
      onSubmit()
    }
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    files.onPaste(event)
    if (event.defaultPrevented) return
    const paste = event.clipboardData.getData("text/plain")
    if (!isLongPaste(paste)) return
    event.preventDefault()
    setPasted(draft.fold(paste, pasteLabel(paste)))
  }

  return (
    <ChatBox
      className={dropTargetClass}
      sending={sending}
      shelf={
        <>
          {shelf}
          <ShelfError
            title="Some files were not attached."
            message={files.error}
            onDismiss={files.dismissError}
          />
          {folded !== undefined && (
            <ShelfRow
              icon={<ClipboardList />}
              title="Long paste folded."
              detail="It goes with your message, word for word."
            >
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => draft.unfold(folded)}
              >
                Paste as text
              </Button>
              <IconButton
                type="button"
                variant="ghost"
                size="icon-xs"
                label="Dismiss"
                onClick={() => {
                  setPasted(undefined)
                  textarea.current?.focus()
                }}
              >
                <X />
              </IconButton>
            </ShelfRow>
          )}
          {recalling && history !== undefined && cursor !== undefined && (
            <ShelfRow
              icon={<History />}
              title={`Prompt ${cursor + 1} of ${history.length}.`}
              detail="Up for older, Down to come back."
            />
          )}
        </>
      }
      behind={
        slash.menu !== undefined ? (
          <SlashMenu menu={slash.menu} idBase={idBase} />
        ) : (
          mentions.menu !== undefined && <FileMentionMenu menu={mentions.menu} idBase={idBase} />
        )
      }
      {...(disabled || sending ? {} : files.dropProps)}
    >
      {!disabled && (
        <ResizeHandle
          edge="top"
          label="Resize the message box"
          value={height ?? undefined}
          min={minHeight}
          max={() => Math.min(COMPOSER_MAX_HEIGHT, window.innerHeight - AROUND_THE_BOX)}
          measure={() => textarea.current?.offsetHeight ?? minHeight}
          onResize={setHeight}
          onSettle={(size) => setHeight(settledHeight(size, minHeight))}
          onReset={() => setHeight(null)}
          className="inset-x-5"
        />
      )}
      <ChatBoxWell>
        <AttachmentTray
          draft={files}
          blocks={blocks.map((block) => (
            <BlockChip
              key={block.id}
              block={block}
              disabled={disabled || sending}
              onUnfold={() => draft.unfold(block)}
              onRemove={() => {
                draft.removeBlock(block.id)
                textarea.current?.focus()
              }}
            />
          ))}
        />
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
          onPaste={disabled || sending ? undefined : onPaste}
          placeholder={
            files.dragging
              ? "Drop to attach: images, PDFs or text, up to 10 files."
              : (suggestion ?? placeholder)
          }
          aria-description={
            suggestion !== undefined && text === ""
              ? "Suggested message. Press Tab to use it."
              : undefined
          }
          readOnly={sending}
          disabled={disabled}
          rows={3}
          autoFocus={autoFocus}
          data-message-box
          className={className}
          style={{
            minHeight,
            ...(height === null ? {} : { height, maxHeight: "none", fieldSizing: "fixed" }),
          }}
          aria-label={label}
        />
        <ChatBoxFooter>{footer}</ChatBoxFooter>
      </ChatBoxWell>
    </ChatBox>
  )
}
