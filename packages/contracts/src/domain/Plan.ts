import { PLAN_TOOL } from "./Policy.ts"

export const PROPOSED_PLAN_LIMIT = 40_000
export const PLAN_TITLE_LIMIT = 120

const PLAN_TOOLS: ReadonlyArray<string> = [PLAN_TOOL, "ExitPlanMode"]

export interface ProposedPlan {
  readonly title: string
  readonly body: string
}

const HEADING = /^#{1,6}\s+(.+?)\s*#*$/
const ONLY_SAYS_PLAN = /^(?:the\s+|implementation\s+)?plan$/i

const plain = (line: string): string =>
  line
    .trim()
    .replace(HEADING, "$1")
    .replace(/^(?:[-*]|\d+\.)\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^plan\s*[:–—-]\s*/i, "")
    .trim()

const firstLine = (text: string): string => {
  const lines = text.split("\n").filter((line) => line.trim() !== "")
  return plain(lines.find((line) => !HEADING.test(line.trim())) ?? lines[0] ?? "")
}

export const readPlan = (text: string, title?: string): ProposedPlan => {
  const [first = "", ...rest] = text.trim().split("\n")
  const heading = HEADING.test(first.trim()) ? plain(first) : undefined
  const names = heading !== undefined && !ONLY_SAYS_PLAN.test(heading)
  const below = rest.join("\n").trim()
  const said = title === undefined ? (names ? heading : firstLine(text)) : plain(title)
  const repeats = heading !== undefined && below !== "" && (!names || heading === said)
  return {
    title: said.slice(0, PLAN_TITLE_LIMIT) || "Plan",
    body: repeats ? below : text.trim(),
  }
}

const textIn = (input: unknown, key: string): string | undefined => {
  const value =
    typeof input === "object" && input !== null
      ? (input as Readonly<Record<string, unknown>>)[key]
      : undefined
  return typeof value === "string" && value.trim() !== "" ? value : undefined
}

export const planIn = (toolName: string, input: unknown): ProposedPlan | undefined => {
  if (!PLAN_TOOLS.includes(toolName)) return undefined
  const text = textIn(input, "plan")
  return text === undefined ? undefined : readPlan(text, textIn(input, "title"))
}

export const planText = ({ title, body }: ProposedPlan): string => `# ${title}\n\n${body}`
