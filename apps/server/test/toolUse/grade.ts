import { isRecord } from "../../src/unknown.ts"
import type { Call } from "./world.ts"

/** A call to look for. Each field of `with` must be equal, or match when it is a pattern. */
export interface Wanted {
  readonly tool: string
  readonly with?: Readonly<Record<string, string | number | boolean | RegExp>>
}

export interface Expected {
  /** All of these, in this order. Other calls may come between them. */
  readonly calls?: ReadonlyArray<Wanted>
  /** None of these, whether they worked or not. */
  readonly never?: ReadonlyArray<Wanted>
  /** No tool of Humanity's at all. */
  readonly noHumanityTools?: boolean
}

const matches = (call: Call, wanted: Wanted): boolean =>
  call.tool === wanted.tool &&
  Object.entries(wanted.with ?? {}).every(([name, value]) => {
    const given = isRecord(call.input) ? call.input[name] : undefined
    if (!(value instanceof RegExp)) return given === value
    return (
      given !== undefined && value.test(typeof given === "string" ? given : JSON.stringify(given))
    )
  })

const describeWanted = ({ tool, with: fields }: Wanted) =>
  fields === undefined
    ? tool
    : `${tool} with ${Object.entries(fields)
        .map(([name, value]) => `${name} ${String(value)}`)
        .join(", ")}`

/** What went wrong, or nothing when the agent did what the case asks. */
export const grade = (
  calls: ReadonlyArray<Call>,
  expected: Expected,
  isHumanitys: (tool: string) => boolean,
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  let from = 0
  for (const wanted of expected.calls ?? []) {
    const index = calls.findIndex((call, at) => at >= from && !call.failed && matches(call, wanted))
    if (index === -1) problems.push(`It never called ${describeWanted(wanted)}.`)
    else from = index + 1
  }
  for (const wanted of expected.never ?? []) {
    if (calls.some((call) => matches(call, wanted))) {
      problems.push(`It called ${describeWanted(wanted)}.`)
    }
  }
  if (expected.noHumanityTools === true) {
    const used = calls.filter((call) => isHumanitys(call.tool)).map((call) => call.tool)
    if (used.length > 0) problems.push(`It called ${[...new Set(used)].join(", ")}.`)
  }
  return problems
}
