import type { EditorPreferences, TerminalPreferences } from "@humanity/contracts"
import { cn } from "cn"
import type { ReactNode } from "react"
import { CodeLine } from "@/components/CodeLine"
import { EDITOR_LINE_HEIGHT, editorFontFamily } from "@/features/files/editorFont"
import { terminalFontFamily } from "@/features/terminal/theme"
import { useHighlightedLines } from "@/lib/highlighter"

/** Keeps its height as the text grows, so the controls under it stay where they are. */
function TextPreview({
  label,
  fromEnd = false,
  children,
}: {
  readonly label: string
  readonly fromEnd?: boolean
  readonly children: ReactNode
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "mb-2 flex h-40 flex-col overflow-hidden rounded-lg border border-input bg-background py-2.5 text-foreground select-none *:shrink-0",
        fromEnd && "justify-end",
      )}
    >
      {children}
    </div>
  )
}

/** How tall a line of a monospace font is for its size, before the setting makes it taller. */
const NATURAL_LINE = 1.2

const CURSORS: Readonly<Record<TerminalPreferences["cursorStyle"], string>> = {
  block: "bg-foreground",
  bar: "border-l-2 border-foreground",
  underline: "border-b-2 border-foreground",
}

export function TerminalPreview({ preferences }: { readonly preferences: TerminalPreferences }) {
  const { fontFamily, fontSize, lineHeight, cursorStyle, cursorBlink } = preferences
  const prompt = (
    <>
      <span className="text-ansi-blue">~/shop</span> <span className="text-ansi-green">$</span>{" "}
    </>
  )
  return (
    <TextPreview label="How text looks in the terminal" fromEnd>
      <div
        className="px-3 whitespace-pre"
        style={{
          fontFamily: terminalFontFamily(fontFamily),
          fontSize,
          lineHeight: lineHeight * NATURAL_LINE,
        }}
      >
        <div>{prompt}git switch -c prices</div>
        <div>Switched to a new branch 'prices'</div>
        <div>{prompt}npm test</div>
        <div>
          <span className="text-ansi-green">✓</span> 128 passed
        </div>
        <div>
          <span className="text-ansi-yellow">!</span> 1 skipped{" "}
          <span className="text-ansi-bright-black">prices.test.ts</span>
        </div>
        <div>
          {prompt}
          <span
            className={cn(
              "inline-block h-lh w-[1ch] align-top",
              CURSORS[cursorStyle],
              cursorBlink && "animate-blink motion-reduce:animate-none",
            )}
          />
        </div>
      </div>
    </TextPreview>
  )
}

const CODE = [
  "export function total(cart: Cart): number {",
  "\tlet sum = 0",
  "\tfor (const item of cart.items) {",
  "\t\tsum += item.price * item.count // the prices are in cents, so there is nothing to round before the tax is added",
  "\t}",
  "\treturn sum",
  "}",
]

export function EditorPreview({ preferences }: { readonly preferences: EditorPreferences }) {
  const { fontFamily, fontSize, tabSize, wordWrap, lineNumbers } = preferences
  const tokens = useHighlightedLines(CODE, "typescript")
  return (
    <TextPreview label="How code looks in the editor">
      <div
        style={{
          fontFamily: editorFontFamily(fontFamily),
          fontSize,
          lineHeight: EDITOR_LINE_HEIGHT,
          tabSize,
        }}
      >
        {CODE.map((line, index) => (
          <div key={index} className="flex px-3">
            {lineNumbers && (
              <span className="w-[2ch] shrink-0 pr-[1ch] text-right text-muted-foreground">
                {index + 1}
              </span>
            )}
            <span
              className={cn(
                "min-w-0 flex-1",
                wordWrap ? "wrap-break-word whitespace-pre-wrap" : "whitespace-pre",
              )}
            >
              <CodeLine text={line} tokens={tokens?.[index]} />
            </span>
          </div>
        ))}
      </div>
    </TextPreview>
  )
}
