import type { Cause } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Skeleton } from "@/components/ui/skeleton"
import { describeCause } from "@/lib/errors"

export function AsyncView<A, E>({
  result,
  errorTitle,
  loading,
  children,
}: {
  readonly result: AsyncResult.AsyncResult<A, E>
  readonly errorTitle: string
  readonly loading?: ReactNode
  readonly children: (value: A) => ReactNode
}) {
  const initial = AsyncResult.isInitial(result)
  const [waited, setWaited] = useState(initial)
  if (initial && !waited) setWaited(true)
  return AsyncResult.match(result, {
    onInitial: () => loading ?? <Skeleton className="h-20 w-full" aria-busy="true" />,
    onFailure: (failure) => (
      <ErrorNote
        title={errorTitle}
        message={describeCause(failure.cause as Cause.Cause<unknown>)}
      />
    ),
    onSuccess: (success) =>
      waited ? (
        <div className="contents *:animate-in *:duration-150 *:fade-in-0">
          {children(success.value)}
        </div>
      ) : (
        children(success.value)
      ),
  })
}
