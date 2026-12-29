import { useAtomValue } from "@effect/atom-react"
import { plural, type Session } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { Button } from "@/components/ui/button"
import { evidenceAtom, visualDialog } from "./atoms.ts"
import { pairsOf } from "./pairs.ts"
import { latestResults, ResultLine } from "./StepsView.tsx"

/** The visual evidence of a thread, next to its checks. */
export function VisualProof({ session }: { readonly session: Session }) {
  const result = useAtomValue(evidenceAtom(session.id))
  if (!AsyncResult.isSuccess(result)) return null
  const { captures, flows, results } = result.value
  const pairs = pairsOf(captures)
  const open = (view: "compare" | "steps") => visualDialog.show({ sessionId: session.id, view })
  return (
    <div className="space-y-2 border-t pt-2">
      <div className="flex items-center justify-between">
        <span className="font-medium">Visual checks</span>
        <Button
          size="xs"
          variant="muted"
          onClick={() => open(flows.length > 0 ? "steps" : "compare")}
        >
          {pairs.length === 0 && flows.length === 0 ? "Add" : "Open"}
        </Button>
      </div>
      {pairs.length > 0 && (
        <p className="text-muted-foreground">
          {plural(
            pairs.filter((pair) => pair.before && pair.after).length,
            "before and after pair",
          )}
        </p>
      )}
      {flows.map((flow) => {
        const latest = latestResults(results, flow.id)
        return (
          <p key={flow.id} className="flex flex-wrap gap-x-3">
            <span>{flow.name}</span>
            {latest.length === 0 ? (
              <span className="text-muted-foreground">Never run</span>
            ) : (
              latest.map((each) => <ResultLine key={each.id} result={each} />)
            )}
          </p>
        )
      })}
    </div>
  )
}
