import { openSettings } from "@/features/settings/settings"
import { installFakeDesktop } from "../fakeDesktop.ts"
import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
  openTools,
} from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const REPORTS_URL = "http://localhost:5173/reports?range=7d"

const REPORTS_PAGE = `<!doctype html><html><head><style>
body{margin:0;font:14px/1.4 system-ui,sans-serif;background:#f6f7f9;color:#14161a}
header{display:flex;align-items:center;gap:24px;padding:14px 28px;background:#fff;border-bottom:1px solid #e3e6ea}
header b{font-size:15px}nav a{color:#5b6472;text-decoration:none;margin-right:16px}nav a.on{color:#14161a;font-weight:600}
main{padding:24px 28px;display:grid;gap:16px}
.row{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.card{background:#fff;border:1px solid #e3e6ea;border-radius:10px;padding:16px}
.card small{color:#5b6472}.card div{font-size:24px;font-weight:650;margin-top:4px}
.err{border-color:#f3b4b4;background:#fff5f5;color:#9b1c1c}
.err h3{margin:0 0 4px;font-size:14px}.chart{height:180px;border-radius:8px;background:repeating-linear-gradient(90deg,#eef1f4 0 1px,transparent 1px 60px);position:relative}
.chart span{position:absolute;inset:auto 0 0 0;height:60%;background:linear-gradient(#e8eaee,#f6f7f9)}
.tabs button{border:1px solid #d6dae0;background:#fff;border-radius:6px;padding:4px 10px;margin-right:6px}.tabs .on{background:#14161a;color:#fff}
</style></head><body>
<header><b>Acme</b><nav><a>Overview</a><a class="on">Reports</a><a>Invoices</a><a>Settings</a></nav></header>
<main>
<div class="tabs"><button>24h</button><button class="on">7 days</button><button>30 days</button></div>
<div class="row"><div class="card"><small>Revenue</small><div>—</div></div><div class="card"><small>Orders</small><div>—</div></div><div class="card"><small>Refunds</small><div>—</div></div></div>
<div class="card err"><h3>Couldn't load the report</h3>The server answered 500 for the last 7 days. Try again, or pick another range.</div>
<div class="card"><small>Revenue by day</small><div class="chart"><span></span></div></div>
</main></body></html>`

const errorsThread = session({
  id: "s-reports",
  projectId: ACME,
  title: "Fix the 7 day range on /reports",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-reports",
  status: "idle",
  updatedAt: at(-2),
})

const errorsWork = toolTurn(
  "s-reports",
  [
    {
      id: "e1",
      name: "Grep",
      input: { pattern: "range=7d|rangeDays", path: "src" },
      output: "src/api/reports.ts\nsrc/pages/Reports.tsx",
    },
    { id: "e2", name: "Read", input: { file_path: "src/api/reports.ts" }, output: "…" },
  ],
  -6,
)

