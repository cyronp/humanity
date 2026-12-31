import type { SetupCall } from "@humanity/contracts"

export function SetupRequest({ call }: { readonly call: SetupCall }) {
  return (
    <dl className="flex min-w-0 flex-col gap-2 px-4.5 py-3 text-sm">
      {call.rows.map((row) => (
        <div key={row.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{row.label}</dt>
          <dd className="font-mono text-xs break-words whitespace-pre-wrap">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
