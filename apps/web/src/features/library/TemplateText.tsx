import { templateVariables } from "@humanity/contracts"
import { cn } from "cn"
import { useMemo } from "react"
import { splitBlanks } from "./blanks.ts"

/** The words of a template, with its blanks standing out. */
export function TemplateText({
  text,
  className,
}: {
  readonly text: string
  readonly className?: string
}) {
  const parts = useMemo(() => splitBlanks(text, templateVariables(text)), [text])
  return (
    <span className={cn("text-muted-foreground", className)}>
      {parts.map((part, index) =>
        part.kind === "plain" ? (
          part.text
        ) : (
          <span key={index} className="rounded-sm bg-primary/12 px-0.5 text-foreground/80">
            {part.text.slice(2, -2).trim()}
          </span>
        ),
      )}
    </span>
  )
}