export const browserErrorsDrawer: Scenario = {
  path: "/projects/p-acme/sessions/s-reports",
  storage: {
    ...openTools("s-reports", { tool: "browser" }),
    "humanity.browser.s-reports": JSON.stringify({
      tabs: [{ id: "tab-reports", url: REPORTS_URL, title: "Reports · Acme", zoom: 1 }],
      active: "tab-reports",
      seen: [REPORTS_URL],
    }),
  },
  before: () =>
    installFakeDesktop({
      "http://localhost:5173/reports": {
        title: "Reports · Acme",
        html: REPORTS_PAGE,
        consoleErrors: [
          {
            message:
              "TypeError: Cannot read properties of undefined (reading 'map')\n    at RevenueByDay (http://localhost:5173/src/pages/Reports.tsx:58:31)\n    at renderWithHooks (http://localhost:5173/node_modules/.vite/deps/react-dom_client.js:5654:24)\n    at updateFunctionComponent (http://localhost:5173/node_modules/.vite/deps/react-dom_client.js:7475:21)",
            sourceId: "http://localhost:5173/src/pages/Reports.tsx",
            line: 58,
          },
          {
            message:
              'Warning: Each child in a list should have a unique "key" prop. Check the render method of `ReportTable`.',
            sourceId: "http://localhost:5173/src/pages/ReportTable.tsx",
            line: 21,
          },
        ],
        failures: [
          {
            method: "GET",
            url: "http://localhost:5173/api/reports?range=7d&tz=America%2FNew_York",
            status: 500,
            errorText: "Internal Server Error",
            durationMs: 212,
          },
          {
            method: "GET",
            url: "http://localhost:5173/api/reports/refunds?range=7d",
            status: 404,
            errorText: "Not Found",
            durationMs: 14,
          },
          {
            method: "POST",
            url: "http://localhost:4318/v1/traces",
            status: null,
            errorText: "net::ERR_CONNECTION_REFUSED",
            durationMs: 3,
          },
        ],
      },
    }),
  handlers: baseHandlers({
    projects,
    sessions: [errorsThread, ...backgroundThreads],
    publication: { branch: "humanity/51b0-reports-range", upstream: null },
    servers: [
      {
        port: 5173,
        url: "http://localhost:5173/",
        pid: 31842,
        processName: "node",
        terminalId: null,
      },
    ],
    views: {
      "s-reports": [
        snapshot({
          session: errorsThread,
          messages: [
            userText(
              "s-reports",
              "The 7 day range on /reports shows an error. The dev server is up on 5173; open it and look.",
              -7,
            ),
            ...errorsWork.messages,
            assistantText(
              "s-reports",
              "The handler builds the date range with `rangeDays` but the 7 day case passes `tz` through unparsed. Before I change it, check the Browser: what does the page log?",
              -5,
            ),
            turnResult("s-reports", -5, 61_000),
          ],
          toolCalls: errorsWork.toolCalls,
          contextUsed: 41_000,
        }),
      ],
    },
  }),
}

const SHOT_NAME = "2026-12-14T10-04-12-000Z-7c1e2a90.png"

