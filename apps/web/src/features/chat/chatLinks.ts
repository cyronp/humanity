import {
  type ChatMessage,
  type CommitSummary,
  type Forge,
  HUMANITY_MCP_SERVER,
  imageMimeTypeOf,
  isScreenshotName,
  localUrlRanges,
  localUrls,
  type OfferedUrl,
  parseMcpToolName,
  parseThreadHref,
  type ReplyPart,
  screenshotNameIn,
  type ToolCall,
  trimTrailing,
  workspacePathProblem,
} from "@humanity/contracts"

export type ForgeLinkKind = "pull" | "issue" | "commit" | "repo" | "other"

export interface ForgeLink {
  readonly forge: Forge
  readonly kind: ForgeLinkKind
  readonly repo: string
  readonly number: number | null
  readonly label: string
}

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"])
const GITLAB_HOSTS = new Set(["gitlab.com", "www.gitlab.com"])

const GITHUB_RESERVED = new Set([
  "about",
  "apps",
  "codespaces",
  "collections",
  "contact",
  "enterprise",
  "explore",
  "features",
  "issues",
  "login",
  "logout",
  "marketplace",
  "new",
  "notifications",
  "orgs",
  "organizations",
  "pricing",
  "pulls",
  "search",
  "security",
  "settings",
  "signup",
  "site",
  "sponsors",
  "topics",
  "users",
])

const GITLAB_RESERVED = new Set([
  "admin",
  "dashboard",
  "explore",
  "groups",
  "help",
  "projects",
  "search",
  "users",
])

const NUMBER = /^\d+$/
const SHA = /^[0-9a-f]{7,40}$/i

const httpUrl = (href: string): URL | undefined => {
  try {
    const url = new URL(href)
    return url.protocol === "https:" || url.protocol === "http:" ? url : undefined
  } catch {
    return undefined
  }
}

const item = (
  forge: Forge,
  repo: string,
  section: string | undefined,
  id: string | undefined,
  pull: string,
): ForgeLink => {
  if (section === undefined) return { forge, kind: "repo", repo, number: null, label: repo }
  if (section === pull && id !== undefined && NUMBER.test(id)) {
    const symbol = forge === "github" ? "#" : "!"
    return { forge, kind: "pull", repo, number: Number(id), label: `${repo}${symbol}${id}` }
  }
  if (section === "issues" && id !== undefined && NUMBER.test(id))
    return { forge, kind: "issue", repo, number: Number(id), label: `${repo}#${id}` }
  if (section === "commit" && id !== undefined && SHA.test(id))
    return { forge, kind: "commit", repo, number: null, label: `${repo}@${id.slice(0, 7)}` }
  return { forge, kind: "other", repo, number: null, label: repo }
}

export const parseForgeLink = (href: string): ForgeLink | undefined => {
  const url = httpUrl(href)
  if (url === undefined) return undefined
  const host = url.hostname.toLowerCase()
  const segments = url.pathname.split("/").filter((segment) => segment !== "")
  if (GITHUB_HOSTS.has(host)) {
    const [owner, name, section, id] = segments
    if (owner === undefined || name === undefined) return undefined
    if (GITHUB_RESERVED.has(owner.toLowerCase())) return undefined
    return item("github", `${owner}/${name.replace(/\.git$/, "")}`, section, id, "pull")
  }
  const dash = segments.indexOf("-")
  if (dash >= 2) {
    const repo = segments.slice(0, dash).join("/")
    const section = segments[dash + 1]
    if (section === undefined) return undefined
    return item("gitlab", repo, section, segments[dash + 2], "merge_requests")
  }
  if (GITLAB_HOSTS.has(host) && segments.length >= 2) {
    const [first = ""] = segments
    if (GITLAB_RESERVED.has(first.toLowerCase())) return undefined
    return item("gitlab", segments.join("/").replace(/\.git$/, ""), undefined, undefined, "")
  }
  return undefined
}

export const sameForgeItem = (a: ForgeLink, b: ForgeLink): boolean =>
  a.forge === b.forge &&
  a.kind === b.kind &&
  a.number === b.number &&
  a.repo.toLowerCase() === b.repo.toLowerCase()

