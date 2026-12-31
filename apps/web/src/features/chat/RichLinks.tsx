import { useAtomValue } from "@effect/atom-react"
import { parseThreadHref, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { GitCommitHorizontal, Globe, Image, ImageOff } from "lucide-react"
import { type ComponentProps, createContext, type ReactNode, useContext, useMemo } from "react"
import { defaultComponents } from "streamdown"
import { sessionCommitsAtom } from "@/features/session/atoms"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { ThreadMention } from "@/features/session/ThreadMention"
import { ChatImageCard, LocalChatImage } from "./ChatImage.tsx"
import {
  fileLinkTarget,
  findCommit,
  looksLikeCommit,
  onKnownForge,
  parseFileReference,
  parseForgeLink,
  parseLinkedFile,
  parseLocalImage,
  parseScreenshotPath,
  remoteImageAddress,
  showsItsAddress,
  wholeLocalUrl,
} from "./chatLinks.ts"
import { ChatThread, OwnWords, StillWriting, useChatThread } from "./chatThread.ts"
import { FileReference, useFileIndex } from "./FileReference.tsx"
import { ForgeAnchor } from "./ForgeAnchor.tsx"
import { ImageLightboxProvider, useGalleryImage } from "./ImageLightbox.tsx"
import { localImage } from "./imageGallery.ts"
import { screenshotAtom } from "./imageSource.ts"
import {
  CHIP,
  FILE_CHIP,
  INLINE_ICON,
  InlineAction,
  Lead,
  modified,
  modifierKey,
  textOf,
} from "./InlineAction.tsx"
import { ImagePreview } from "./ImagePreview.tsx"
import { LinkCard } from "./LinkCard.tsx"
import { LinkHover } from "./LinkHover.tsx"
import { LocalAddress } from "./LocalAddress.tsx"
import { BranchReference, ColorReference, Reference } from "./References.tsx"
import { isColor, loneAddress, referenceOf, richReference } from "./richText.ts"
import { SiteIcon } from "./SiteIcon.tsx"
import { siteLink } from "./sites.ts"

export function ChatThreadProvider({
  session,
  children,
}: {
  readonly session: Session
  readonly children: ReactNode
}) {
  return (
    <ChatThread.Provider value={session}>
      <ImageLightboxProvider>{children}</ImageLightboxProvider>
    </ChatThread.Provider>
  )
}

const DefaultLink = defaultComponents.a
const DefaultCode = defaultComponents.code
const DefaultImage = defaultComponents.img

const InsideLink = createContext(false)

type LinkProps = ComponentProps<typeof DefaultLink>
type CodeProps = ComponentProps<typeof DefaultCode>
type ImageProps = ComponentProps<typeof DefaultImage>

const hostOf = (url: string): string => new URL(url).hostname

export function MarkdownImage(props: ImageProps) {
  const linked = useContext(InsideLink)
  const session = useChatThread()
  const src = typeof props.src === "string" ? props.src : undefined
  if (src === undefined) return <DefaultImage {...props} />
  const fileTarget = fileLinkTarget(src)
  if (fileTarget !== undefined) {
    if (session === null) {
      const label = props.alt || fileTarget
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
          <ImageOff className="size-3.5 shrink-0" aria-hidden />
          {label}
        </span>
      )
    }
    return (
      <SessionMarkdownImage
        session={session}
        target={fileTarget}
        alt={props.alt ?? ""}
        insideLink={linked}
      />
    )
  }
  const address = remoteImageAddress(src)
  if (address !== undefined) {
    const name = props.alt === undefined || props.alt === "" ? address : props.alt
    return linked ? name : <DefaultLink href={address}>{name}</DefaultLink>
  }
  if (src.startsWith("data:image/")) {
    const alt = props.alt ?? ""
    return (
      <ChatImageCard
        image={{
          source: { _tag: "data", src },
          alt: alt || "Image",
          downloadName: alt ? `${alt.replace(/[^\w.-]+/g, "-")}.png` : "image.png",
          sessionId: session?.id ?? "",
        }}
        insideLink={linked}
      />
    )
  }
  return <DefaultImage {...props} />
}

