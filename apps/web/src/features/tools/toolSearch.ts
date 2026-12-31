import { HUMANITY_MCP_SERVER, parseMcpToolName, type ToolCall } from "@humanity/contracts"
import { stringField } from "./inputs.ts"

export interface FoundTool {
  readonly server: string | undefined
  readonly label: string
}

export interface FoundApp {
  readonly server: string
  readonly name: string
  readonly tools: number
}

const NAME = /^[A-Za-z][\w.-]*$/
const SELECT = "select:"

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const spaced = (text: string) => text.replaceAll(/[_-]+/g, " ").trim()

const foundTool = (name: string): FoundTool => {
  const parsed = parseMcpToolName(name)
  return parsed === undefined
    ? { server: undefined, label: name }
    : {
        server: parsed.server,
        label: spaced(parsed.tool).replaceAll(/\b(?:pr|ci)\b/g, (word) => word.toUpperCase()),
      }
}

const APP_NAMES: Readonly<Record<string, string>> = {
  [HUMANITY_MCP_SERVER]: "Humanity",
  github: "GitHub",
  gitlab: "GitLab",
}

const appName = (server: string): string =>
  APP_NAMES[server] ?? capital(spaced(server.replace(/^claude_ai_/, "")))

export const toolSearch = (input: unknown, output: ToolCall["output"] | undefined) => {
  const query = stringField(input, "query")?.trim() ?? ""
  const picked = query.startsWith(SELECT)
  const answered =
    output == null || output.isError
      ? []
      : output.content
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => NAME.test(line))
  const asked = picked
    ? query
        .slice(SELECT.length)
        .split(",")
        .map((name) => name.trim())
        .filter((name) => NAME.test(name))
    : []
  const tools = [...new Set(answered.length > 0 ? answered : asked)].map(foundTool)
  const apps: Array<FoundApp> = []
  for (const { server } of tools) {
    if (server === undefined) continue
    const at = apps.findIndex((app) => app.server === server)
    const app = apps[at]
    if (app === undefined) apps.push({ server, name: appName(server), tools: 1 })
    else apps[at] = { ...app, tools: app.tools + 1 }
  }
  return { words: picked ? undefined : query === "" ? undefined : query, tools, apps }
}
