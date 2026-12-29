import { codeFence } from "../text.ts"
import { redactText } from "./Redact.ts"

export const BUG_REPORT_FIELDS = [
  "steps",
  "expected",
  "revision",
  "page",
  "errors",
  "code",
] as const
export type BugReportField = (typeof BUG_REPORT_FIELDS)[number]

export const BUG_REPORT_LABELS: Readonly<Record<BugReportField, string>> = {
  steps: "Steps to reproduce",
  expected: "What should happen",
  revision: "Revision",
  page: "Page",
  errors: "Errors",
  code: "Code",
}

const FENCED: ReadonlySet<BugReportField> = new Set(["errors", "code"])

export interface BugReport {
  readonly title: string
  readonly fields: Readonly<Record<BugReportField, string>>
  readonly removed: ReadonlyArray<BugReportField>
}

export const EMPTY_BUG_REPORT: BugReport = {
  title: "",
  fields: { steps: "", expected: "", revision: "", page: "", errors: "", code: "" },
  removed: [],
}

/** The first draft of a report, redacted before anyone sees it. */
export const draftBugReport = (
  from: Partial<Record<BugReportField, string>> & { readonly title: string },
): BugReport => ({
  title: redactText(from.title).slice(0, 200),
  fields: {
    ...EMPTY_BUG_REPORT.fields,
    ...Object.fromEntries(
      BUG_REPORT_FIELDS.map((field) => [field, redactText(from[field] ?? "").trim()]),
    ),
  },
  removed: [],
})

/** What is copied or attached. It is redacted again, for what was typed since. */
export const bugReportMarkdown = (report: BugReport): string => {
  const sections = BUG_REPORT_FIELDS.flatMap((field) => {
    const text = redactText(report.fields[field]).trim()
    if (text === "" || report.removed.includes(field)) return []
    const fence = codeFence(text)
    return [
      `## ${BUG_REPORT_LABELS[field]}`,
      "",
      ...(FENCED.has(field) ? [`${fence}text`, text, fence] : [text]),
      "",
    ]
  })
  return [`# ${redactText(report.title).trim() || "Bug report"}`, "", ...sections]
    .join("\n")
    .trimEnd()
    .concat("\n")
}
