import { useAtomValue } from "@effect/atom-react"
import {
  isNoProject,
  MAX_RATIONALE_LENGTH,
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  PROVIDER_NAMES,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Bookmark, BookMarked, Brain, Plus } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react"
import { InlineError } from "@/components/InlineError"
import { InlineChoice, InlineMenu } from "@/components/InlineMenu"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { EVERY_PROJECT } from "@/features/memory/atoms"
import { projectsAtom } from "@/features/projects/atoms"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { agentsLabel, KEEP_LABELS, KEEP_LIMITS, type KeepKind } from "./keeping.ts"
import { type KeepForm, type KeepOptions, useKeep } from "./useKeep.ts"

export const KEEP_ICONS: Readonly<Record<KeepKind, ReactNode>> = {
  rule: <Brain className="size-3.5" />,
  decision: <BookMarked className="size-3.5" />,
  bookmark: <Bookmark className="size-3.5" />,
}

const PLACEHOLDER: Readonly<Record<KeepKind, string>> = {
  rule: "Use npm for this project",
  decision: "Keep data in SQLite",
  bookmark: "Name it, to find it again",
}

const CATEGORIES = MEMORY_CATEGORIES.map((value) => ({
  value,
  label: MEMORY_CATEGORY_LABELS[value].toLowerCase(),
}))

const FIELD =
  "field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground/70"

/**
 * One thing worth keeping, written where it came from. A suggestion starts as a line to answer,
 * and opens into the whole card.
 */
export function KeepCard({
  className,
  show = intoView,
  ...options
}: KeepOptions & {
  readonly className?: string | undefined
  /** Brings the opened card into view. */
  readonly show?: ((card: HTMLElement) => void) | undefined
}) {
  const form = useKeep(options)
  const [brief, setBrief] = useState(form.suggested)
  const card = cn("min-w-0 border smooth-16", className)
  return brief ? (
    <SuggestionLine form={form} onEdit={() => setBrief(false)} className={card} />
  ) : (
    <WholeCard form={form} options={options} show={show} className={card} />
  )
}

const intoView = (card: HTMLElement) => card.scrollIntoView({ block: "nearest" })

function SuggestionLine({
  form,
  onEdit,
  className,
}: {
  readonly form: KeepForm
  readonly onEdit: () => void
  readonly className: string
}) {
  return (
    <section aria-label="Worth keeping" className={cn("flex flex-col gap-2 p-3 pl-4", className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {KEEP_ICONS[form.kind]}
          {form.kind === "decision" ? "Keep this decision?" : "Keep this for new threads?"}
        </p>
        <p className="text-sm font-medium wrap-anywhere">{form.text}</p>
        {form.why !== "" && (
          <p className="line-clamp-2 text-2sm wrap-anywhere text-muted-foreground">{form.why}</p>
        )}
      </div>
      <Rivals form={form} />
      {form.error !== undefined && <InlineError>{form.error}</InlineError>}
      <div className="-ml-2 flex items-center gap-1">
        <Button
          size="xs"
          variant="muted"
          disabled={form.pending}
          onClick={() => void form.dismiss()}
        >
          Dismiss
        </Button>
        <Button size="xs" variant="muted" disabled={form.pending} onClick={onEdit}>
          Edit
        </Button>
        <Button
          size="xs"
          className="ml-auto"
          disabled={form.pending}
          onClick={() => void form.keep()}
        >
          Keep
        </Button>
      </div>
    </section>
  )
}

function WholeCard({
  form,
  options,
  show,
  className,
}: {
  readonly form: KeepForm
  readonly options: KeepOptions
  readonly show: (card: HTMLElement) => void
  readonly className: string
}) {
  const id = useId()
  const { kinds, memory, decision, replaces } = options
  const { kind } = form
  const [explains, setExplains] = useState(form.why !== "")
  const card = useRef<HTMLElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const reveal = useEffectEvent(show)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (card.current !== null) reveal(card.current)
    })
    const text = field.current
    text?.focus({ preventScroll: true })
    text?.setSelectionRange(text.value.length, text.value.length)
    return () => cancelAnimationFrame(frame)
  }, [])
  const leave = () => (form.suggested ? void form.dismiss() : options.onDone())
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      options.onDone()
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      if (!form.pending) void form.keep()
    }
  }
  const whyLabel = kind === "bookmark" ? "Note" : "Why"
  const changing = (memory !== undefined && !form.suggested) || decision !== undefined
  return (
    <section
      ref={card}
      aria-label="Keep this"
      onKeyDown={onKeyDown}
      className={cn("flex scroll-mt-16 scroll-mb-(--dock,1rem) flex-col text-left", className)}
    >
      {kinds.length > 1 && (
        <Pills
          label="Keep it as"
          className="p-2 pb-0"
          value={kind}
          onChange={form.setKind}
          options={kinds.map((value) => ({
            value,
            label: KEEP_LABELS[value],
            icon: KEEP_ICONS[value],
          }))}
        />
      )}
      <div className="flex min-w-0 flex-col gap-2 px-4 pt-3 pb-3.5">
        {replaces !== undefined && (
          <p className="text-2sm text-muted-foreground">
            Replaces <span className="text-foreground">{replaces.title}</span>
          </p>
        )}
        <textarea
          ref={field}
          rows={1}
          aria-label={KEEP_LABELS[kind]}
          value={form.text}
          maxLength={KEEP_LIMITS[kind]}
          placeholder={PLACEHOLDER[kind]}
          onChange={(event) => form.setText(event.target.value)}
          className={cn(FIELD, "max-h-60 text-sm leading-6 font-medium")}
        />
        {explains ? (
          <textarea
            rows={1}
            aria-label={whyLabel}
            autoFocus={form.why === ""}
            value={form.why}
            maxLength={kind === "bookmark" ? 2_000 : MAX_RATIONALE_LENGTH}
            placeholder={kind === "bookmark" ? "A note for later" : "Why it is so"}
            onChange={(event) => form.setWhy(event.target.value)}
            className={cn(FIELD, "max-h-48 text-2sm leading-5 text-muted-foreground")}
          />
        ) : (
          <Button
            size="xs"
            variant="muted"
            className="-ml-1.5 w-fit"
            onClick={() => setExplains(true)}
          >
            <Plus />
            {kind === "bookmark" ? "Add a note" : "Say why"}
          </Button>
        )}
        <Rivals form={form} />
        <div className="pt-1 text-2sm leading-6 text-muted-foreground">
          {kind === "rule" ? (
            <RuleReach form={form} fixed={memory !== undefined} />
          ) : kind === "decision" ? (
            <DecisionReach form={form} projectId={options.request.projectId} id={id} />
          ) : (
            <p>Only for you, in your bookmarks.</p>
          )}
        </div>
      </div>
      {form.error !== undefined && <InlineError className="px-4 pb-2">{form.error}</InlineError>}
      <div className="flex items-center gap-1.5 p-2 pt-0">
        <Button
          size="sm"
          variant="muted"
          className="ml-auto"
          disabled={form.pending}
          onClick={leave}
        >
          {form.suggested ? "Dismiss" : "Cancel"}
        </Button>
        <Button size="sm" disabled={form.pending} onClick={() => void form.keep()}>
          {changing ? "Save" : "Keep"}
        </Button>
      </div>
    </section>
  )
}