const drawShot = (): string => {
  const canvas = document.createElement("canvas")
  canvas.width = 1280
  canvas.height = 800
  const context = canvas.getContext("2d")
  if (context === null) return ""
  context.fillStyle = "#f6f7f9"
  context.fillRect(0, 0, 1280, 800)
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, 1280, 56)
  context.fillStyle = "#14161a"
  context.font = "600 18px system-ui"
  context.fillText("Acme", 28, 35)
  context.font = "15px system-ui"
  context.fillStyle = "#5b6472"
  ;["Overview", "Reports", "Invoices", "Settings"].forEach((label, index) =>
    context.fillText(label, 110 + index * 96, 35),
  )
  const card = (x: number, y: number, w: number, h: number) => {
    context.fillStyle = "#ffffff"
    context.strokeStyle = "#e3e6ea"
    context.beginPath()
    context.roundRect(x, y, w, h, 10)
    context.fill()
    context.stroke()
  }
  const totals = [
    ["Revenue", "$48,210"],
    ["Orders", "1,284"],
    ["Refunds", "$1,906"],
  ]
  totals.forEach(([label, amount], index) => {
    card(28 + index * 416, 88, 392, 100)
    context.fillStyle = "#5b6472"
    context.font = "14px system-ui"
    context.fillText(label ?? "", 48 + index * 416, 120)
    context.fillStyle = "#14161a"
    context.font = "600 28px system-ui"
    context.fillText(amount ?? "", 48 + index * 416, 162)
  })
  card(28, 212, 1224, 540)
  context.fillStyle = "#5b6472"
  context.font = "14px system-ui"
  context.fillText("Revenue by day", 48, 244)
  const days = [5.2, 6.1, 5.8, 7.4, 6.9, 8.3, 7.7]
  context.strokeStyle = "#2563eb"
  context.lineWidth = 3
  context.beginPath()
  days.forEach((value, index) => {
    const x = 80 + index * 180
    const y = 700 - value * 52
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  context.stroke()
  context.fillStyle = "#5b6472"
  ;["Dec 8", "Dec 9", "Dec 10", "Dec 11", "Dec 12", "Dec 13", "Dec 14"].forEach((day, index) =>
    context.fillText(day, 60 + index * 180, 735),
  )
  return canvas.toDataURL("image/png").split(",")[1] ?? ""
}

const cardsThread = session({
  id: "s-verify",
  projectId: ACME,
  title: "Check the reports page after the range fix",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-verify",
  status: "idle",
  updatedAt: at(-1),
})

const cardsWork = toolTurn(
  "s-verify",
  [
    {
      id: "v1",
      name: "mcp__humanity__preview_list_servers",
      input: {},
      output:
        "http://localhost:5173/ · port 5173 · node (pid 31842) · started in this thread's terminal #1 \"dev server\"\nhttp://localhost:4318/ · port 4318 · otelcol (pid 9120) · not started in this thread's terminals",
    },
    {
      id: "v2",
      name: "mcp__humanity__preview_navigate",
      input: { url: "localhost:5173/reports?range=7d" },
      output:
        "Opened http://localhost:5173/reports?range=7d (Reports · Acme) in the thread's Browser. The page has 2 errors already: preview_console_errors lists them.",
    },
    {
      id: "v3",
      name: "mcp__humanity__preview_console_errors",
      input: { kind: "all" },
      output: [
        "http://localhost:5173/reports?range=7d: 2 issues, oldest first.",
        "#4 10:03:58 [network] GET http://localhost:5173/api/reports/refunds?range=7d 404 Not Found in 14ms",
        '#5 10:03:58 [console] Warning: Each child in a list should have a unique "key" prop. (http://localhost:5173/src/pages/ReportTable.tsx:21)',
        "Cursor: 5. Pass since: 5 to read only newer ones.",
      ].join("\n"),
    },
    {
      id: "v4",
      name: "mcp__humanity__preview_screenshot",
      input: {},
      output: `Captured the visible part of http://localhost:5173/reports?range=7d, 1280×800.\nScreenshot saved as ${SHOT_NAME} (C:\\Users\\dev\\.humanity\\screenshots\\s-verify\\${SHOT_NAME}).`,
    },
  ],
  -4,
)

export const previewToolCards: Scenario = {
  path: "/projects/p-acme/sessions/s-verify",
  storage: { "humanity.preferences": JSON.stringify({ expandToolCalls: true }) },
  handlers: baseHandlers({
    projects,
    sessions: [cardsThread, ...backgroundThreads],
    publication: { branch: "humanity/51b0-reports-range", upstream: null },
    views: {
      "s-verify": [
        snapshot({
          session: cardsThread,
          messages: [
            userText(
              "s-verify",
              "The range fix is in. Open /reports on the 7 day range and check it renders, with no errors left.",
              -5,
            ),
            ...cardsWork.messages,
            assistantText(
              "s-verify",
              "The 7 day report renders: revenue, orders and refunds load and the chart shows Dec 8 to Dec 14. Two smaller issues remain: `/api/reports/refunds` 404s because the route is still registered as `/refund`, and `ReportTable` renders rows without a `key`. Want me to fix both?",
              -3,
            ),
            turnResult("s-verify", -3, 72_000),
          ],
          toolCalls: cardsWork.toolCalls,
          contextUsed: 52_000,
        }),
      ],
    },
    extra: { "Preview.screenshot": () => value(drawShot()) },
  }),
}

const SHOT_BEFORE_NAME = "2026-12-14T10-02-40-000Z-3a91c402.png"

const drawBeforeShot = (): string => {
  const canvas = document.createElement("canvas")
  canvas.width = 1280
  canvas.height = 800
  const context = canvas.getContext("2d")
  if (context === null) return ""
  context.fillStyle = "#f6f7f9"
  context.fillRect(0, 0, 1280, 800)
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, 1280, 56)
  context.fillStyle = "#14161a"
  context.font = "600 18px system-ui"
  context.fillText("Acme", 28, 35)
  context.fillStyle = "#fff5f5"
  context.strokeStyle = "#f3b4b4"
  context.beginPath()
  context.roundRect(28, 92, 1224, 132, 10)
  context.fill()
  context.stroke()
  context.fillStyle = "#9b1c1c"
  context.font = "600 22px system-ui"
  context.fillText("Couldn't load the 7 day report", 52, 146)
  context.font = "16px system-ui"
  context.fillText(
    "The server answered 500 for range=7d. Try again, or pick another range.",
    52,
    182,
  )
  return canvas.toDataURL("image/png").split(",")[1] ?? ""
}

