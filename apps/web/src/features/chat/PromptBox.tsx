import { type ProjectId, type PromptTemplate, templateDraft } from "@humanity/contracts"
import { ClipboardList, History, X } from "lucide-react"
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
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
import {
  blanksLeft,
  nextBlank,
  type OpenBlank,
  openBlank,
  settleBlank,
  type UsedTemplate,
  usedTemplate,
} from "@/features/library/blanks"
import { BlanksRow } from "@/features/library/TemplateRows"
import { useTemplates } from "@/features/library/useTemplates"
import { usePromptInsert } from "@/features/extensions/usePromptInsert"
import { useToolOffer } from "@/features/workflow/useWorkflow"
import { spokenText, withDictation } from "@/features/voice/transcript"
import { useDictation } from "@/features/voice/useDictation"
import { VoiceRows } from "@/features/voice/VoiceRows"
import {
  AttachmentTray,
  dropTargetClass,
  storedAttachments,
  useAttachmentDraft,
} from "./attachments.tsx"
import { BlockChip } from "./BlockChip.tsx"
import { DraftCitation } from "./DraftCitation.tsx"
import {
  type BlockLabel,
  citation,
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
import { type HistoryCursor, slashQuery, stepHistory, takesSuggestion } from "./composerKeys.ts"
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
  onTemplate,
}: {
  readonly persistKey?: string | undefined
  readonly startFrom?: string | undefined
  readonly projectId?: ProjectId | undefined
  readonly initialText?: string
  readonly search: FileSearch
  readonly searchSymbols?: SymbolSearch | undefined
  readonly recentScope: string
  readonly disabled: boolean
  readonly onTemplate?: ((template: UsedTemplate) => void) | undefined
}) => {
  const [restored] = useState<ComposerDraft>(() =>
    startFrom === undefined ? EMPTY_COMPOSER_DRAFT : readComposerDraft(startFrom),
  )
  const [text, setText] = useState(restored.text === "" ? initialText : restored.text)
  const files = useAttachmentDraft(restored.attachments)
  const [height, setHeight] = useState<number | null>(null)
  const [blocks, setBlocks] = useState<ReadonlyArray<DraftBlock>>(restored.blocks)
  const { textarea, insert: insertText } = usePromptInsert(text, setText)
  const selectAt = ({ start, end }: { readonly start: number; readonly end: number }) =>
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(start, end)
    })
  const focusAt = (caret: number) => selectAt({ start: caret, end: caret })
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
  const editCitation = (id: string, selection: string) => {
    const { text, label } = citation(selection)
    setBlocks((current) =>
      current.map((block) => (block.id === id ? { id, text, ...label } : block)),
    )
  }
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
  const templates = useTemplates(projectId)
  const [taken, setTaken] = useState<UsedTemplate | undefined>(restored.template)
  const [writing, setWriting] = useState<OpenBlank>()
  const [held, setHeld] = useState(false)
  const [saving, setSaving] = useState(false)
  // A box that was emptied starts over, whatever filled it before.
  const template = text === "" ? undefined : taken
  const settled = settleBlank(text, template === undefined ? undefined : writing)
  const blanks = template === undefined ? [] : blanksLeft(settled.text, template.blanks)
  const goToBlank = (direction: "next" | "previous") => {
    const element = textarea.current
    const at = (caret: number | undefined) => (caret ?? text.length) + settled.moved
    const selection = { start: at(element?.selectionStart), end: at(element?.selectionEnd) }
    const blank = nextBlank(blanks, selection, direction)
    if (settled.text !== text) setText(settled.text)
    if (blank === undefined) {
      setWriting(undefined)
      return focusAt(selection.end)
    }
    setWriting(openBlank(settled.text, blank))
    selectAt(blank)
  }
  const applyTemplate = (picked: PromptTemplate) => {
    const drafted = textarea.current?.value ?? text
    const kept = slashQuery(drafted, drafted.length) === undefined ? drafted.trimEnd() : ""
    const lead = kept === "" ? "" : `${kept}\n\n`
    const next = `${lead}${templateDraft(picked)}`
    const used = usedTemplate(picked)
    const [first] = blanksLeft(next, used.blanks).filter((blank) => blank.start >= lead.length)
    if (picked.files.length > 0) mentions.choose(picked.files)
    setText(next)
    setTaken(used)
    setHeld(false)
    setWriting(first === undefined ? undefined : openBlank(next, first))
    selectAt(first ?? { start: next.length, end: next.length })
    onTemplate?.(used)
  }
  /** Stops a message that still has blanks, and goes to the first one. */
  const holdForBlanks = (): boolean => {
    const [first] = blanks
    if (first === undefined) return false
    setHeld(true)
    if (settled.text !== text) setText(settled.text)
    setWriting(openBlank(settled.text, first))
    selectAt(first)
    return true
  }
  const voice = useDictation()
  const [spokenAt, setSpokenAt] = useState(0)
  const awaited = useRef(false)
  const spoken = withDictation(text, spokenAt, spokenText(voice.words))
  const shown = voice.active ? spoken.text : text
  const said = voice.active
    ? withDictation(text, spokenAt, spokenText(voice.words.filter((word) => word.settled))).text
    : text
  const dictate = () => {
    const at = textarea.current?.selectionEnd ?? text.length
    setSpokenAt(at)
    voice.start((dictated) => {
      setText((current) => withDictation(current, at, dictated).text)
      focusAt(withDictation(text, at, dictated).caret)
    })
  }
  const heard = async (): Promise<string> => {
    if (!voice.active) return composeMessage(settled.text, blocks)
    if (awaited.current) return ""
    awaited.current = true
    const dictated = await voice.finish()
    awaited.current = false
    if (blanks.length > 0) return ""
    return composeMessage(withDictation(settled.text, spokenAt, dictated).text, blocks)
  }
  const slash = useSlashMenu({
    projectId,
    text,
    setText,
    textarea,
    disabled,
    templates,
    onTemplate: applyTemplate,
  })
  const { chosen } = mentions
  const items = files.items
  useEffect(() => {
    if (persistKey === undefined) return
    writeComposerDraft(persistKey, {
      text: said,
      chosen,
      attachments: storedAttachments(items),
      blocks,
      template,
    })
  }, [persistKey, said, chosen, items, blocks, template])
  const extras = {
    ...(files.uploads.length === 0 ? {} : { attachments: files.uploads }),
    ...(mentions.picked.length === 0 ? {} : { mentions: mentions.picked }),
  }
  const restoreDraft = (value: ComposerDraft) => {
    setText(value.text)
    setBlocks(value.blocks)
    setTaken(value.template)
    setWriting(undefined)
    setSaving(false)
    mentions.sent()
    mentions.choose(value.chosen)
    files.restore(value.attachments)
  }
  const sent = () => {
    noteMessageSent()
    setText("")
    setHeight(null)
    setBlocks([])
    setTaken(undefined)
    setWriting(undefined)
    setSaving(false)
    mentions.sent()
    files.clear()
  }
  return {
    text,
    setText,
    height,
    setHeight,
    shown,
    message: composeMessage(voice.active ? shown : settled.text, blocks),
    blocks,
    fold,
    unfold,
    removeBlock,
    editCitation,
    files,
    textarea,
    insert,
    templates,
    template,
    blanks,
    /** Whether Tab has somewhere to go, or a written blank to repeat. */
    stepsBlanks: blanks.length > 0 || settled.text !== text,
    /** Whether the human tried to send it with blanks left. */
    held: held && blanks.length > 0,
    goToBlank,
    applyTemplate,
    holdForBlanks,
    /** Takes the draft for what it says, double braces and all. */
    forgetTemplate: () => setTaken(undefined),
    keepModel: () => setTaken((current) => current && { ...current, model: null }),
    saving,
    setSaving,
    voice,
    spoken: voice.active ? { start: spoken.start, words: voice.words } : undefined,
    dictate,
    heard,
    restoreDraft,
    mentions,
    slash,
    extras,
    sent,
  }
}

