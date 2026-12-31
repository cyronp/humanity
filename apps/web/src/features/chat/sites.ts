import { type BrandIcon, brandIcons } from "./brandIcons.ts"
import { siteIcons } from "./siteIcons.ts"

export interface SiteLink {
  readonly icon: BrandIcon | undefined
  readonly host: string
  readonly name: string
  readonly label: string
}

interface Site {
  readonly hosts: ReadonlyArray<string>
  readonly icon: BrandIcon
  readonly label?: (segments: ReadonlyArray<string>, url: URL) => string | undefined
}

const words = (slug: string | undefined): string | undefined => {
  if (slug === undefined) return undefined
  const text = slug.replace(/[-_+]+/g, " ").trim()
  return text === "" ? undefined : text
}

const after = (segments: ReadonlyArray<string>, section: string): string | undefined => {
  const at = segments.indexOf(section)
  return at === -1 ? undefined : segments[at + 1]
}

const packageName = (segments: ReadonlyArray<string>): string | undefined => {
  const [section, scope, name] = segments
  if (section !== "package" || scope === undefined) return undefined
  return scope.startsWith("@") && name !== undefined ? `${scope}/${name}` : scope
}

const docsPage = (segments: ReadonlyArray<string>): string | undefined => {
  const last = segments.at(-1)
  return last === undefined || /^[a-z]{2}(-[A-Z]{2})?$/.test(last)
    ? undefined
    : words(last.replace(/\.html?$/, ""))
}

const SITES: ReadonlyArray<Site> = [
  { hosts: ["npmjs.com", "npmx.dev"], icon: brandIcons.npm, label: packageName },
  { hosts: ["developer.mozilla.org"], icon: siteIcons.mdnwebdocs, label: docsPage },
  {
    hosts: ["figma.com"],
    icon: siteIcons.figma,
    label: (segments) => (segments.length > 2 ? words(segments[2]) : undefined),
  },
  { hosts: ["linear.app"], icon: siteIcons.linear, label: (segments) => after(segments, "issue") },
  { hosts: ["youtube.com", "youtu.be"], icon: siteIcons.youtube },
  {
    hosts: ["stackoverflow.com"],
    icon: siteIcons.stackoverflow,
    label: (segments) => (segments[0] === "questions" ? words(segments[2]) : undefined),
  },
  {
    hosts: ["atlassian.net"],
    icon: siteIcons.jira,
    label: (segments) => after(segments, "browse"),
  },
  { hosts: ["notion.so", "notion.site", "notion.com"], icon: siteIcons.notion },
  { hosts: ["docs.google.com"], icon: siteIcons.googledocs },
  { hosts: ["trello.com"], icon: siteIcons.trello },
  { hosts: ["sentry.io"], icon: siteIcons.sentry },
  { hosts: ["discord.com", "discord.gg"], icon: siteIcons.discord },
  { hosts: ["x.com", "twitter.com"], icon: siteIcons.x },
  { hosts: ["reddit.com"], icon: siteIcons.reddit },
  { hosts: ["dev.to"], icon: siteIcons.devdotto },
  { hosts: ["medium.com"], icon: siteIcons.medium },
  { hosts: ["wikipedia.org"], icon: siteIcons.wikipedia, label: docsPage },
  { hosts: ["huggingface.co"], icon: siteIcons.huggingface },
  {
    hosts: ["pypi.org"],
    icon: siteIcons.pypi,
    label: (segments) => after(segments, "project"),
  },
  { hosts: ["vercel.com", "vercel.app"], icon: siteIcons.vercel },
  { hosts: ["netlify.com", "netlify.app"], icon: siteIcons.netlify },
  { hosts: ["cloudflare.com"], icon: siteIcons.cloudflare },
  { hosts: ["supabase.com"], icon: siteIcons.supabase },
  { hosts: ["stripe.com"], icon: siteIcons.stripe },
  { hosts: ["postgresql.org"], icon: siteIcons.postgresql },
  { hosts: ["radix-ui.com"], icon: siteIcons.radixui },
  { hosts: ["ui.shadcn.com"], icon: siteIcons.shadcnui },
  { hosts: ["bun.com", "bun.sh"], icon: siteIcons.bun },
  { hosts: ["deno.com", "deno.land"], icon: siteIcons.deno },
  { hosts: ["claude.ai", "claude.com"], icon: siteIcons.claude },
  { hosts: ["anthropic.com"], icon: siteIcons.anthropic },
  { hosts: ["react.dev"], icon: brandIcons.react },
  { hosts: ["nextjs.org"], icon: brandIcons.next },
  { hosts: ["nodejs.org"], icon: brandIcons.node },
  { hosts: ["typescriptlang.org"], icon: brandIcons.typescript },
  { hosts: ["tailwindcss.com"], icon: brandIcons.tailwindcss },
  { hosts: ["vite.dev"], icon: brandIcons.vite },
  { hosts: ["vitest.dev"], icon: brandIcons.vitest },
  { hosts: ["eslint.org"], icon: brandIcons.eslint },
  { hosts: ["prettier.io"], icon: brandIcons.prettier },
  { hosts: ["electronjs.org"], icon: brandIcons.electron },
  { hosts: ["svelte.dev"], icon: brandIcons.svelte },
  { hosts: ["vuejs.org"], icon: brandIcons.vue },
  { hosts: ["astro.build"], icon: brandIcons.astro },
  { hosts: ["docker.com"], icon: brandIcons.docker },
  { hosts: ["python.org"], icon: brandIcons.python },
  { hosts: ["rust-lang.org", "docs.rs", "crates.io"], icon: brandIcons.rust },
  { hosts: ["go.dev"], icon: brandIcons.go },
  { hosts: ["sqlite.org"], icon: brandIcons.sqlite },
]

const LABEL_LENGTH = 48

const clipped = (text: string): string =>
  text.length <= LABEL_LENGTH ? text : `${text.slice(0, LABEL_LENGTH - 1)}…`

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export const siteLink = (href: string): SiteLink | undefined => {
  if (!URL.canParse(href)) return undefined
  const url = new URL(href)
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  const site = SITES.find(({ hosts }) =>
    hosts.some((known) => host === known || host.endsWith(`.${known}`)),
  )
  const segments = url.pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map(decoded)
  const path = segments.join("/")
  return {
    icon: site?.icon,
    host,
    name: site?.icon.title ?? host,
    label: clipped(
      site?.label?.(segments, url) ?? `${host}${url.port && `:${url.port}`}${path && `/${path}`}`,
    ),
  }
}
