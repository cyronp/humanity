import { useAtomValue } from "@effect/atom-react"
import { type PageVisual, VISUAL_LIMITS } from "@humanity/contracts"
import { Atom, AsyncResult } from "effect/reactivity"
import { HumanityClient } from "@/lib/rpc"

const pageUrlAtom = Atom.family((html: string) =>
  HumanityClient.query("Preview.pageUrl", { html }).pipe(Atom.setIdleTTL("1 minute")),
)

export function PageView({ page }: { readonly page: PageVisual }) {
  const url = useAtomValue(pageUrlAtom(page.html))
  const height = page.height ?? VISUAL_LIMITS.height.usual
  if (AsyncResult.isFailure(url)) {
    return <p className="text-2sm text-muted-foreground">The page could not be shown.</p>
  }
  return AsyncResult.isSuccess(url) ? (
    <iframe
      src={url.value}
      title={page.title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      loading="lazy"
      style={{ height }}
      className="w-full rounded-lg bg-white"
    />
  ) : (
    <div style={{ height }} className="w-full animate-pulse rounded-lg bg-muted" />
  )
}
