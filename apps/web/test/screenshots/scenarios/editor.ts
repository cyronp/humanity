import type { FileSearchResult, SymbolEntry } from "@humanity/contracts"
import type { Scenario } from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./review.ts"

const FILES = [
  "README.md",
  "docs/reports.md",
  "package.json",
  "src/auth/requireAuth.ts",
  "src/reports/ReportsPage.tsx",
  "src/reports/RangePicker.tsx",
  "src/reports/range.ts",
  "src/reports/range.test.ts",
  "src/reports/useReport.ts",
  "src/server/app.ts",
  "src/server/routes/reports.ts",
  "test/e2e/reports.spec.ts",
]

const REPORTS_MD = `# Reports

The reports page reads its window from the \`range\` query parameter and clamps it before it asks the server.

## Picking a range

\`\`\`ts
export function rangeOf(days: number): DateRange {
  const clamped = Math.min(Math.max(days, 1), MAX_DAYS)
  return { from: daysAgo(clamped), to: today() }
}
\`\`\`

- Presets: 7, 30 and 90 days.
- A custom range comes from the date picker and is kept in the URL.
- Anything past \`MAX_DAYS\` is cut to 90, so old links still load.

## How a request flows

\`\`\`mermaid
flowchart LR
  Picker[RangePicker] -->|range=30| Page[ReportsPage]
  Page --> Hook[useReport]
  Hook -->|GET /reports?from&to| Server[reports route]
  Server --> Auth{requireAuth}
  Auth -->|valid| Data[(warehouse)]
  Auth -->|expired| E401[401]
\`\`\`

## Tests

Run \`npm test -- reports\` before you push.
`

const CONTENTS: Readonly<Record<string, string>> = {
  "docs/reports.md": REPORTS_MD,
}

const match = (line: number, column: number, preview: string) => ({ line, column, preview })

const SEARCH: FileSearchResult = {
  files: [
    {
      path: "src/reports/range.ts",
      matches: [
        match(3, 17, "export function dateRange(days: number): DateRange {"),
        match(9, 25, "export const defaultRange = dateRange(30)"),
      ],
    },
    {
      path: "src/reports/RangePicker.tsx",
      matches: [
        match(2, 10, 'import { dateRange, MAX_DAYS } from "./range"'),
        match(18, 22, "    onChange(dateRange(preset.days))"),
        match(31, 25, "  const custom = useMemo(() => dateRange(days), [days])"),
      ],
    },
    {
      path: "src/reports/useReport.ts",
      matches: [match(12, 34, "  const { from, to } = range ?? dateRange(30)")],
    },
    {
      path: "src/reports/range.test.ts",
      matches: [
        match(5, 10, "  expect(dateRange(120).from).toEqual(daysAgo(90))"),
        match(9, 10, "  expect(dateRange(0).from).toEqual(daysAgo(1))"),
      ],
    },
    {
      path: "docs/reports.md",
      matches: [match(14, 30, "A custom range comes from dateRange and is kept in the URL.")],
    },
  ],
  matches: 9,
  truncated: false,
}

const symbol = (name: string, kind: string, path: string, line: number): SymbolEntry => ({
  name,
  kind,
  path,
  line,
})

const SYMBOLS: ReadonlyArray<SymbolEntry> = [
  symbol("rangeOf", "function", "src/reports/range.ts", 3),
  symbol("RangePicker", "function", "src/reports/RangePicker.tsx", 14),
  symbol("RangePickerProps", "interface", "src/reports/RangePicker.tsx", 6),
  symbol("DateRange", "type", "src/reports/range.ts", 1),
  symbol("rangeQuery", "constant", "src/server/routes/reports.ts", 8),
]

const filesHandlers = {
  ...common,
  files: FILES,
  extra: {
    ...common.extra,
    "Files.read": (payload: { readonly path: string }) =>
      value({
        _tag: "Text",
        path: payload.path,
        content: CONTENTS[payload.path] ?? "",
        version: `v-${payload.path}`,
        bom: false,
      }),
    "Files.versions": (payload: { readonly paths: ReadonlyArray<string> }) =>
      value(payload.paths.map((path) => ({ path, version: `v-${path}` }))),
    "Files.gitState": (payload: { readonly path: string }) =>
      value({ head: CONTENTS[payload.path] ?? null, blame: null }),
    "Files.search": () => value(SEARCH),
    "Sessions.searchFiles": (payload: { readonly query: string }) =>
      value(
        FILES.filter((path) => path.toLowerCase().includes(payload.query.toLowerCase())).map(
          (path) => ({ path, kind: "file" }),
        ),
      ),
    "Files.symbols": () => value(SYMBOLS),
  },
}

export const workspaceFindReplace: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "files" }),
    "humanity.panelWidth": "560",
  },
  handlers: baseHandlers(filesHandlers),
}

export const editorSymbolAndMarkdown: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "files", maximized: true }),
    "humanity.files-tree-width": "220",
  },
  handlers: baseHandlers(filesHandlers),
}

export const shortcutsCheatsheet: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
}
