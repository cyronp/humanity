import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, Session, Skill } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { GitBranch, Sparkles } from "lucide-react"
import type { ReactNode } from "react"
import { extensionsAtom } from "@/features/extensions/atoms"
import { branchesAtom } from "@/features/git/atoms"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { forgeItemUrl, parseForgeLink } from "./chatLinks.ts"
import { useChatThread } from "./chatThread.ts"
import { FileReference } from "./FileReference.tsx"
import { ForgeAnchor } from "./ForgeAnchor.tsx"
import { INLINE_ICON, InlineAction, Lead } from "./InlineAction.tsx"
import { LinkHover } from "./LinkHover.tsx"
import { forgeHomeAtom } from "./richAtoms.ts"
import { isColor, type RichToken } from "./richText.ts"

export function ColorReference({
  color,
  children = color,
}: {
  readonly color: string
  readonly children?: ReactNode
}) {
  if (!isColor(color) || !CSS.supports("color", color)) return children
  return (
    <span className="whitespace-nowrap">
      <span
        aria-hidden
        style={{ backgroundColor: color }}
        className="mr-1 inline-block size-[0.8em] rounded-[0.2em] align-[-0.05em] ring-1 ring-foreground/20 ring-inset"
      />
      {children}
    </span>
  )
}

const NO_SKILLS: ReadonlyArray<Skill> = []

export const useSkills = (projectId: ProjectId | undefined): ReadonlyArray<Skill> => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  return projectId !== undefined && AsyncResult.isSuccess(result) ? result.value.skills : NO_SKILLS
}

function SkillReference({ session, text }: { readonly session: Session; readonly text: string }) {
  const bare = text.startsWith("$") ? text.slice(1) : undefined
  const skill = useSkills(session.projectId).find(
    ({ invocation, name }) => invocation === text || (bare !== undefined && name === bare),
  )
  if (skill === undefined) return text
  return (
    <LinkHover
      card={
        <>
          <p className="text-2sm font-medium">{skill.name}</p>
          <p className="line-clamp-6 wrap-anywhere text-muted-foreground">{skill.description}</p>
        </>
      }
    >
      <span className="rounded-md whitespace-nowrap bg-foreground/8 px-1.5 py-px font-medium">
        <Lead>
          <Sparkles className={cn(INLINE_ICON, "text-muted-foreground")} />
        </Lead>
        {text}
      </span>
    </LinkHover>
  )
}

export function BranchReference({
  session,
  name,
  otherwise,
}: {
  readonly session: Session
  readonly name: string
  readonly otherwise: ReactNode
}) {
  const result = useAtomValue(branchesAtom(session.projectId))
  const known =
    session.branch === name ||
    (AsyncResult.isSuccess(result) && result.value.some((branch) => branch.name === name))
  if (!known) return otherwise
  return (
    <InlineAction
      title="Open Git"
      onPress={() => requestGitView(session.id, "changes")}
      className="wrap-anywhere"
    >
      <Lead>
        <GitBranch className={cn(INLINE_ICON, "text-muted-foreground")} />
      </Lead>
      <span className="font-mono text-[0.9em]">{name}</span>
    </InlineAction>
  )
}

function ItemReference({
  session,
  item,
}: {
  readonly session: Session
  readonly item: Extract<RichToken, { kind: "item" }>
}) {
  const result = useAtomValue(forgeHomeAtom(session.projectId))
  const home = AsyncResult.isSuccess(result) ? result.value : null
  const href = home === null ? undefined : forgeItemUrl(home, item.symbol, item.number, item.repo)
  const forge = href === undefined ? undefined : parseForgeLink(href)
  if (href === undefined || forge === undefined) return item.text
  return (
    <ForgeAnchor forge={forge} href={href}>
      {item.text}
    </ForgeAnchor>
  )
}

export function Reference({ token }: { readonly token: RichToken }) {
  const session = useChatThread()
  if (token.kind === "color") return <ColorReference color={token.text} />
  if (session === null) return token.text
  switch (token.kind) {
    case "item":
      return <ItemReference session={session} item={token} />
    case "skill":
      return <SkillReference session={session} text={token.text} />
    case "file":
      return (
        <FileReference session={session} path={token.path} line={token.line}>
          {token.text}
        </FileReference>
      )
    case "name":
      return (
        <BranchReference
          session={session}
          name={token.text}
          otherwise={
            <FileReference session={session} path={token.text} line={null}>
              {token.text}
            </FileReference>
          }
        />
      )
    default:
      return token.text
  }
}