const withoutProtocol = (href: string) => href.replace(/^https?:\/\//i, "").replace(/\/$/, "")

export const showsItsAddress = (text: string, href: string): boolean =>
  withoutProtocol(text.trim()) === withoutProtocol(href)

export const wholeLocalUrl = (text: string): string | undefined => {
  const trimmed = text.trim()
  const [range, ...rest] = localUrlRanges(trimmed)
  if (range === undefined || rest.length > 0) return undefined
  return range.start === 0 && range.end === trimmed.length ? range.url : undefined
}

export interface FileReference {
  readonly path: string
  readonly line: number | null
}

const REFERENCE = /^(.+?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::\d+)?(?:-\d+)?)?$/

export const parseFileReference = (raw: string): FileReference | undefined =>
  /\s/.test(raw.trim()) ? undefined : parseLinkedFile(raw)

export const parseLinkedFile = (raw: string): FileReference | undefined => {
  const text = raw.trim()
  if (text === "" || text.length > 400 || text.includes("://")) return undefined
  const match = REFERENCE.exec(text)
  if (match === null) return undefined
  const path = (match[1] ?? "").replace(/\\/g, "/").replace(/^\.\//, "")
  if (path === "" || path.endsWith("/")) return undefined
  const name = path.slice(path.lastIndexOf("/") + 1)
  if (!path.includes("/") && !name.slice(1).includes(".")) return undefined
  const line = match[2] ?? match[3]
  return { path, line: line === undefined ? null : Math.max(1, Number(line)) }
}

export interface FileIndex {
  readonly files: ReadonlySet<string>
  readonly byName: ReadonlyMap<string, ReadonlyArray<string>>
}

export const indexFiles = (files: ReadonlyArray<string>): FileIndex => {
  const byName = new Map<string, Array<string>>()
  for (const file of files) {
    const name = file.slice(file.lastIndexOf("/") + 1)
    const same = byName.get(name)
    if (same === undefined) byName.set(name, [file])
    else same.push(file)
  }
  return { files: new Set(files), byName }
}

const folderKey = (path: string) => trimTrailing(path.replace(/\\/g, "/"), "/")

export const resolveFile = (path: string, index: FileIndex, folder: string): string | undefined => {
  const root = folderKey(folder)
  const inside =
    root !== "" && path.toLowerCase().startsWith(`${root.toLowerCase()}/`)
      ? path.slice(root.length + 1)
      : path
  if (index.files.has(inside)) return inside
  if (/^([a-z]:)?\//i.test(inside)) return undefined
  const name = inside.slice(inside.lastIndexOf("/") + 1)
  const candidates = (index.byName.get(name) ?? []).filter((file) => file.endsWith(`/${inside}`))
  return candidates.length === 1 ? candidates[0] : undefined
}

export const looksLikeCommit = (text: string): boolean => SHA.test(text.trim())

export const findCommit = (
  commits: ReadonlyArray<CommitSummary>,
  text: string,
): CommitSummary | undefined => {
  const prefix = text.trim().toLowerCase()
  if (!SHA.test(prefix)) return undefined
  const found = commits.filter((commit) => commit.hash.toLowerCase().startsWith(prefix))
  return found.length === 1 ? found[0] : undefined
}

export const agentTextOffers = (messages: ReadonlyArray<ChatMessage>): ReadonlyArray<OfferedUrl> =>
  messages.flatMap((message) =>
    message.content._tag !== "assistant"
      ? []
      : message.content.blocks.flatMap((block) =>
          block._tag === "text"
            ? localUrls(block.text).map((url) => ({ url, seenAt: message.createdAt }))
            : [],
        ),
  )

export const FILE_LINK = "https://file.humanity.invalid/"

interface MarkdownNode {
  readonly type: string
  url?: string
  readonly children?: ReadonlyArray<MarkdownNode>
}

const hasScheme = (url: string) => /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[a-z]:[\\/]/i.test(url)

const namesFile = (url: string) =>
  url !== "" &&
  !url.startsWith("#") &&
  !url.startsWith("//") &&
  !hasScheme(url) &&
  parseThreadHref(url) === undefined

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

const fileUrlPath = (url: string): string | undefined => {
  if (!/^file:/i.test(url) || !URL.canParse(url)) return undefined
  const { host, pathname, hash } = new URL(url)
  const path = decoded(pathname)
  return (host === "" ? path.replace(/^\/(?=[a-z]:)/i, "") : `//${host}${path}`) + hash
}

const markFileLinks = (node: MarkdownNode) => {
  if (
    (node.type === "link" || node.type === "image" || node.type === "definition") &&
    typeof node.url === "string"
  ) {
    const url = node.url.trim()
    const file = fileUrlPath(url) ?? (namesFile(url) ? url : undefined)
    if (file !== undefined) node.url = FILE_LINK + encodeURIComponent(file)
  }
  for (const child of node.children ?? []) markFileLinks(child)
}

export const remarkFileLinks = () => markFileLinks

export const fileLinkTarget = (href: string): string | undefined => {
  if (!href.startsWith(FILE_LINK)) return undefined
  try {
    return decodeURIComponent(new URL(href).pathname.slice(1))
  } catch {
    return undefined
  }
}

export type LocalImageSource =
  | { readonly _tag: "screenshot"; readonly name: string; readonly displayPath: string }
  | { readonly _tag: "workspace"; readonly path: string; readonly displayPath: string }

const TIMESTAMP_SCREENSHOT = /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[0-9a-f]{8}\.png$/i

const stripQueryAndHash = (value: string): string => value.split(/[?#]/, 1)[0] ?? value

const normalizePath = (value: string): string =>
  stripQueryAndHash(value).trim().replace(/\\/g, "/").replace(/^\.\//, "")

const insideWorktree = (normalized: string, folder: string): string | undefined => {
  const root = folderKey(folder)
  const lower = normalized.toLowerCase()
  const rootLower = root.toLowerCase()
  // CommonMark unescapes `\.` inside destinations (e.g. `\.humanity` -> `.humanity`).
  const unescapedRootLower = rootLower.replace(/\/\./g, ".")
  const inside =
    root !== "" && lower.startsWith(`${rootLower}/`)
      ? normalized.slice(root.length + 1)
      : root !== "" && unescapedRootLower !== rootLower && lower.startsWith(`${unescapedRootLower}/`)
        ? normalized.slice(unescapedRootLower.length + 1)
        : normalized
  return workspacePathProblem(inside) === undefined ? inside : undefined
}

export const isDisplayableImagePath = (path: string): boolean => {
  const normalized = normalizePath(path).toLowerCase()
  return imageMimeTypeOf(normalized) !== undefined || normalized.endsWith(".svg")
}

export const resolveWorkspacePath = (
  path: string,
  folder: string,
  index?: FileIndex,
): string | undefined => {
  const normalized = normalizePath(path)
  if (normalized === "") return undefined
  if (index !== undefined) {
    const known = resolveFile(normalized, index, folder)
    if (known !== undefined) return known
  }
  return insideWorktree(normalized, folder)
}

export const parseScreenshotPath = (raw: string, sessionId: string): string | undefined => {
  const normalized = normalizePath(raw)
  if (normalized === "") return undefined
  const slash = normalized.lastIndexOf("/")
  const name = slash === -1 ? normalized : normalized.slice(slash + 1)
  if (!isScreenshotName(name)) return undefined
  if (slash === -1) return TIMESTAMP_SCREENSHOT.test(name) ? name : undefined
  const dir = normalized.slice(0, slash).toLowerCase()
  const marker = `screenshots/${sessionId.toLowerCase()}`
  return dir === marker || dir.endsWith(`/${marker}`) ? name : undefined
}

export const parseLocalImage = (
  raw: string,
  sessionId: string,
  folder: string,
  index?: FileIndex,
): LocalImageSource | undefined => {
  const normalized = normalizePath(raw)
  if (normalized === "" || normalized.includes("://")) return undefined
  const screenshot = parseScreenshotPath(normalized, sessionId)
  if (screenshot !== undefined) {
    return { _tag: "screenshot", name: screenshot, displayPath: normalized }
  }
  if (!isDisplayableImagePath(normalized)) return undefined
  const workspacePath = resolveWorkspacePath(normalized, folder, index)
  if (workspacePath === undefined) return undefined
  return { _tag: "workspace", path: workspacePath, displayPath: workspacePath }
}

export interface TurnMediaItem {
  readonly key: string
  readonly source: LocalImageSource
  readonly label: string
  readonly detail?: string | undefined
}

const markdownImageTargets = (text: string): ReadonlyArray<string> => {
  const targets: Array<string> = []
  const pattern = /!\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g
  for (const match of text.matchAll(pattern)) {
    const raw = (match[1] ?? match[2] ?? "").trim()
    if (raw !== "") targets.push(fileUrlPath(raw) ?? raw)
  }
  return targets
}

const screenshotDetailOf = (output: string): string | undefined => {
  const firstLine = output.split("\n", 1)[0]?.trim() ?? ""
  const dims = /\b(\d{2,5}[×x]\d{2,5})\b/.exec(firstLine)?.[1]
  return dims
}

export const turnMediaOf = (
  steps: ReadonlyArray<
    | { readonly _tag: "text" | "thinking" }
    | { readonly _tag: "tool"; readonly toolUseId: string; readonly toolName: string; readonly input: unknown }
  >,
  toolCalls: Readonly<Record<string, ToolCall>>,
  reply: ReadonlyArray<ReplyPart>,
  sessionId: string,
  folder: string,
  index?: FileIndex,
): ReadonlyArray<TurnMediaItem> => {
  const embedded = new Set<string>()
  for (const part of reply) {
    if (part._tag !== "text") continue
    for (const raw of markdownImageTargets(part.text)) {
      const parsed = parseLocalImage(raw, sessionId, folder, index)
      if (parsed !== undefined) {
        embedded.add(parsed._tag === "screenshot" ? `shot:${parsed.name}` : `file:${parsed.path}`)
      }
    }
  }
  const seen = new Set<string>()
  const items: Array<TurnMediaItem> = []
  for (const step of steps) {
    if (step._tag !== "tool") continue
    const call = toolCalls[step.toolUseId]
    if (call?.output == null || call.output.isError) continue
    const parsedMcp = parseMcpToolName(step.toolName)
    if (parsedMcp?.server === HUMANITY_MCP_SERVER && parsedMcp.tool === "preview_screenshot") {
      const name = screenshotNameIn(call.output.content)
      if (name === undefined) continue
      const key = `shot:${name}`
      if (seen.has(key) || embedded.has(key)) continue
      seen.add(key)
      const selector =
        typeof step.input === "object" &&
        step.input !== null &&
        typeof (step.input as Record<string, unknown>)["selector"] === "string"
          ? ((step.input as Record<string, unknown>)["selector"] as string).trim()
          : ""
      items.push({
        key,
        source: { _tag: "screenshot", name, displayPath: name },
        label: selector !== "" ? `Screenshot · ${selector}` : "Screenshot",
        detail: screenshotDetailOf(call.output.content),
      })
      continue
    }
    if (step.toolName === "Read") {
      const filePath =
        typeof step.input === "object" &&
        step.input !== null &&
        typeof (step.input as Record<string, unknown>)["file_path"] === "string"
          ? ((step.input as Record<string, unknown>)["file_path"] as string)
          : undefined
      if (filePath === undefined) continue
      const parsed = parseLocalImage(filePath, sessionId, folder, index)
      if (parsed === undefined) continue
      const key = parsed._tag === "screenshot" ? `shot:${parsed.name}` : `file:${parsed.path}`
      if (seen.has(key) || embedded.has(key)) continue
      seen.add(key)
      const basename = parsed.displayPath.slice(parsed.displayPath.lastIndexOf("/") + 1)
      items.push({
        key,
        source: parsed,
        label: basename || parsed.displayPath,
        detail: parsed._tag === "workspace" ? parsed.path : undefined,
      })
    }
  }
  return items
}

export const remoteImageAddress = (src: string, page = location.origin): string | undefined => {
  if (!URL.canParse(src, page)) return undefined
  const url = new URL(src, page)
  if (url.origin === page) return undefined
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined
}
