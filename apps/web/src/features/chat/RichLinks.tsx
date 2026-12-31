import { useAtomValue } from "@effect/atom-react"
import { forgeTerms, parseThreadHref, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { GitCommitHorizontal, Globe, Image, ImageOff } from "lucide-react"
import {
  type ComponentProps,
  createContext,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useMemo,
} from "react"
import { defaultComponents } from "streamdown"
import { requestPreview } from "@/features/browser/browser"
import { fileListAtom } from "@/features/files/atoms"
import { requestOpenFile } from "@/features/files/openRequest"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
import {
  feedKey,
  publicationAtom,
  pullRequestFeedAtom,
  sessionCommitsAtom,
} from "@/features/session/atoms"
import { usePaneOwner } from "@/features/layout/pane"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { PULL_REQUEST_STATE } from "@/features/session/panel/PullRequestHeading"
import { ThreadMention } from "@/features/session/ThreadMention"
import { isMac } from "@/lib/shortcuts"
import { ChatImageCard, LocalChatImage, screenshotAtom } from "./ChatImage.tsx"
import { FileTypeIcon } from "./FileTypeIcon.tsx"
import { ImageLightboxProvider, useOpenImageLightbox } from "./ImageLightbox.tsx"
import {
  type FileIndex,
  fileLinkTarget,
  findCommit,
  type ForgeLink,
  indexFiles,
  looksLikeCommit,
  parseFileReference,
  parseForgeLink,
  parseLinkedFile,
  parseLocalImage,
  parseScreenshotPath,
  remoteImageAddress,
  resolveFile,
  resolveWorkspacePath,
  sameForgeItem,
  showsItsAddress,
  wholeLocalUrl,
} from "./chatLinks.ts"

const ChatThread = createContext<Session | null>(null)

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

const INLINE_ICON = "mr-1 inline size-[1.1em] align-[-0.15em]"
const CHIP =
  "rounded-sm font-medium text-file-ref decoration-current/60 underline-offset-2 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ readonly children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

const modified = (event: MouseEvent) => event.ctrlKey || event.metaKey || event.shiftKey
const hostOf = (url: string): string => new URL(url).hostname

const modifierKey = () => (isMac() ? "⌘-click" : "Ctrl+click")

function InlineAction({
  title,
  onPress,
  className,
  children,
}: {
  readonly title: string
  readonly onPress: () => void
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <span
      role="button"
      tabIndex={0}
      title={title}
      onClick={() => {
        if (getSelection()?.isCollapsed !== false) onPress()
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter") onPress()
        if (event.key === " ") event.preventDefault()
      }}
      onKeyUp={(event: KeyboardEvent) => {
        if (event.key === " ") onPress()
      }}
      className={cn(CHIP, "cursor-pointer", className)}
    >
      {children}
    </span>
  )
}

const FILE_CHIP =
  "inline-flex items-center gap-1 rounded-md border border-border/75 bg-muted/45 px-1.5 py-px align-baseline font-medium text-file-ref outline-hidden transition-colors hover:border-border hover:bg-muted/85 focus-visible:ring-2 focus-visible:ring-ring"

export function MarkdownImage(props: ImageProps) {
  const linked = useContext(InsideLink)
  const session = useContext(ChatThread)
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
        src={src}
        alt={alt || "Image"}
        downloadName={alt ? `${alt.replace(/[^\w.-]+/g, "-")}.png` : "image.png"}
        size="markdown"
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
  const listing = useAtomValue(fileListAtom(session.id))
  const files = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  const source = useMemo(
    () =>
      parseLocalImage(
        target,
        session.id,
        session.worktreePath,
        files === undefined ? undefined : indexOf(files),
      ),
    [files, session.id, session.worktreePath, target],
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
  const href = typeof props.href === "string" ? props.href : undefined
  if (href === undefined) return <DefaultLink {...props} />
  const thread = parseThreadHref(href)
  if (thread !== undefined) return <ThreadMention {...thread}>{props.children}</ThreadMention>
  const file = fileLinkTarget(href)
  if (file !== undefined) return <FileLink target={file}>{props.children}</FileLink>
  const local = wholeLocalUrl(href)
  if (local !== undefined) return <LocalAddress url={local} link={props} />
  const forge = parseForgeLink(href)
  if (forge !== undefined) return <ForgeAnchor forge={forge} link={props} href={href} />
  return <DefaultLink {...props} />
}

export function MarkdownInlineCode(props: CodeProps) {
  const text = textOf(props.children)
  const local = wholeLocalUrl(text)
  if (local !== undefined) return <LocalAddress url={local} code={props} />
  return <CodeReference text={text} code={props} />
}

function CodeReference({ text, code }: { readonly text: string; readonly code: CodeProps }) {
  const session = useContext(ChatThread)
  const plain = <DefaultCode {...code} />
  if (session === null) return plain
  if (looksLikeCommit(text)) return <CommitReference session={session} text={text} code={code} />
  const reference = parseFileReference(text)
  if (reference === undefined) return plain
  return (
    <FileReference session={session} path={reference.path} line={reference.line}>
      {plain}
    </FileReference>
  )
}

export const useChatThread = (): Session | null => useContext(ChatThread)

export const useResolvedFile = (session: Session, path: string): string | undefined => {
  const listing = useAtomValue(fileListAtom(session.id))
  const files = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  return useMemo(
    () =>
      files === undefined ? undefined : resolveFile(path, indexOf(files), session.worktreePath),
    [files, path, session.worktreePath],
  )
}

const indexes = new WeakMap<ReadonlyArray<string>, FileIndex>()

const indexOf = (files: ReadonlyArray<string>): FileIndex => {
  const known = indexes.get(files)
  if (known !== undefined) return known
  const index = indexFiles(files)
  indexes.set(files, index)
  return index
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
  const openLightbox = useOpenImageLightbox()
  const result = useAtomValue(screenshotAtom(`${sessionId}/${name}`))
  const label = textOf(children).trim() || name
  if (!AsyncResult.isSuccess(result) || openLightbox === null) return <span>{children}</span>
  const src = `data:image/png;base64,${result.value}`
  return (
    <InlineAction
      title={`View screenshot ${name}`}
      onPress={() =>
        openLightbox({
          images: [{ src, alt: label, downloadName: name, sessionId }],
          index: 0,
        })
      }
      className={cn(FILE_CHIP, "wrap-anywhere")}
    >
      <Image className="size-[0.95em] shrink-0" aria-hidden />
      <span>{children}</span>
    </InlineAction>
  )
}

function FileLink({ target, children }: { readonly target: string; readonly children: ReactNode }) {
  const session = useContext(ChatThread)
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

function FileReference({
  session,
  path,
  line,
  linkText,
  allowUnlisted = false,
  children,
}: {
  readonly session: Session
  readonly path: string
  readonly line: number | null
  readonly linkText?: ReactNode
  readonly allowUnlisted?: boolean
  readonly children: ReactNode
}) {
  const listing = useAtomValue(fileListAtom(session.id))
  const files = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  const resolved = useMemo(() => {
    const index = files === undefined ? undefined : indexOf(files)
    if (allowUnlisted) return resolveWorkspacePath(path, session.worktreePath, index)
    return index === undefined ? undefined : resolveFile(path, index, session.worktreePath)
  }, [allowUnlisted, files, path, session.worktreePath])
  if (resolved === undefined) return children
  const where = line === null ? resolved : `${resolved}:${line}`
  return (
    <InlineAction
      title={`Open ${where} in Files`}
      onPress={() => requestOpenFile(session.id, resolved, line)}
      className={cn(FILE_CHIP, "wrap-anywhere", linkText === undefined && "font-mono text-[0.86em]")}
    >
      <FileTypeIcon path={resolved} tight className="size-[0.95em] shrink-0" />
      <span>{linkText ?? textOf(children)}</span>
    </InlineAction>
  )
}

function CommitReference({
  session,
  text,
  code,
}: {
  readonly session: Session
  readonly text: string
  readonly code: CodeProps
}) {
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  const commit = AsyncResult.isSuccess(commits)
    ? findCommit(commits.value.commits, text)
    : undefined
  if (commit === undefined) return <DefaultCode {...code} />
  const pushed = commit.pushed && commit.url !== null
  const title = pushed
    ? `${commit.subject} · ${modifierKey()} for ${hostOf(commit.url)}`
    : `${commit.subject} · Not pushed yet`
  const label = (
    <>
      <GitCommitHorizontal className={cn(INLINE_ICON, "text-muted-foreground")} aria-hidden />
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

function LocalAddress({
  url,
  link,
  code,
}: {
  readonly url: string
  readonly link?: LinkProps
  readonly code?: CodeProps
}) {
  const owner = usePaneOwner()
  const children = link?.children ?? code?.children
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${url} · ${modifierKey()} for your browser`}
      onClick={(event) => {
        if (modified(event)) return
        if (requestPreview(owner, url, { explicit: true })) event.preventDefault()
      }}
      className={cn(
        "wrap-anywhere font-medium text-file-ref underline underline-offset-2",
        code !== undefined && "font-mono text-[0.9em]",
      )}
    >
      <Globe className={cn(INLINE_ICON, "size-[1em]")} aria-hidden />
      {children}
    </a>
  )
}

function ForgeMark({ forge }: { readonly forge: ForgeLink["forge"] }) {
  return forge === "github" ? (
    <GitHubIcon className={INLINE_ICON} />
  ) : (
    <GitLabIcon className={INLINE_ICON} />
  )
}

const labelFor = (forge: ForgeLink, link: LinkProps, href: string): ReactNode =>
  forge.kind !== "other" && showsItsAddress(textOf(link.children), href)
    ? forge.label
    : link.children

function ForgeAnchor({
  forge,
  link,
  href,
}: {
  readonly forge: ForgeLink
  readonly link: LinkProps
  readonly href: string
}) {
  const session = useContext(ChatThread)
  if (forge.kind === "pull" && session !== null)
    return <ThreadPullRequest session={session} forge={forge} link={link} href={href} />
  return <PlainForgeLink forge={forge} link={link} href={href} />
}

function PlainForgeLink({
  forge,
  link,
  href,
}: {
  readonly forge: ForgeLink
  readonly link: LinkProps
  readonly href: string
}) {
  return (
    <DefaultLink {...link} title={href}>
      <ForgeMark forge={forge.forge} />
      {labelFor(forge, link, href)}
    </DefaultLink>
  )
}

function ThreadPullRequest({
  session,
  forge,
  link,
  href,
}: {
  readonly session: Session
  readonly forge: ForgeLink
  readonly link: LinkProps
  readonly href: string
}) {
  const publication = useAtomValue(publicationAtom(session.id))
  if (!AsyncResult.isSuccess(publication))
    return <PlainForgeLink forge={forge} link={link} href={href} />
  return (
    <OwnPullRequest
      sessionId={session.id}
      branch={publication.value.branch}
      forge={forge}
      link={link}
      href={href}
    />
  )
}

function OwnPullRequest({
  sessionId,
  branch,
  forge,
  link,
  href,
}: {
  readonly sessionId: Session["id"]
  readonly branch: string | null
  readonly forge: ForgeLink
  readonly link: LinkProps
  readonly href: string
}) {
  const feed = useAtomValue(pullRequestFeedAtom(feedKey(sessionId, branch)))
  const pullRequest = AsyncResult.isSuccess(feed) ? feed.value.pullRequest : null
  const own = pullRequest === null ? undefined : parseForgeLink(pullRequest.url)
  if (pullRequest === null || own === undefined || !sameForgeItem(own, forge))
    return <PlainForgeLink forge={forge} link={link} href={href} />
  const terms = forgeTerms(pullRequest.forge)
  const state = PULL_REQUEST_STATE[pullRequest.state]
  return (
    <DefaultLink
      {...link}
      title={`${pullRequest.title} · ${modifierKey()} for ${terms.site}`}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (modified(event)) return
        if (requestGitView(sessionId, "pull-request")) event.preventDefault()
      }}
    >
      <ForgeMark forge={forge.forge} />
      {labelFor(forge, link, href)}
      <span
        className={cn(
          "ml-1.5 inline-flex items-center gap-0.5 text-[0.85em] font-semibold no-underline",
          state.tone,
        )}
      >
        <state.Icon className="size-[1em]" strokeWidth={2.5} aria-hidden />
        {state.label}
      </span>
    </DefaultLink>
  )
}
