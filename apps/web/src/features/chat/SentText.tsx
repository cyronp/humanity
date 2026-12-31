import type { Session } from "@humanity/contracts"
import { type ReactNode, useMemo } from "react"
import { OwnWords, useChatThread } from "./chatThread.ts"
import { FileCard } from "./FileCard.tsx"
import { splitMentions } from "./fileMention.ts"
import { useOpenFile } from "./FileReference.tsx"
import { FileTypeIcon } from "./FileTypeIcon.tsx"
import { InlineAction, Lead } from "./InlineAction.tsx"
import { LinkCard } from "./LinkCard.tsx"
import { LinkHover } from "./LinkHover.tsx"
import { Markdown } from "./Markdown.tsx"
import { Reference } from "./References.tsx"
import { CodeReference, SentLink } from "./RichLinks.tsx"
import { type RichToken, richTokens, type SentPart, sentParts } from "./richText.ts"
import { StackTrace } from "./StackTrace.tsx"

export function SentText({
  text,
  mentions,
}: {
  readonly text: string
  readonly mentions: ReadonlyArray<string>
}) {
  const parts = useMemo(() => sentParts(text), [text])
  return (
    <OwnWords.Provider value={true}>
      <div className="flex flex-col gap-1.5">
        {parts.map((part, index) => (
          <Part key={index} part={part} mentions={mentions} />
        ))}
      </div>
    </OwnWords.Provider>
  )
}

function Part({
  part,
  mentions,
}: {
  readonly part: SentPart
  readonly mentions: ReadonlyArray<string>
}) {
  switch (part.kind) {
    case "fence":
      return (
        <div className="min-w-0 whitespace-normal">
          <Markdown text={part.text} />
        </div>
      )
    case "trace":
      return <StackTrace text={part.text} />
    case "link":
      return <LinkCard href={part.href} />
    default:
      return (
        <div>
          <Prose text={part.text} mentions={mentions} />
        </div>
      )
  }
}

function Prose({
  text,
  mentions,
}: {
  readonly text: string
  readonly mentions: ReadonlyArray<string>
}) {
  const segments = useMemo(
    () =>
      splitMentions(text, new Set(mentions)).map((segment) =>
        segment.kind === "text" ? { kind: "text", tokens: richTokens(segment.text) } : segment,
      ),
    [text, mentions],
  )
  return segments.map((segment, index) =>
    "tokens" in segment ? (
      segment.tokens.map((token, at) => <Written key={`${index}.${at}`} token={token} />)
    ) : (
      <Mention key={index} path={segment.path} />
    ),
  )
}

function Written({ token }: { readonly token: RichToken }) {
  switch (token.kind) {
    case "text":
      return token.text
    case "link":
      return <SentLink href={token.href} text={token.label ?? token.text} />
    case "code":
      return (
        <CodeReference
          text={token.code}
          plain={
            <code className="rounded bg-foreground/10 px-1.5 py-0.5 font-mono text-[0.86em]">
              {token.code}
            </code>
          }
        />
      )
    default:
      return <Reference token={token} />
  }
}

function Mention({ path }: { readonly path: string }) {
  const session = useChatThread()
  const label = (
    <>
      <Lead>
        <FileTypeIcon
          path={path}
          tight
          className="mr-[0.3em] ml-[0.05em] inline-block size-[0.85em] align-[-0.1em]"
        />
      </Lead>
      {path}
    </>
  )
  if (session === null || path.endsWith("/"))
    return <span className="font-medium text-file-ref">{label}</span>
  return (
    <MentionedFile session={session} path={path}>
      {label}
    </MentionedFile>
  )
}

function MentionedFile({
  session,
  path,
  children,
}: {
  readonly session: Session
  readonly path: string
  readonly children: ReactNode
}) {
  const { ref, open } = useOpenFile(session.id, path, null)
  return (
    <LinkHover card={<FileCard sessionId={session.id} path={path} line={null} />}>
      <InlineAction ref={ref} onPress={open}>
        {children}
      </InlineAction>
    </LinkHover>
  )
}