const AROUND_THE_BOX = 240
const NO_BLANKS: ReadonlyArray<string> = []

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
  const { shown, spoken, voice } = draft
  const idBase = useId()
  const mentionIds = fileMentionIds(idBase)
  const skillIds = slashMenuIds(idBase)
  const [cursor, setCursor] = useState<HistoryCursor>()
  const recalled = cursor === undefined ? undefined : history?.[cursor]
  const library = useToolOffer("library")
  const recalling = recalled !== undefined && text === recalled
  const [pasted, setPasted] = useState<string>()
  const folded = blocks.find((block) => block.id === pasted)
  const citations = blocks.filter((block) => block.kind === "citation")
  const lastCitation = citations.at(-1)
  const renderCitation = (block: DraftBlock) => (
    <DraftCitation
      key={block.id}
      block={block}
      disabled={disabled || sending}
      onSave={(next) => draft.editCitation(block.id, next)}
      onRemove={() => draft.removeBlock(block.id)}
      onDone={() => textarea.current?.focus()}
    />
  )

  const spokenLast =
    spoken !== undefined && spoken.start + spokenText(spoken.words).length === shown.length
  useEffect(() => {
    if (spokenLast) textarea.current?.scrollTo({ top: textarea.current.scrollHeight })
  }, [spokenLast, shown, textarea])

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

  const stepBlank = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return false
    if (!draft.stepsBlanks || event.nativeEvent.isComposing) return false
    event.preventDefault()
    draft.goToBlank(event.shiftKey ? "previous" : "next")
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

  const whileDictating = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      voice.cancel()
    } else if (sendKeyPressed(event)) {
      event.preventDefault()
      onSubmit()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (voice.active) return whileDictating(event)
    if (slash.onKeyDown(event)) return
    if (mentions.onKeyDown(event)) return
    if (stepBlank(event)) return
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
          <VoiceRows voice={voice} />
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
          {draft.template !== undefined && draft.blanks.length > 0 && (
            <BlanksRow draft={draft} template={draft.template} />
          )}
          {recalling && history !== undefined && cursor !== undefined && (
            <ShelfRow
              icon={<History />}
              title={`Prompt ${cursor + 1} of ${history.length}.`}
              detail="Up for older, Down to come back."
            >
              {library.offered && (
                <Hint label="Turns on templates and bookmarks">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={library.pending}
                    onClick={() =>
                      void library.turnOn().then((on) => {
                        if (on) draft.setSaving(true)
                      })
                    }
                  >
                    Save as a template
                  </Button>
                </Hint>
              )}
            </ShelfRow>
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
          blocks={blocks
            .filter((block) => block.kind !== "citation")
            .map((block) => (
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
        {citations.length > 1 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 pt-3.5">
            {citations.slice(0, -1).map(renderCitation)}
          </div>
        )}
        <MentionTextarea
          leading={lastCitation && renderCitation(lastCitation)}
          ref={textarea}
          value={shown}
          spoken={spoken}
          mentions={mentions.picked}
          blanks={draft.template?.blanks ?? NO_BLANKS}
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
              ? slash.menu.options.length === 0
                ? undefined
                : skillIds.option(slash.menu.highlighted)
              : mentions.menu === undefined || mentions.menu.highlighted < 0
                ? undefined
                : mentionIds.option(mentions.menu.highlighted)
          }
          onKeyDown={onKeyDown}
          onPaste={disabled || sending || voice.active ? undefined : onPaste}
          placeholder={
            files.dragging
              ? "Drop up to 10 images, PDFs or text files"
              : voice.active
                ? "Listening…"
                : citations.length > 0
                  ? ""
                  : (suggestion ?? placeholder)
          }
          aria-description={
            suggestion !== undefined && text === ""
              ? "Suggested message. Press Tab to use it."
              : undefined
          }
          readOnly={sending || voice.active}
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
