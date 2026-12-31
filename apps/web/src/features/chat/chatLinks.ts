import {
  type ChatMessage,
  type CommitSummary,
  type Forge,
  type ForgeAddress,
  FORGE_REPO,
  type ForgeLookup,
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

export type ForgeLinkKind =
  "pull" | "issue" | "commit" | "repo" | "file" | "branch" | "compare" | "release" | "run" | "other"

export interface ForgeLink {
  readonly forge: Forge
  readonly host: string
  readonly kind: ForgeLinkKind
  readonly repo: string
  readonly number: number | null
  readonly label: string
  readonly detail: string | null
}

const GITHUB_HOST = "github.com"
const GITLAB_HOST = "gitlab.com"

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

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

const httpUrl = (href: string): URL | undefined => {
  try {
    const url = new URL(href)
    return url.protocol === "https:" || url.protocol === "http:" ? url : undefined
  } catch {
    return undefined
  }
}

const LINES = /^#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?$/

const linesOf = (hash: string): string => {
  const match = LINES.exec(hash)
  if (match?.[1] === undefined) return ""
  return match[2] === undefined || match[2] === match[1]
    ? `:${match[1]}`
    : `:${match[1]}-${match[2]}`
}

type Page = Pick<ForgeLink, "kind" | "label"> & Partial<Pick<ForgeLink, "number" | "detail">>

const pageOf = (
  forge: Forge,
  repo: string,
  segments: ReadonlyArray<string>,
  hash: string,
): Page => {
  const [section, id, ...rest] = segments
  const other: Page = { kind: "other", label: repo }
  if (section === undefined) return { kind: "repo", label: repo }
  if (id === undefined) return other
  const tail = rest.join("/")
  const whole = segments.slice(1).join("/")
  if (section === (forge === "github" ? "pull" : "merge_requests") && NUMBER.test(id))
    return {
      kind: "pull",
      number: Number(id),
      label: `${repo}${forge === "github" ? "#" : "!"}${id}`,
    }
  if (section === "issues" && NUMBER.test(id))
    return { kind: "issue", number: Number(id), label: `${repo}#${id}` }
  if (section === "commit" && SHA.test(id))
    return { kind: "commit", label: `${repo}@${id.slice(0, 7)}` }
  if ((section === "blob" || section === "blame") && tail !== "") {
    const lines = linesOf(hash)
    return {
      kind: "file",
      label: `${tail.slice(tail.lastIndexOf("/") + 1)}${lines}`,
      detail: `${tail}${lines}`,
    }
  }
  if (section === "tree") return { kind: "branch", label: `${repo}@${whole}`, detail: whole }
  if (section === "compare") return { kind: "compare", label: whole, detail: whole }
  if (section === "releases") {
    const tag = forge === "gitlab" ? whole : id === "tag" ? tail : ""
    return tag === "" ? other : { kind: "release", label: `${repo} ${tag}`, detail: tag }
  }
  const run = forge === "github" ? (section === "actions" && id === "runs" ? rest[0] : "") : id
  if (run !== undefined && NUMBER.test(run)) {
    if (forge === "github") return { kind: "run", label: `Run ${run}` }
    if (section === "pipelines") return { kind: "run", label: `Pipeline ${run}` }
    if (section === "jobs") return { kind: "run", label: `Job ${run}` }
  }
  return other
}

export const parseForgeLink = (href: string): ForgeLink | undefined => {
  const url = httpUrl(href)
  if (url === undefined) return undefined
  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  const segments = url.pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map(decoded)
  const linked = (forge: Forge, repo: string, page: ReadonlyArray<string>): ForgeLink => ({
    forge,
    host: url.host.toLowerCase().replace(/^www\./, ""),
    repo,
    number: null,
    detail: null,
    ...pageOf(forge, repo, page, url.hash),
  })
  if (host === GITHUB_HOST) {
    const [owner, name, ...page] = segments
    if (owner === undefined || name === undefined) return undefined
    if (GITHUB_RESERVED.has(owner.toLowerCase())) return undefined
    return linked("github", `${owner}/${name.replace(/\.git$/, "")}`, page)
  }
  const dash = segments.indexOf("-")
  if (dash >= 2) {
    const page = segments.slice(dash + 1)
    if (page.length === 0) return undefined
    return linked("gitlab", segments.slice(0, dash).join("/"), page)
  }
  if (host === GITLAB_HOST && segments.length >= 2) {
    const [first = ""] = segments
    if (GITLAB_RESERVED.has(first.toLowerCase())) return undefined
    return linked("gitlab", segments.join("/").replace(/\.git$/, ""), [])
  }
  return undefined
}

export const onKnownForge = ({ host }: ForgeLink): boolean =>
  host === GITHUB_HOST || host === GITLAB_HOST

export const forgeLookupOf = (link: ForgeLink): ForgeLookup | undefined => {
  const at: ForgeAddress = { forge: link.forge, host: link.host, repo: link.repo }
  if (!FORGE_REPO.test(link.repo) || link.repo.length > 300) return undefined
  if (link.kind === "repo") return { _tag: "repo", at }
  if ((link.kind === "pull" || link.kind === "issue") && link.number !== null && link.number > 0)
    return { _tag: "item", at, kind: link.kind, number: link.number }
  return undefined
}

export const forgeItemUrl = (
  home: ForgeAddress,
  symbol: "#" | "!",
  number: number,
  repo = home.repo,
): string | undefined => {
  if (home.forge === "github")
    return symbol === "#" ? `https://${home.host}/${repo}/issues/${number}` : undefined
  return `https://${home.host}/${repo}/-/${symbol === "#" ? "issues" : "merge_requests"}/${number}`
}

export const sameForgeItem = (a: ForgeLink, b: ForgeLink): boolean =>
  a.forge === b.forge &&
  a.host === b.host &&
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
      : root !== "" &&
          unescapedRootLower !== rootLower &&
          lower.startsWith(`${unescapedRootLower}/`)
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

const mediaKey = (source: LocalImageSource): string =>
  source._tag === "screenshot" ? `shot:${source.name}` : `file:${source.path}`

const MENTION = /(!?)\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))|`([^`\n]+)`/g

const mentionedImages = (
  reply: ReadonlyArray<ReplyPart>,
  parse: (raw: string) => LocalImageSource | undefined,
) => {
  const embedded = new Set<string>()
  const linked = new Map<string, string | undefined>()
  for (const part of reply) {
    if (part._tag !== "text") continue
    for (const [, bang, text = "", angled, plain, code] of part.text
      .replace(/^ {0,3}```[\s\S]*?^ {0,3}```/gm, "")
      .matchAll(MENTION)) {
      const raw = (angled ?? plain ?? code ?? "").trim()
      const source = parse(fileUrlPath(raw) ?? raw)
      if (source === undefined) continue
      const key = mediaKey(source)
      if (bang === "!") embedded.add(key)
      else linked.set(key, linked.get(key) ?? (text.replaceAll("`", "").trim() || undefined))
    }
  }
  return { embedded, linked }
}

