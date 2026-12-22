import { type MessageContent, PROVIDER_NAMES, plural } from "@humanity/contracts"
import { BrandMark } from "@/components/brand/BrandMark"
import { ProviderIcon } from "@/features/providers/ProviderIcon"

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

export function CliHandoffLine({
  content,
  createdAt,
}: {
  readonly content: Extract<MessageContent, { _tag: "cli_handoff" }>
  readonly createdAt: string
}) {
  const name = `${PROVIDER_NAMES[content.provider]} CLI`
  const turns = content.turns ?? 0
  return (
    <div role="separator" className="flex items-center gap-2.5 py-2 text-xs text-muted-foreground">
      <span className="h-px min-w-4 flex-1 bg-border" />
      {content.back ? (
        <BrandMark className="size-3.5 shrink-0" />
      ) : (
        <ProviderIcon provider={content.provider} className="size-3.5 shrink-0" />
      )}
      <span className="whitespace-nowrap">
        {content.back ? "Back in " : "Continued in the "}
        <span className="font-medium text-foreground">{content.back ? "Humanity" : name}</span>
      </span>
      <span className="whitespace-nowrap text-muted-foreground/70">
        {content.back && turns > 0 ? `${plural(turns, "turn")} from the CLI · ` : ""}
        <time dateTime={createdAt}>{clock(createdAt)}</time>
      </span>
      <span className="h-px min-w-4 flex-1 bg-border" />
    </div>
  )
}
