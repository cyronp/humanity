import type { Session } from "@humanity/contracts"
import { SquareTerminal } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { CodeLine } from "@/components/CodeLine"
import { CopyButton } from "@/components/CopyButton"
import { Button } from "@/components/ui/button"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
} from "@/components/ui/code-block"
import { SHELL_LANGUAGES, useRunInTerminal } from "@/features/terminal/runInTerminal"
import { useWrittenLines } from "@/lib/highlighter"
import { useChatThread } from "./chatThread.ts"
import { grammarOf, languageName, oneCommand } from "./codeLanguage.ts"
import { FileTypeIcon } from "./FileTypeIcon.tsx"

const FRAME = "my-4 rounded-xl border-border/80 bg-transparent dark:bg-transparent"

export function ChatCode({
  code,
  language,
  runs,
}: {
  readonly code: string
  readonly language: string
  readonly runs: boolean
}) {
  const thread = useChatThread()
  const shell = SHELL_LANGUAGES.has(language.toLowerCase())
  const session = runs && shell && thread !== null && thread.status !== "ended" ? thread : undefined
  const command = shell ? oneCommand(code) : undefined
  return session === undefined ? (
    <CodeView code={code} language={language} command={command} />
  ) : (
    <RunnableCode session={session} code={code} language={language} command={command} />
  )
}

function RunnableCode({
  session,
  code,
  language,
  command,
}: {
  readonly session: Session
  readonly code: string
  readonly language: string
  readonly command: string | undefined
}) {
  const run = useRunInTerminal(session)
  const [error, setError] = useState<string>()
  return (
    <CodeView
      code={code}
      language={language}
      command={command}
      error={error}
      action={
        <Button
          type="button"
          variant="secondary"
          size="xs"
          className="rounded-full"
          onClick={() => {
            setError(undefined)
            void run(code).then(setError)
          }}
        >
          <SquareTerminal />
          Run
        </Button>
      }
    />
  )
}

function CodeView({
  code,
  language,
  command,
  action,
  error,
}: {
  readonly code: string
  readonly language: string
  readonly command: string | undefined
  readonly action?: ReactNode
  readonly error?: string | undefined
}) {
  const lines = useMemo(
    () => (command ?? code).replace(/\r\n?/g, "\n").split("\n"),
    [code, command],
  )
  const tokens = useWrittenLines(lines, grammarOf(language))
  const name = languageName(language)
  const copy = <CopyButton text={command ?? code} label="Copy" />
  return (
    <>
      {command === undefined ? (
        <CodeBlock data-chat-code className={FRAME}>
          {name === undefined ? (
            <CodeBlockActions>{copy}</CodeBlockActions>
          ) : (
            <CodeBlockHeader className="h-9 border-b border-border/80 px-3 pt-0 text-xs">
              <FileTypeIcon path={name.file} className="size-3.5" />
              <span className="min-w-0 truncate">{name.label}</span>
              <CodeBlockActions>
                {action}
                {copy}
              </CodeBlockActions>
            </CodeBlockHeader>
          )}
          <CodeBlockContent lineNumbers={lines.length > 1} className="max-h-100 leading-5">
            {lines.map((line, index) => (
              <CodeBlockLine key={index}>
                <CodeLine text={line} tokens={tokens[index]} />
              </CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      ) : (
        <div
          data-chat-code
          className="my-4 flex min-w-0 items-start gap-2.5 rounded-xl border border-border/80 py-2 pr-2 pl-3.5 text-2sm"
        >
          <span
            aria-hidden="true"
            className="font-mono leading-6 text-muted-foreground select-none"
          >
            $
          </span>
          <code className="min-w-0 flex-1 font-mono leading-6 wrap-anywhere whitespace-pre-wrap">
            <CodeLine text={command} tokens={tokens[0]} />
          </code>
          {action}
          {copy}
        </div>
      )}
      {error !== undefined && (
        <p role="alert" className="-mt-2 mb-4 text-2sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
