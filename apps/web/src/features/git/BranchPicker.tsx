import { useAtomValue } from "@effect/atom-react"
import type { Branch, Project } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Cloud, GitBranch } from "lucide-react"
import { useState } from "react"
import { cn } from "cn"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import {
  MENU_FOOTER,
  MENU_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { InputGroupButton } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { ComposerMenuAnchor } from "@/features/chat/ComposerMenuAnchor"
import { COMPOSER_MENU_GAP } from "@/features/chat/composerMenu"
import { describeCause } from "@/lib/errors"
import { formatTimeAgo, useNow } from "@/lib/elapsed"
import { branchesAtom } from "./atoms.ts"

const byRecentCommit = (a: Branch, b: Branch) =>
  (Date.parse(b.committedAt) || 0) - (Date.parse(a.committedAt) || 0)

const PLACES = [
  { value: "all", label: "All" },
  { value: "local", label: "Local" },
  { value: "remote", label: "Remote" },
] as const

type Place = (typeof PLACES)[number]["value"]

export function BranchPicker({
  project,
  value,
  onChange,
  disabled = false,
}: {
  readonly project: Project
  readonly value: string
  readonly onChange: (name: string) => void
  readonly disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<Place>("all")
  const branches = useAtomValue(branchesAtom(project.id))
  const now = useNow(60_000)

  const all = AsyncResult.isSuccess(branches) ? branches.value : []
  const local = all.filter((branch) => !branch.isRemote).toSorted(byRecentCommit)
  const remote = all.filter((branch) => branch.isRemote).toSorted(byRecentCommit)

  const choose = (name: string) => {
    onChange(name)
    setOpen(false)
  }

  const rows = (list: ReadonlyArray<Branch>) =>
    list.map((branch) => (
      <BranchRow
        key={branch.name}
        branch={branch}
        selected={branch.name === value}
        now={now}
        onSelect={() => choose(branch.name)}
      />
    ))

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setPlace("all")
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        <InputGroupButton
          variant="muted"
          size="sm"
          className="max-w-52 min-w-0 shrink-[9]"
          aria-label={`Work on branch ${value}`}
        >
          <GitBranch />
          <span className="truncate font-mono text-xs">{value}</span>
        </InputGroupButton>
      </PopoverTrigger>
      <ComposerMenuAnchor />
      <PopoverContent
        side="top"
        align="start"
        sideOffset={COMPOSER_MENU_GAP}
        avoidCollisions={false}
        collisionPadding={8}
        aria-label="Choose a branch"
        className={cn(
          "w-110 max-w-[min(calc(100vw-1rem),var(--radix-popover-content-available-width))]",
          MENU_SURFACE,
        )}
      >
        <Command defaultValue={value}>
          <CommandInput placeholder="Choose a branch" />
          <CommandList
            well={false}
            className="px-0 max-h-[min(20rem,calc(var(--radix-popover-content-available-height)-6rem))]"
          >
            {AsyncResult.isSuccess(branches) ? (
              <>
                <CommandEmpty>No branch matches.</CommandEmpty>
                {place !== "remote" && local.length > 0 && (
                  <CommandGroup heading="Local">{rows(local)}</CommandGroup>
                )}
                {place !== "local" && remote.length > 0 && (
                  <CommandGroup heading="Remote">{rows(remote)}</CommandGroup>
                )}
              </>
            ) : AsyncResult.isFailure(branches) ? (
              <InlineError className="px-2.5 py-2 text-2sm">
                {describeCause(branches.cause)}
              </InlineError>
            ) : (
              <div className="flex flex-col gap-1" aria-label="Loading branches">
                {[0, 1, 2].map((key) => (
                  <Skeleton key={key} className="h-11 w-full rounded-xl" />
                ))}
              </div>
            )}
          </CommandList>
          <Pills
            label="Show"
            options={PLACES}
            value={place}
            onChange={setPlace}
            className={MENU_FOOTER}
          />
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function BranchRow({
  branch,
  selected,
  now,
  onSelect,
}: {
  readonly branch: Branch
  readonly selected: boolean
  readonly now: number
  readonly onSelect: () => void
}) {
  const Icon = branch.isRemote ? Cloud : GitBranch
  const tracked = branch.ahead > 0 || branch.behind > 0
  const ago = formatTimeAgo(branch.committedAt, now)
  const from = [branch.author, ago].filter((part) => part !== "").join(", ")
  return (
    <CommandItem
      value={branch.name}
      keywords={[branch.author, branch.subject, branch.commit]}
      onSelect={onSelect}
      data-checked={selected}
      className="items-start [&>svg]:mt-0.5"
    >
      <Icon className="text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-mono text-2sm" title={branch.name}>
            {branch.name}
          </span>
          {branch.isCurrent && (
            <span className="shrink-0 text-xs text-muted-foreground">checked out</span>
          )}
          {tracked && (
            <span
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
              title={`${branch.behind} behind, ${branch.ahead} ahead of ${branch.upstream ?? "its upstream"}`}
            >
              {branch.behind}↓ {branch.ahead}↑
            </span>
          )}
        </span>
        <span
          className="truncate text-xs text-muted-foreground"
          title={`${branch.commit} ${branch.subject}`}
        >
          {branch.subject}
        </span>
      </span>
      <time
        dateTime={branch.committedAt}
        className="max-w-32 shrink-0 truncate text-xs leading-5 text-muted-foreground"
      >
        {from}
      </time>
    </CommandItem>
  )
}