const drawEmptyState = (): string => {
  const canvas = document.createElement("canvas")
  canvas.width = 720
  canvas.height = 960
  const context = canvas.getContext("2d")
  if (context === null) return ""
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, 720, 960)
  context.fillStyle = "#eef1f4"
  context.beginPath()
  context.arc(360, 360, 120, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = "#14161a"
  context.font = "600 30px system-ui"
  context.textAlign = "center"
  context.fillText("No refunds this week", 360, 560)
  context.fillStyle = "#5b6472"
  context.font = "18px system-ui"
  context.fillText("Refunds show here once a customer asks for one.", 360, 600)
  return canvas.toDataURL("image/png").split(",")[1] ?? ""
}

const IMAGE_FILES = [
  "src/pages/Reports.tsx",
  "src/pages/ReportTable.tsx",
  "src/api/reports.ts",
  "docs/refunds-empty.png",
]

const imageCardsWork = toolTurn(
  "s-verify",
  [
    {
      id: "v0",
      name: "mcp__humanity__preview_screenshot",
      input: { selector: ".err" },
      output: `Captured .err on http://localhost:5173/reports?range=7d, 1280×800.\nScreenshot saved as ${SHOT_BEFORE_NAME} (C:\\Users\\dev\\.humanity\\screenshots\\s-verify\\${SHOT_BEFORE_NAME}).`,
    },
    {
      id: "v1",
      name: "Read",
      input: { file_path: "docs/refunds-empty.png" },
      output: "Read image docs/refunds-empty.png",
    },
    {
      id: "v2",
      name: "mcp__humanity__preview_navigate",
      input: { url: "localhost:5173/reports?range=7d" },
      output:
        "Opened http://localhost:5173/reports?range=7d (Reports · Acme) in the thread's Browser.",
    },
    {
      id: "v3",
      name: "mcp__humanity__preview_screenshot",
      input: {},
      output: `Captured the visible part of http://localhost:5173/reports?range=7d, 1280×800.\nScreenshot saved as ${SHOT_NAME} (C:\\Users\\dev\\.humanity\\screenshots\\s-verify\\${SHOT_NAME}).`,
    },
  ],
  -4,
)

