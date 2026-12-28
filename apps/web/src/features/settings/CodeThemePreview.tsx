import { CodeBlock, CodeBlockContent, CodeBlockLine } from "@/components/ui/code-block"
import { CodeLine } from "@/components/CodeLine"
import { useHighlightedLines } from "@/lib/highlighter"

const SAMPLE: ReadonlyArray<string> = [
  "export async function countLines(paths: string[]): Promise<number> {",
  "  let total = 0 // one file at a time",
  '  for (const path of paths) total += (await readFile(path, "utf8")).length',
  "  return total > 1_000 ? Math.round(total / 100) : total",
  "}",
]

export function CodeThemePreview() {
  const tokens = useHighlightedLines(SAMPLE, "typescript")
  return (
    <CodeBlock size="sm" className="bg-background dark:bg-background" aria-label="Code example">
      <CodeBlockContent className="leading-5">
        {SAMPLE.map((line, position) => (
          <CodeBlockLine key={position}>
            <CodeLine text={line} tokens={tokens?.[position]} />
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}
