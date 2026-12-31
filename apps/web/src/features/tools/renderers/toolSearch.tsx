import { HUMANITY_MCP_SERVER } from "@humanity/contracts"
import { Plug, Search } from "lucide-react"
import { BrandMark } from "@/components/brand/BrandMark"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
import { said, type ToolRenderer } from "../registry.ts"
import { toolSearch } from "../toolSearch.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

function AppLogo({ server }: { readonly server: string }) {
  if (server === HUMANITY_MCP_SERVER) return <BrandMark />
  if (server === "github") return <GitHubIcon />
  if (server === "gitlab") return <GitLabIcon />
  return <Plug />
}

const SHOWN = 3

const listed = (names: ReadonlyArray<string>) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

export const toolSearchRenderer: ToolRenderer = {
  name: "Tool search",
  match: (toolName) => toolName === "ToolSearch",
  Icon: ({ input, call }) => {
    const [app] = toolSearch(input, call?.output).apps
    return app === undefined ? <Search /> : <AppLogo server={app.server} />
  },
  Summary: ({ input, call, state }) => {
    const { apps, tools, words } = toolSearch(input, call?.output)
    const verb = said(state, { doing: "Searching", done: "Searched", asked: "Search" })
    const names = tools.map((tool) => tool.label)
    const rest = names.length - SHOWN
    return (
      <Line
        verb={
          apps.length === 0
            ? `${verb} tools`
            : `${verb} ${listed(apps.map((app) => app.name))} tools`
        }
      >
        <span className="truncate">
          {names.length === 0
            ? words === undefined
              ? ""
              : `“${words}”`
            : `${names.slice(0, SHOWN).join(", ")}${rest > 0 ? ` +${rest}` : ""}`}
        </span>
      </Line>
    )
  },
  Detail: ({ input, call }) => {
    const { tools } = toolSearch(input, call?.output)
    const output = call?.output
    if (output == null) return null
    if (output.isError || tools.length === 0) {
      return (
        <DetailSection label={output.isError ? "Error" : "Result"}>
          <OutputText text={output.content} error={output.isError} />
        </DetailSection>
      )
    }
    return (
      <DetailSection label="Tools found">
        <ul className="flex flex-col gap-1">
          {tools.map((tool) => (
            <li
              key={`${tool.server ?? ""} ${tool.label}`}
              className="flex min-w-0 items-center gap-2 [&_svg]:size-3.5"
            >
              {tool.server === undefined ? <Search /> : <AppLogo server={tool.server} />}
              <span className="truncate">{tool.label}</span>
            </li>
          ))}
        </ul>
      </DetailSection>
    )
  },
}