export const agentImages: Scenario = {
  path: "/projects/p-acme/sessions/s-verify",
  handlers: baseHandlers({
    projects,
    sessions: [cardsThread, ...backgroundThreads],
    publication: { branch: "humanity/51b0-reports-range", upstream: null },
    files: IMAGE_FILES,
    views: {
      "s-verify": [
        snapshot({
          session: cardsThread,
          messages: [
            userText(
              "s-verify",
              "Open /reports on the 7 day range and show me how it looks now.",
              -5,
            ),
            ...imageCardsWork.messages,
            assistantText(
              "s-verify",
              [
                "The 7 day report renders again (compare with the [before capture](C:\\Users\\dev\\.humanity\\screenshots\\s-verify\\" +
                  SHOT_BEFORE_NAME +
                  ")):",
                "",
                `![Reports, 7 days](C:\\Users\\dev\\.humanity\\screenshots\\s-verify\\${SHOT_NAME})`,
                "",
                "The fix is in [reports.ts:42](src/api/reports.ts:42), and `src/pages/Reports.tsx` now matches [docs/refunds-empty.png](docs/refunds-empty.png). `ReportTable` still renders rows without a `key` ([ReportTable.tsx:21](src/pages/ReportTable.tsx:21)). Want me to fix it?",
              ].join("\n"),
              -3,
            ),
            turnResult("s-verify", -3, 72_000),
          ],
          toolCalls: imageCardsWork.toolCalls,
          contextUsed: 52_000,
        }),
      ],
    },
    extra: {
      "Preview.screenshot": (payload: { readonly name: string }) =>
        value(payload.name === SHOT_BEFORE_NAME ? drawBeforeShot() : drawShot()),
      "Files.read": (payload: { readonly path: string }) =>
        value({
          _tag: "Image",
          path: payload.path,
          mimeType: "image/png",
          base64: drawEmptyState(),
          size: 48_000,
          version: `v-${payload.path}`,
        }),
    },
  }),
}

const drawNumbered = (label: string, color: string): string => {
  const canvas = document.createElement("canvas")
  canvas.width = 1440
  canvas.height = 2200
  const context = canvas.getContext("2d")
  if (context === null) return ""
  context.fillStyle = color
  context.fillRect(0, 0, 1440, 2200)
  context.fillStyle = "#ffffff"
  context.font = "600 96px system-ui"
  context.textAlign = "center"
  context.fillText(label, 720, 300)
  return canvas.toDataURL("image/png").split(",")[1] ?? ""
}

const OPTION_IMAGES: Readonly<Record<string, string>> = {
  "docs/screenshots/before.png": "#334155",
  "docs/screenshots/option-a.png": "#1d4ed8",
  "docs/screenshots/option-b.png": "#15803d",
}

const optionReads = toolTurn(
  "s-verify",
  ["option-b", "before", "option-a"].map((name) => ({
    id: `read-${name}`,
    name: "Read",
    input: { file_path: `docs/screenshots/${name}.png` },
    output: `Read image docs/screenshots/${name}.png`,
  })),
  -4,
)

export const agentImageLinks: Scenario = {
  path: "/projects/p-acme/sessions/s-verify",
  handlers: baseHandlers({
    projects,
    sessions: [cardsThread, ...backgroundThreads],
    files: IMAGE_FILES,
    views: {
      "s-verify": [
        snapshot({
          session: cardsThread,
          messages: [
            userText("s-verify", "What did it look like?", -9),
            assistantText("s-verify", "Like this: ![Empty](docs/refunds-empty.png)", -8),
            turnResult("s-verify", -8, 4_000),
            userText("s-verify", "Show me two options for the report page.", -5),
            ...optionReads.messages,
            assistantText(
              "s-verify",
              [
                "Both options are ready:",
                "",
                "- [Before](docs/screenshots/before.png)",
                "- [Option A](docs/screenshots/option-a.png)",
                "- [Option B](docs/screenshots/option-b.png)",
                "",
                "The change is in [reports.ts:42](src/api/reports.ts:42).",
              ].join("\n"),
              -3,
            ),
            turnResult("s-verify", -3, 72_000),
          ],
          toolCalls: optionReads.toolCalls,
          contextUsed: 52_000,
        }),
      ],
    },
    extra: {
      "Files.read": ({ path }: { readonly path: string }) =>
        value({
          _tag: "Image",
          path,
          mimeType: "image/png",
          base64: drawNumbered(
            path.slice(path.lastIndexOf("/") + 1),
            OPTION_IMAGES[path] ?? "#7c2d12",
          ),
          size: 48_000,
          version: `v-${path}`,
        }),
    },
  }),
}

export const settingsToolsPreview: Scenario = {
  path: "/projects/p-acme/sessions/s-verify",
  handlers: previewToolCards.handlers,
  after: () => openSettings("tools"),
}