const screenshotDetailOf = (output: string): string | undefined => {
  const firstLine = output.split("\n", 1)[0]?.trim() ?? ""
  const dims = /\b(\d{2,5}[×x]\d{2,5})\b/.exec(firstLine)?.[1]
  return dims
}

export const turnMediaOf = (
  steps: ReadonlyArray<
    | { readonly _tag: "text" | "thinking" }
    | {
        readonly _tag: "tool"
        readonly toolUseId: string
        readonly toolName: string
        readonly input: unknown
      }
  >,
  toolCalls: Readonly<Record<string, ToolCall>>,
  reply: ReadonlyArray<ReplyPart>,
  sessionId: string,
  folder: string,
  index?: FileIndex,
): ReadonlyArray<TurnMediaItem> => {
  const { embedded, linked } = mentionedImages(reply, (raw) =>
    parseLocalImage(raw, sessionId, folder, index),
  )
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
      const key = mediaKey(parsed)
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
  const order = [...linked.keys()]
  const placeOf = ({ key }: TurnMediaItem) => (linked.has(key) ? order.indexOf(key) : order.length)
  return items
    .map((item) => ({ ...item, label: linked.get(item.key) ?? item.label }))
    .sort((a, b) => placeOf(a) - placeOf(b))
}

export const remoteImageAddress = (src: string, page = location.origin): string | undefined => {
  if (!URL.canParse(src, page)) return undefined
  const url = new URL(src, page)
  if (url.origin === page) return undefined
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined
}
