import { useAtomValue } from "@effect/atom-react"
import { type ForgeLookup, parseThreadHref } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Globe } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { requestPreview } from "@/features/browser/browser"
import { usePaneOwner } from "@/features/layout/pane"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { ThreadHoverCard } from "@/features/session/ThreadHoverCard"
import { useMentionedThread } from "@/features/session/ThreadMention"
import { STATUS_TONE, TONE_TEXT } from "@/features/session/statusTone"
import { THREAD_STATE } from "@/features/session/ThreadStatus"
import { type ForgeLink, forgeLookupOf, parseForgeLink, wholeLocalUrl } from "./chatLinks.ts"
import { CardChecks, CardState, ForgeDetails } from "./ForgeCard.tsx"
import { ForgeMark } from "./ForgeAnchor.tsx"
import { modified } from "./InlineAction.tsx"
import { LinkHover } from "./LinkHover.tsx"
import { forgeCardAtom } from "./richAtoms.ts"
import { SiteIcon } from "./SiteIcon.tsx"
import { siteLink } from "./sites.ts"

const CARD =
  "my-1 flex w-104 max-w-full items-center gap-2.5 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-left text-xs leading-normal no-underline outline-hidden transition-colors hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring"

function Face({
  icon,
  title,
  detail,
  aside,
}: {
  readonly icon: ReactNode
  readonly title: ReactNode
  readonly detail: ReactNode
  readonly aside?: ReactNode
}) {
  return (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-2sm font-medium text-foreground">{title}</span>
        <span className="flex justify-between gap-3 text-muted-foreground">
          <span className="min-w-0 truncate">{detail}</span>
          {aside}
        </span>
      </span>
    </>
  )
}

function OutsideCard({ className, ...props }: ComponentProps<"a">) {
  return <a target="_blank" rel="noreferrer" className={cn(CARD, className)} {...props} />
}

const withoutProtocol = (href: string) => href.replace(/^https?:\/\//i, "").replace(/\/$/, "")

export function LinkCard({ href }: { readonly href: string }) {
  const thread = parseThreadHref(href)
  if (thread !== undefined) return <ThreadLinkCard {...thread} href={href} />
  const local = wholeLocalUrl(href)
  if (local !== undefined) return <LocalCard url={local} />
  const forge = parseForgeLink(href)
  if (forge !== undefined) {
    const lookup = forgeLookupOf(forge)
    return lookup === undefined ? (
      <ForgeAddressCard forge={forge} href={href} />
    ) : (
      <ForgeItemCard lookup={lookup} forge={forge} href={href} />
    )
  }
  return <SiteCard href={href} />
}

function ForgeAddressCard({ forge, href }: { readonly forge: ForgeLink; readonly href: string }) {
  return (
    <OutsideCard href={href}>
      <Face
        icon={<ForgeMark forge={forge.forge} className="size-5" />}
        title={forge.detail ?? forge.label}
        detail={forge.detail === null ? withoutProtocol(href) : forge.repo}
      />
    </OutsideCard>
  )
}

function ForgeItemCard({
  lookup,
  forge,
  href,
}: {
  readonly lookup: ForgeLookup
  readonly forge: ForgeLink
  readonly href: string
}) {
  const result = useAtomValue(forgeCardAtom(lookup))
  if (!AsyncResult.isSuccess(result)) return <ForgeAddressCard forge={forge} href={href} />
  const card = result.value
  return (
    <LinkHover card={<ForgeDetails forge={forge} href={href} />}>
      <OutsideCard href={href}>
        {card.kind === "repo" ? (
          <Face
            icon={<ForgeMark forge={forge.forge} className="size-5" />}
            title={forge.repo}
            detail={card.title === "" ? withoutProtocol(href) : card.title}
          />
        ) : (
          <Face
            icon={<ForgeMark forge={forge.forge} className="size-5" />}
            title={card.title}
            detail={forge.label}
            aside={
              <span className="flex shrink-0 items-center gap-2.5">
                <CardChecks ci={card.ci} />
                <CardState card={card} />
              </span>
            }
          />
        )}
      </OutsideCard>
    </LinkHover>
  )
}

function ThreadLinkCard({
  projectId,
  sessionId,
  href,
}: ReturnType<typeof parseThreadHref> & {} & { readonly href: string }) {
  const { session, project } = useMentionedThread(projectId, sessionId)
  const state = session === undefined ? undefined : THREAD_STATE[session.status]
  const tone = session === undefined ? undefined : STATUS_TONE[session.status]
  const anchor = (
    <ThreadAnchor thread={{ projectId, id: sessionId }} className={CARD}>
      <Face
        icon={
          <ProjectIcon project={{ id: projectId, name: project?.name ?? "" }} className="size-5" />
        }
        title={session?.title ?? href}
        detail={project?.name ?? "Thread"}
        aside={
          state !== undefined && (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 font-medium",
                tone !== undefined && TONE_TEXT[tone],
              )}
            >
              <state.icon className="size-3.5" aria-hidden />
              {state.label}
            </span>
          )
        }
      />
    </ThreadAnchor>
  )
  if (session === undefined || project === undefined) return anchor
  return (
    <LinkHover card={<ThreadHoverCard session={session} project={project} />}>{anchor}</LinkHover>
  )
}

function LocalCard({ url }: { readonly url: string }) {
  const owner = usePaneOwner()
  return (
    <OutsideCard
      href={url}
      onClick={(event) => {
        if (modified(event)) return
        if (requestPreview(owner, url, { explicit: true })) event.preventDefault()
      }}
    >
      <Face
        icon={<Globe className="size-5 text-muted-foreground" aria-hidden />}
        title={withoutProtocol(url)}
        detail="Open in the Browser"
      />
    </OutsideCard>
  )
}

function SiteCard({ href }: { readonly href: string }) {
  const site = siteLink(href)
  if (site === undefined) return href
  return (
    <OutsideCard href={href} title={href}>
      <Face
        icon={
          site.icon === undefined ? (
            <Globe className="size-5 text-muted-foreground" aria-hidden />
          ) : (
            <SiteIcon icon={site.icon} className="size-5" />
          )
        }
        title={site.label}
        detail={site.icon === undefined ? site.host : `${site.name} · ${site.host}`}
      />
    </OutsideCard>
  )
}