function SessionMarkdownImage({
  session,
  target,
  alt,
  insideLink,
}: {
  readonly session: Session
  readonly target: string
  readonly alt: string
  readonly insideLink: boolean
}) {
  const index = useFileIndex(session)
  const source = useMemo(
    () => parseLocalImage(target, session.id, session.worktreePath, index),
    [index, session.id, session.worktreePath, target],
  )
  if (source === undefined) {
    const label = alt.trim() || target
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
        <ImageOff className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">Image unavailable · {label}</span>
      </span>
    )
  }
  return (
    <LocalChatImage
      sessionId={session.id}
      source={source}
      alt={alt}
      size="markdown"
      insideLink={insideLink}
    />
  )
}

export function MarkdownLink(props: LinkProps) {
  return (
    <InsideLink.Provider value={true}>
      <RichLink {...props} />
    </InsideLink.Provider>
  )
}

function RichLink(props: LinkProps) {
  const own = useContext(OwnWords)
  const writing = useContext(StillWriting)
  const href = typeof props.href === "string" ? props.href : undefined
  if (href === undefined) return <DefaultLink {...props} />
  const reference = richReference(href)
  if (reference !== undefined) return <NamedReference text={reference} />
  const lone = loneAddress(href)
  if (lone !== undefined) {
    if (!writing) return <LinkCard href={lone} />
    return <RichLink {...props} href={lone} />
  }
  const thread = parseThreadHref(href)
  if (thread !== undefined) return <ThreadMention {...thread}>{props.children}</ThreadMention>
  const file = fileLinkTarget(href)
  if (file !== undefined) return <FileLink target={file}>{props.children}</FileLink>
  const local = wholeLocalUrl(href)
  if (local !== undefined) return <LocalAddress url={local}>{props.children}</LocalAddress>
  const bare = showsItsAddress(textOf(props.children), href)
  const forge = parseForgeLink(href)
  if (forge !== undefined && (own || bare || onKnownForge(forge)))
    return (
      <ForgeAnchor forge={forge} href={href}>
        {bare && forge.kind !== "other" ? forge.label : props.children}
      </ForgeAnchor>
    )
  return <SiteAnchor href={href} bare={bare} link={props} trusted={own || bare} />
}

function SiteAnchor({
  href,
  bare,
  link,
  trusted,
}: {
  readonly href: string
  readonly bare: boolean
  readonly link: LinkProps
  readonly trusted: boolean
}) {
  const site = siteLink(href)
  if (site === undefined) return <DefaultLink {...link} />
  const label = (
    <>
      {(site.icon !== undefined || bare) && (
        <Lead>
          {site.icon === undefined ? (
            <Globe className={cn(INLINE_ICON, "size-[1em]")} />
          ) : (
            <SiteIcon icon={site.icon} className={INLINE_ICON} />
          )}
        </Lead>
      )}
      {bare ? site.label : link.children}
    </>
  )
  if (!trusted)
    return (
      <DefaultLink {...link} className={cn(CHIP, "no-underline")}>
        {label}
      </DefaultLink>
    )
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={href}
      className={cn(CHIP, "wrap-anywhere")}
    >
      {label}
    </a>
  )
}

export function SentLink({ href, text }: { readonly href: string; readonly text: string }) {
  return (
    <InsideLink.Provider value={true}>
      <RichLink href={href}>{text}</RichLink>
    </InsideLink.Provider>
  )
}

function NamedReference({ text }: { readonly text: string }) {
  const token = referenceOf(text)
  if (token === undefined) return text
  if (token.kind === "link") return <RichLink href={token.href}>{token.text}</RichLink>
  return <Reference token={token} />
}