function RuleReach({ form, fixed }: { readonly form: KeepForm; readonly fixed: boolean }) {
  const projects = useAtomValue(projectsAtom)
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const scopes = [
    ...list.map((project) => ({ value: project.id as string, label: project.name })),
    { value: EVERY_PROJECT, label: "every project" },
  ]
  return (
    <p>
      A{" "}
      <InlineChoice
        label="Kind"
        value={form.category}
        options={CATEGORIES}
        onChange={form.setCategory}
      />{" "}
      for{" "}
      <InlineMenu label="Agents" text={agentsLabel(form.agents, PROVIDER_IDS)}>
        {PROVIDER_IDS.map((provider) => (
          <DropdownMenuCheckboxItem
            key={provider}
            checked={form.agents.has(provider)}
            onCheckedChange={() => form.toggleAgent(provider)}
            onSelect={(event) => event.preventDefault()}
          >
            {PROVIDER_NAMES[provider]}
          </DropdownMenuCheckboxItem>
        ))}
      </InlineMenu>{" "}
      in new threads of{" "}
      {fixed ? (
        <span className="text-foreground">
          {scopes.find((each) => each.value === form.scope)?.label ?? "this project"}
        </span>
      ) : (
        <InlineChoice
          label="Project"
          value={form.scope}
          options={scopes}
          onChange={form.setScope}
        />
      )}
    </p>
  )
}

function DecisionReach({
  form,
  projectId,
  id,
}: {
  readonly form: KeepForm
  readonly projectId: string | null
  readonly id: string
}) {
  const projects = useAtomValue(projectsAtom)
  const name = AsyncResult.isSuccess(projects)
    ? projects.value.find((project) => project.id === projectId)?.name
    : undefined
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
      <span className="flex items-center gap-1.5">
        Decided
        <input
          type="date"
          aria-label="Decided on"
          value={form.day}
          onChange={(event) => form.setDay(event.target.value)}
          onClick={(event) => event.currentTarget.showPicker()}
          className="w-21 cursor-pointer rounded-sm bg-transparent text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-calendar-picker-indicator]:hidden"
        />
        {name !== undefined && !isNoProject(projectId ?? "") && (
          <>
            for <span className="text-foreground">{name}</span>
          </>
        )}
      </span>
      {form.told ? (
        <span>New threads are told</span>
      ) : (
        <label htmlFor={`${id}-tell`} className="flex cursor-pointer items-center gap-2">
          <Switch id={`${id}-tell`} checked={form.tells} onCheckedChange={form.setTells} />
          Tell new threads too
        </label>
      )}
    </div>
  )
}

function Rivals({ form }: { readonly form: KeepForm }) {
  if (form.rivals.length === 0) return null
  return (
    <ul aria-label="Similar entries" className="flex flex-col gap-1.5">
      {form.rivals.map(({ kind, memory }) => {
        const replaced = form.replaced === memory.id
        return (
          <li key={memory.id} className="flex items-start gap-2 text-2sm">
            <p className="min-w-0 flex-1 wrap-anywhere">
              <span className="text-warning">
                {kind === "contradiction" ? "Goes against" : "Already kept"}:
              </span>{" "}
              <span className={cn(replaced && "text-muted-foreground line-through")}>
                {memory.statement}
              </span>
            </p>
            <Button
              size="xs"
              variant="outline"
              aria-pressed={replaced}
              onClick={() => form.setReplaced(replaced ? undefined : memory.id)}
            >
              {replaced ? "Keep both" : "Replace it"}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
