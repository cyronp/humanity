import { type ChatMessage, type CommitSummary, threadHref } from "@humanity/contracts"
import { type ComponentProps, createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { type defaultComponents, defaultRemarkPlugins, Streamdown } from "streamdown"
import { describe, expect, it } from "vitest"
import {
  agentTextOffers,
  FILE_LINK,
  fileLinkTarget,
  findCommit,
  forgeLookupOf,
  indexFiles,
  looksLikeCommit,
  parseFileReference,
  parseForgeLink,
  parseLinkedFile,
  remarkFileLinks,
  resolveFile,
  sameForgeItem,
  showsItsAddress,
  wholeLocalUrl,
} from "@/features/chat/chatLinks"

describe("a link to a forge", () => {
  it("reads GitHub's pull requests, issues, commits and repositories", () => {
    expect(parseForgeLink("https://github.com/acme/app/pull/42/files")).toEqual({
      host: "github.com",
      detail: null,
      forge: "github",
      kind: "pull",
      repo: "acme/app",
      number: 42,
      label: "acme/app#42",
    })
    expect(parseForgeLink("https://github.com/acme/app/issues/7")?.label).toBe("acme/app#7")
    expect(parseForgeLink("https://github.com/acme/app/commit/a1b2c3d4e5f6")?.label).toBe(
      "acme/app@a1b2c3d",
    )
    expect(parseForgeLink("https://github.com/acme/app.git")?.kind).toBe("repo")
    expect(parseForgeLink("https://github.com/acme/app/pull/new")?.kind).toBe("other")
  })

  it("reads GitLab's merge requests, on gitlab.com or a GitLab of its own", () => {
    expect(parseForgeLink("https://gitlab.com/acme/app/-/merge_requests/3")?.label).toBe(
      "acme/app!3",
    )
    expect(parseForgeLink("https://git.acme.dev/group/sub/app/-/issues/12")).toMatchObject({
      forge: "gitlab",
      kind: "issue",
      repo: "group/sub/app",
    })
    expect(parseForgeLink("https://gitlab.com/group/app")?.kind).toBe("repo")
  })

  it("reads files, branches, comparisons, releases and runs", () => {
    const read = (path: string) => {
      const link = parseForgeLink(`https://github.com/acme/app/${path}`)
      return [link?.kind, link?.label]
    }
    expect(read("blob/main/src/x.ts#L10-L20")).toEqual(["file", "x.ts:10-20"])
    expect(read("blob/main/src/x.ts#L10")).toEqual(["file", "x.ts:10"])
    expect(read("tree/feat/x")).toEqual(["branch", "acme/app@feat/x"])
    expect(read("compare/main...feat/x")).toEqual(["compare", "main...feat/x"])
    expect(read("releases/tag/v1.2.0")).toEqual(["release", "acme/app v1.2.0"])
    expect(read("actions/runs/123/job/4")).toEqual(["run", "Run 123"])
    const gitlab = parseForgeLink("https://git.acme.dev/team/app/-/pipelines/9")
    expect([gitlab?.kind, gitlab?.label, gitlab?.host]).toEqual([
      "run",
      "Pipeline 9",
      "git.acme.dev",
    ])
  })

  it("asks only for repositories, issues and pull requests", () => {
    const lookup = (href: string) => {
      const link = parseForgeLink(href)
      return link === undefined ? undefined : forgeLookupOf(link)
    }
    const at = { forge: "github", host: "github.com", repo: "acme/app" }
    expect(lookup("https://www.github.com/acme/app")).toEqual({ _tag: "repo", at })
    expect(lookup("https://github.com/acme/app/pull/4")).toEqual({
      _tag: "item",
      at,
      kind: "pull",
      number: 4,
    })
    expect(lookup("https://github.com/acme/app/tree/main")).toBeUndefined()
  })

  it("leaves other sites and the forge's own pages alone", () => {
    expect(parseForgeLink("https://github.com/acme")).toBeUndefined()
    expect(parseForgeLink("https://github.com/settings/tokens")).toBeUndefined()
    expect(parseForgeLink("https://gitlab.com/explore/projects")).toBeUndefined()
    expect(parseForgeLink("https://example.com/acme/app/pull/42")).toBeUndefined()
    expect(parseForgeLink("javascript:alert(1)//github.com/a/b/pull/1")).toBeUndefined()
    expect(parseForgeLink("not a url")).toBeUndefined()
  })

  it("matches the thread's pull request whatever the address's case or page", () => {
    const own = parseForgeLink("https://github.com/Acme/App/pull/42")
    const said = parseForgeLink("https://github.com/acme/app/pull/42/files")
    const other = parseForgeLink("https://github.com/acme/app/pull/43")
    expect(own !== undefined && said !== undefined && sameForgeItem(own, said)).toBe(true)
    expect(own !== undefined && other !== undefined && sameForgeItem(own, other)).toBe(false)
  })

  it("shortens a link only when its text is its address", () => {
    expect(showsItsAddress("https://github.com/a/b/pull/1", "https://github.com/a/b/pull/1")).toBe(
      true,
    )
    expect(showsItsAddress("github.com/a/b/pull/1/", "https://github.com/a/b/pull/1")).toBe(true)
    expect(showsItsAddress("the pull request", "https://github.com/a/b/pull/1")).toBe(false)
  })
})

describe("a local address", () => {
  it("is found only when it is the whole text", () => {
    expect(wholeLocalUrl("http://localhost:5173")).toBe("http://localhost:5173/")
    expect(wholeLocalUrl(" http://127.0.0.1:3000/app ")).toBe("http://127.0.0.1:3000/app")
    expect(wholeLocalUrl("open http://localhost:5173")).toBeUndefined()
    expect(wholeLocalUrl("https://example.com")).toBeUndefined()
  })

  it("is offered to the Browser when the agent says it", () => {
    const message: ChatMessage = {
      id: "m1",
      sessionId: "s1" as ChatMessage["sessionId"],
      createdAt: "2026-11-29T10:00:00.000Z",
      content: {
        _tag: "assistant",
        parentToolUseId: null,
        blocks: [
          { _tag: "thinking", text: "http://localhost:1111" },
          { _tag: "text", text: "The app runs at http://localhost:5173." },
        ],
      },
    }
    expect(agentTextOffers([message])).toEqual([
      { url: "http://localhost:5173/", seenAt: "2026-11-29T10:00:00.000Z" },
    ])
  })
})

describe("a file the agent names", () => {
  it("reads a path with its line, in the forms agents write", () => {
    expect(parseFileReference("src/app.ts")).toEqual({ path: "src/app.ts", line: null })
    expect(parseFileReference("src/app.ts:42")).toEqual({ path: "src/app.ts", line: 42 })
    expect(parseFileReference("src/app.ts:42:7")).toEqual({ path: "src/app.ts", line: 42 })
    expect(parseFileReference("src/app.ts#L10-L20")).toEqual({ path: "src/app.ts", line: 10 })
    expect(parseFileReference("./README.md")).toEqual({ path: "README.md", line: null })
    expect(parseFileReference("src\\win\\path.ts")).toEqual({ path: "src/win/path.ts", line: null })
  })

  it("is not taken for code that only looks like one", () => {
    expect(parseFileReference("npm run test")).toBeUndefined()
    expect(parseFileReference("useState")).toBeUndefined()
    expect(parseFileReference(".env")).toBeUndefined()
    expect(parseFileReference("src/")).toBeUndefined()
    expect(parseFileReference("https://example.com/a.ts")).toBeUndefined()
  })

  it("is found in the thread's folder, by its path or a unique end of it", () => {
    const index = indexFiles(["src/app.ts", "src/chat/Markdown.tsx", "a/index.ts", "b/index.ts"])
    expect(resolveFile("src/app.ts", index, "C:\\work\\repo")).toBe("src/app.ts")
    expect(resolveFile("chat/Markdown.tsx", index, "/work/repo")).toBe("src/chat/Markdown.tsx")
    expect(resolveFile("Markdown.tsx", index, "/work/repo")).toBe("src/chat/Markdown.tsx")
    expect(resolveFile("index.ts", index, "/work/repo")).toBeUndefined()
    expect(resolveFile("C:/work/repo/src/app.ts", index, "C:\\work\\repo")).toBe("src/app.ts")
    expect(resolveFile("/elsewhere/src/app.ts", index, "/work/repo")).toBeUndefined()
    expect(resolveFile("src/missing.ts", index, "/work/repo")).toBeUndefined()
  })
})

describe("a commit the agent names", () => {
  const commit = (hash: string): CommitSummary => ({
    hash,
    shortHash: hash.slice(0, 7),
    subject: "feat: thing",
    author: "A",
    committedAt: "2026-11-29T10:00:00.000Z",
    files: 1,
    insertions: 1,
    deletions: 0,
    pushed: false,
    url: null,
    avatarUrl: null,
  })

  it("matches one commit of the branch by its hash's start", () => {
    const commits = [commit("a1b2c3d4e5f60718"), commit("a1b2c3e000000000")]
    expect(looksLikeCommit("a1b2c3d")).toBe(true)
    expect(looksLikeCommit("main")).toBe(false)
    expect(findCommit(commits, "A1B2C3D")?.hash).toBe("a1b2c3d4e5f60718")
    expect(findCommit(commits, "a1b2c3")).toBeUndefined()
    expect(findCommit(commits, "ffffff0")).toBeUndefined()
  })
})

describe("links in the agent's markdown", () => {
  const hrefs = (markdown: string) => {
    const seen: Array<string> = []
    renderToStaticMarkup(
      createElement(
        Streamdown,
        {
          mode: "static",
          remarkPlugins: [...Object.values(defaultRemarkPlugins), remarkFileLinks],
          components: {
            a: (props: ComponentProps<typeof defaultComponents.a>) => {
              seen.push(props.href ?? "")
              return null
            },
          },
        },
        markdown,
      ),
    )
    return seen
  }

  it("keeps a link to a file of the thread, which the sanitizer would drop", () => {
    const [file, web] = hrefs("See [app.ts](src/app.ts#L4) and [docs](https://example.com).")
    expect(file?.startsWith(FILE_LINK)).toBe(true)
    expect(fileLinkTarget(file ?? "")).toBe("src/app.ts#L4")
    expect(web).toBe("https://example.com/")
  })

  it("opens a file: address inside the thread's folder, on Windows and elsewhere", () => {
    const index = indexFiles(["src/app.ts"])
    const opened = (address: string, folder: string) => {
      const [href = ""] = hrefs(`See [app.ts](${address}).`)
      const reference = parseLinkedFile(fileLinkTarget(href) ?? "")
      return reference && { ...reference, path: resolveFile(reference.path, index, folder) }
    }
    const app = { path: "src/app.ts", line: null }
    expect(opened("file:///C:/work/repo/src/app.ts", "C:\\work\\repo")).toEqual(app)
    expect(opened("file:///c%3A/work/repo/src/app.ts#L4", "C:\\work\\repo")).toEqual({
      ...app,
      line: 4,
    })
    expect(opened("file:///C:/My%20Work/repo/src/app.ts", "C:\\My Work\\repo")).toEqual(app)
    expect(opened("file:///work/repo/src/app.ts:9", "/work/repo")).toEqual({ ...app, line: 9 })
    expect(opened("file:///elsewhere/src/app.ts", "/work/repo")?.path).toBeUndefined()
    expect(opened("file://server/share/src/app.ts", "/share")?.path).toBeUndefined()
  })

  it("never shows a file: address as blocked, and still blocks a script", () => {
    const html = (markdown: string) =>
      renderToStaticMarkup(
        createElement(
          Streamdown,
          {
            mode: "static",
            remarkPlugins: [...Object.values(defaultRemarkPlugins), remarkFileLinks],
          },
          markdown,
        ),
      )
    expect(html("[app.ts](file:///C:/work/100%/app.ts)")).not.toContain("[blocked]")
    expect(html("[app.ts](javascript:alert(1))")).toContain("[blocked]")
  })

  it("leaves a link to a thread as it is", () => {
    const thread = threadHref("p-acme", "s-range")
    expect(hrefs(`I opened [Add a date range](${thread}).`)).toEqual([thread])
  })

  it("hands inline code, and only inline code, to its own component", () => {
    const seen: Array<string> = []
    renderToStaticMarkup(
      createElement(
        Streamdown,
        {
          mode: "static",
          components: {
            inlineCode: (props: ComponentProps<typeof defaultComponents.code>) => {
              seen.push(String(props.children))
              return null
            },
          },
        },
        "Look at `src/app.ts:4`.\n\n```ts\nconst a = 1\n```",
      ),
    )
    expect(seen).toEqual(["src/app.ts:4"])
  })
})