export function MarkdownInlineCode(props: CodeProps) {
  return <CodeReference text={textOf(props.children)} plain={<DefaultCode {...props} />} />
}

export function CodeReference({
  text,
  plain,
}: {
  readonly text: string
  readonly plain: ReactNode
}) {
  const session = useChatThread()
  const local = wholeLocalUrl(text)
  if (local !== undefined)
    return (
      <LocalAddress url={local} code>
        {text}
      </LocalAddress>
    )
  if (isColor(text)) return <ColorReference color={text}>{plain}</ColorReference>
  if (session === null) return plain
  if (looksLikeCommit(text))
    return <CommitReference session={session} text={text} otherwise={plain} />
  const reference = parseFileReference(text)
  const file =
    reference === undefined ? (
      plain
    ) : (
      <FileReference session={session} path={reference.path} line={reference.line}>
        {plain}
      </FileReference>
    )
  if (/\s/.test(text) || text.includes(":")) return file
  return <BranchReference session={session} name={text} otherwise={file} />
}

function ScreenshotLink({
  sessionId,
  name,
  children,
}: {
  readonly sessionId: string
  readonly name: string
  readonly children: ReactNode
}) {
  const result = useAtomValue(screenshotAtom(`${sessionId}/${name}`))
  const label = textOf(children)
  const image = useMemo(
    () => localImage(sessionId, { _tag: "screenshot", name, displayPath: name }, label),
    [label, name, sessionId],
  )
  const { ref, open } = useGalleryImage(image)
  if (!AsyncResult.isSuccess(result) || open === undefined) return <span>{children}</span>
  return (
    <LinkHover card={<ImagePreview image={image} />}>
      <InlineAction ref={ref} onPress={open} className={cn(FILE_CHIP, "wrap-anywhere")}>
        <Image className="size-[0.95em] shrink-0" aria-hidden />
        <span>{children}</span>
      </InlineAction>
    </LinkHover>
  )
}

function FileLink({ target, children }: { readonly target: string; readonly children: ReactNode }) {
  const session = useChatThread()
  const fallback = <span>{children}</span>
  if (session === null) return fallback
  const screenshot = parseScreenshotPath(target, session.id)
  if (screenshot !== undefined) {
    return (
      <ScreenshotLink sessionId={session.id} name={screenshot}>
        {children}
      </ScreenshotLink>
    )
  }
  const reference = parseLinkedFile(target)
  if (reference === undefined) return fallback
  return (
    <FileReference
      session={session}
      path={reference.path}
      line={reference.line}
      linkText={children}
      allowUnlisted
    >
      {fallback}
    </FileReference>
  )
}

function CommitReference({
  session,
  text,
  otherwise,
}: {
  readonly session: Session
  readonly text: string
  readonly otherwise: ReactNode
}) {
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  const commit = AsyncResult.isSuccess(commits)
    ? findCommit(commits.value.commits, text)
    : undefined
  if (commit === undefined) return otherwise
  const pushed = commit.pushed && commit.url !== null
  const title = pushed
    ? `${commit.subject} · ${modifierKey()} for ${hostOf(commit.url)}`
    : `${commit.subject} · Not pushed yet`
  const label = (
    <>
      <Lead>
        <GitCommitHorizontal className={cn(INLINE_ICON, "text-muted-foreground")} />
      </Lead>
      <span className="font-mono text-[0.9em]">{text}</span>
    </>
  )
  return pushed ? (
    <a
      href={commit.url ?? undefined}
      target="_blank"
      rel="noreferrer"
      title={title}
      onClick={(event) => {
        if (modified(event)) return
        if (requestGitView(session.id, "commits")) event.preventDefault()
      }}
      className={CHIP}
    >
      {label}
    </a>
  ) : (
    <InlineAction title={title} onPress={() => requestGitView(session.id, "commits")}>
      {label}
    </InlineAction>
  )
}
