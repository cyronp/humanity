import type { McpTransport } from "@humanity/contracts"
import { cn } from "cn"
import {
  BookOpen,
  Boxes,
  Brain,
  Clock,
  Cloud,
  Database,
  Flame,
  FolderOpen,
  Globe,
  Search,
  Sparkles,
  Terminal,
} from "lucide-react"
import { brandIcons, type BrandIcon } from "@/features/chat/brandIcons"
import { siteIcons } from "@/features/chat/siteIcons"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
import { AntigravityIcon, ClaudeIcon, KiroIcon, OpenAIIcon } from "@/features/providers/ProviderIcon"

/** Additional real brand SVG paths (24x24 viewBox) for popular developer MCP servers. */
const EXTRA_MCP_ICONS: Readonly<Record<string, BrandIcon>> = {
  slack: {
    title: "Slack",
    hex: "#E01E5A",
    tone: "brand",
    path: "M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zm1.271 0a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zm0 1.271a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zm10.122 2.521a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zm-1.268 0a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zm-2.523 10.122a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zm0-1.268a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z",
  },
  playwright: {
    title: "Playwright",
    hex: "#2EAD33",
    tone: "brand",
    path: "M9.066 6.462c-.788.067-1.717.562-2.502 1.132C4.745 8.912 2.094 9.19 0 8.513c.27 4.74 2.138 9.218 5.475 11.454 2.118 1.421 4.496 1.503 6.235.423-.768-.836-1.452-1.808-2.01-2.893-1.458-.165-2.616-.95-2.625-2.467 1.387-.102 2.416.298 3.21.997-.794-2.164-1.084-4.588-.734-6.976-.683.482-1.564.962-2.49.946-.972-.018-1.832-.562-2.203-1.367.973-.17 1.859.222 2.712.168.798-.052 1.504-.497 2.27-.968.257-.53.575-1.016.956-1.434-.568-.005-1.158.02-1.73.067zm8.334-2.45c-2.607-.124-5.213 1.428-6.416 4.027-1.662 3.59-.288 8.39 3.068 10.722 3.356 2.33 7.423 1.31 9.086-2.28 1.662-3.59.288-8.39-3.068-10.722a6.47 6.47 0 0 0-2.67-1.747zm-3.655 5.402c.786-.418 1.787-.117 2.238.672a1.65 1.65 0 0 1-.085 1.75c-.556-.486-1.266-.78-2.02-.813-.432-.02-.855.048-1.249.188a1.65 1.65 0 0 1 1.116-1.797zm5.16 2.536c.787-.417 1.788-.116 2.239.673.285.498.273 1.095.03 1.584-.493-.523-1.157-.882-1.91-.96a3.55 3.55 0 0 0-1.36.143 1.65 1.65 0 0 1 1.001-1.44zm-4.132 2.412c1.196.167 2.313.68 3.218 1.477.456.401.855.868 1.186 1.387-.976.968-2.444 1.307-3.835.738-1.39-.57-2.228-1.883-2.21-3.257a4.9 4.9 0 0 1 1.641-.345z",
  },
  puppeteer: {
    title: "Puppeteer",
    hex: "#40B5A4",
    tone: "brand",
    path: "M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm0 2.5a9.5 9.5 0 0 1 8.532 5.317l-3.047 1.758a6 6 0 0 0-10.97 0L3.468 7.817A9.5 9.5 0 0 1 12 2.5zm0 5.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm-8.532 8.183 3.047-1.758a6 6 0 0 0 10.97 0l3.047 1.758a9.5 9.5 0 0 1-17.064 0z",
  },
  mongodb: {
    title: "MongoDB",
    hex: "#47A248",
    tone: "brand",
    path: "M17.193 9.555c-1.264-5.58-4.252-7.414-4.573-8.115-.28-.394-.53-.954-.735-1.44-.036.495-.055.685-.523 1.184-.723.566-4.438 3.682-4.74 10.02-.282 5.912 4.27 9.435 4.888 9.884l.07.05A73.49 73.49 0 0 1 11.91 24h.481c.114-1.032.284-2.056.51-3.07.417-.296.604-.463.85-.693a11.342 11.342 0 0 0 3.639-8.464c.01-.814-.103-1.662-.197-2.218zm-5.336 8.195s0-8.291.275-8.29c.213 0 .49 10.695.49 10.695-.381-.045-.765-1.76-.765-2.405z",
  },
  redis: {
    title: "Redis",
    hex: "#FF4438",
    tone: "brand",
    path: "M10.5 2.662 12 4.18l1.5-1.518L12 1.143zm7.053 2.573-2.991 1.434 2.991 1.435 2.991-1.435zm-11.106 0-2.991 1.434 2.991 1.435 2.991-1.435zm5.553 2.662-2.991 1.434 2.991 1.435 2.991-1.435zM24 8.034v2.66L12 16.447 0 10.694v-2.66L12 13.786zm0 4.663v2.66L12 21.11 0 15.357v-2.66L12 18.45zm0 4.663v2.66L12 24 0 20.02v-2.66L12 23.112z",
  },
  prisma: {
    title: "Prisma",
    hex: "#2D3748",
    tone: "mono",
    path: "M21.807 18.285 13.553.756a1.324 1.324 0 0 0-1.129-.754 1.31 1.31 0 0 0-1.206.625L2.21 15.276a1.335 1.335 0 0 0 .02 1.425l4.182 6.535a1.33 1.33 0 0 0 1.497.556l13.005-3.849a1.327 1.327 0 0 0 .893-1.658zm-1.918.478-9.84 2.912a.49.49 0 0 1-.619-.57l3.208-15.483c.063-.301.477-.343.599-.06l6.973 12.607a.49.49 0 0 1-.321.594z",
  },
  kubernetes: {
    title: "Kubernetes",
    hex: "#326CE5",
    tone: "brand",
    path: "M10.204 14.35l.007.01-.999 2.413a5.171 5.171 0 0 1-2.075-2.597l2.578-.437.004.005a.44.44 0 0 1 .484.606zm-.833-2.129a.44.44 0 0 0 .173-.756l.002-.011L6.98 11.02a5.207 5.207 0 0 1 .565-2.927l1.825 1.874a.44.44 0 0 0 .001 2.254zm2.625-2.345a.44.44 0 0 0 .44-.44V6.82a5.188 5.188 0 0 1 3.164.75l-1.454 2.167a.44.44 0 0 0-2.15.139zm2.283 2.345a.44.44 0 0 0 .001-2.254l1.825-1.874a5.207 5.207 0 0 1 .565 2.927l-2.566.434.002.011a.44.44 0 0 0 .173.756zm-.48 2.13a.44.44 0 0 0 .484-.607l.004-.005 2.578.437a5.171 5.171 0 0 1-2.075 2.597l-.999-2.413zm-2.368 1.484a.44.44 0 0 0 .44.44h1.138a.44.44 0 0 0 .44-.44v-.1l.986 2.382a5.17 5.17 0 0 1-3.99 0l.986-2.382zm11.298-4.703-1.47-6.44a2.248 2.248 0 0 0-1.158-1.466L13.154.222a2.25 2.25 0 0 0-1.958 0L5.249 3.226a2.248 2.248 0 0 0-1.158 1.466l-1.47 6.44a2.248 2.248 0 0 0 .458 1.918l4.12 5.164a2.249 2.249 0 0 0 1.758.847h6.436a2.249 2.249 0 0 0 1.758-.847l4.12-5.164a2.248 2.248 0 0 0 .458-1.918z",
  },
  neon: {
    title: "Neon",
    hex: "#00E599",
    tone: "darken",
    path: "M4.5 2A2.5 2.5 0 0 0 2 4.5v15A2.5 2.5 0 0 0 4.5 22h11.028a2.5 2.5 0 0 0 2.5-2.5V15.5l2.222 2.222A1.05 1.05 0 0 0 22 16.98V4.5A2.5 2.5 0 0 0 19.5 2h-15zm3.5 5h6.5a2.5 2.5 0 0 1 2.5 2.5v5.5h-3V10H8v7H5.5V9.5A2.5 2.5 0 0 1 8 7z",
  },
  brave: {
    title: "Brave",
    hex: "#FB542B",
    tone: "brand",
    path: "M21.027 4.71c-.135-.397-.51-.848-.98-1.182L18.14 2.176a3.43 3.43 0 0 0-2.067-.665L12 1.5l-4.073.011a3.43 3.43 0 0 0-2.067.665L3.953 3.528c-.47.334-.845.785-.98 1.182L1.5 9.055c-.22.65-.13 1.44.23 2.04l2.77 4.62c.39.65.96 1.19 1.63 1.55l4.94 2.66c.58.31 1.28.31 1.86 0l4.94-2.66c.67-.36 1.24-.9 1.63-1.55l2.77-4.62c.36-.6.45-1.39.23-2.04L21.027 4.71zM12 17.5l-3.6-2.1 1.2-3.4-2.4-2.2 1.5-2.8L12 8.2l3.3-1.2 1.5 2.8-2.4 2.2 1.2 3.4L12 17.5z",
  },
  datadog: {
    title: "Datadog",
    hex: "#632CA6",
    tone: "lighten",
    path: "M12 1.5c5.8 0 10.5 4.7 10.5 10.5S17.8 22.5 12 22.5 1.5 17.8 1.5 12 6.2 1.5 12 1.5zm-3.2 6.2c-.9 0-1.6.7-1.6 1.6s.7 1.6 1.6 1.6 1.6-.7 1.6-1.6-.7-1.6-1.6-1.6zm6.4 0c-.9 0-1.6.7-1.6 1.6s.7 1.6 1.6 1.6 1.6-.7 1.6-1.6-.7-1.6-1.6-1.6zM12 13c-1.8 0-3.2 1.1-3.2 2.4 0 1 .9 1.8 2 1.8.5 0 .9-.2 1.2-.5.3.3.7.5 1.2.5 1.1 0 2-.8 2-1.8 0-1.3-1.4-2.4-3.2-2.4z",
  },
  grafana: {
    title: "Grafana",
    hex: "#F46800",
    tone: "brand",
    path: "M22.25 11.44c-.08-.86-.35-1.7-.78-2.45.28-.66.33-1.4.14-2.1-.2-.73-.66-1.36-1.3-1.76-.65-.4-1.42-.54-2.16-.38-.52-.54-1.15-.97-1.85-1.26-.34-.65-.88-1.17-1.54-1.48-.68-.32-1.45-.41-2.18-.24-.72.16-1.36.56-1.82 1.14-.72-.04-1.45.06-2.13.3-.64-.36-1.38-.52-2.11-.44-.74.08-1.44.41-1.95.95-.52.54-.84 1.24-.9 1.98-.52.54-.93 1.18-1.2 1.88-.65.34-1.18.88-1.5 1.54-.33.68-.42 1.45-.25 2.18.17.72.58 1.36 1.16 1.82-.03.72.07 1.45.31 2.13-.36.64-.51 1.38-.43 2.11.08.74.42 1.44.96 1.95.54.52 1.24.84 1.98.9.54.52 1.18.93 1.88 1.2.34.65.88 1.18 1.54 1.5.68.33 1.45.42 2.18.25.72-.17 1.36-.58 1.82-1.16.72.03 1.45-.07 2.13-.31.64.36 1.38.51 2.11.43.74-.08 1.44-.42 1.95-.96.52-.54.84-1.24.9-1.98.52-.54.93-1.18 1.2-1.88.65-.34 1.18-.88 1.5-1.54.33-.68.42-1.45.25-2.18zM12 17.5a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11z",
  },
  obsidian: {
    title: "Obsidian",
    hex: "#7C3AED",
    tone: "lighten",
    path: "M17.2 2.2 10.6 0 4.5 7.4 3 16.5l7.2 7.5 8.1-3.2L21 10.3 17.2 2.2zm-1.1 1.7 2.9 6.3-6.1-2.5L16.1 3.9zM6 8.3l4.7-5.6 1.3 5.2-6 .4zm-.9 7.5 1-6.1 5.8-.4-1.2 11.4-5.6-4.9zm7.4 5.7 1.2-11.2 5.6 2.3-2 7-4.8 1.9z",
  },
  posthog: {
    title: "PostHog",
    hex: "#F9BD2B",
    tone: "darken",
    path: "M2 18h20v2H2v-2zm2-2V8l4 3 4-7 4 5 4-4v11H4z",
  },
  roblox: {
    title: "Roblox Studio",
    hex: "#00A2FF",
    tone: "brand",
    path: "M5.164 0 0 18.627 18.836 24 24 5.373 5.164 0zm9.086 14.37-4.62-1.32 1.32-4.62 4.62 1.32-1.32 4.62z",
  },
  resend: {
    title: "Resend",
    hex: "#000000",
    tone: "mono",
    path: "M2 4h20v16H2V4zm2.5 2.5L12 12l7.5-5.5h-15zM4 18h16V8.5l-8 5.8-8-5.8V18z",
  },
  shopify: {
    title: "Shopify",
    hex: "#7AB55C",
    tone: "brand",
    path: "M19.8 4.4c-.1-.5-.5-.8-.9-.8h-1.6c-.4-1.8-1.6-3.3-3.5-3.3-.2 0-.4 0-.6.1C12.7.1 12.1 0 11.5 0 9.4 0 7.7 1.7 7.1 3.6H5.1c-.4 0-.8.3-.9.8L2 22.1c-.1.5.3.9.8.9h18.4c.5 0 .9-.4.8-.9L19.8 4.4zM11.5 1.8c.3 0 .6.1.8.2-.9.5-1.6 1.5-1.9 2.6H8.8c.4-1.6 1.5-2.8 2.7-2.8zm2.3 0c1 0 1.7.8 2 1.8h-3.8c.3-1 1-1.8 1.8-1.8z",
  },
}

const renderBrand = (icon: BrandIcon, className?: string) => (
  <svg
    viewBox="0 0 24 24"
    fill={icon.tone === "mono" ? "currentColor" : icon.hex}
    aria-hidden="true"
    className={cn("size-4 shrink-0", className)}
  >
    <path d={icon.path} />
  </svg>
)

const haystackOf = (name: string, transport: McpTransport): string => {
  const parts =
    transport._tag === "stdio"
      ? [name, transport.command, ...transport.args]
      : [name, transport.url]
  return parts.join(" ").toLowerCase()
}

export function McpBrandIcon({
  name,
  transport,
  className,
}: {
  readonly name: string
  readonly transport: McpTransport
  readonly className?: string
}) {
  const hay = haystackOf(name, transport)

  if (/\bgithub\b|githubcopilot|server-github/.test(hay)) {
    return <GitHubIcon className={cn("size-4 shrink-0", className)} />
  }
  if (/\bgitlab\b/.test(hay)) {
    return <GitLabIcon className={cn("size-4 shrink-0", className)} />
  }
  if (/\blinear\b/.test(hay)) return renderBrand(siteIcons.linear, className)
  if (/\bjira\b|\batlassian\b|\bconfluence\b/.test(hay)) return renderBrand(siteIcons.jira, className)
  if (/\bnotion\b/.test(hay)) return renderBrand(siteIcons.notion, className)
  if (/\bfigma\b/.test(hay)) return renderBrand(siteIcons.figma, className)
  if (/\bsupabase\b/.test(hay)) return renderBrand(siteIcons.supabase, className)
  if (/\bpostgres(?:ql)?\b/.test(hay)) return renderBrand(siteIcons.postgresql, className)
  if (/\bsqlite\b/.test(hay)) return renderBrand(brandIcons.sqlite, className)
  if (/\bstripe\b/.test(hay)) return renderBrand(siteIcons.stripe, className)
  if (/\bsentry\b/.test(hay)) return renderBrand(siteIcons.sentry, className)
  if (/\bvercel\b/.test(hay)) return renderBrand(siteIcons.vercel, className)
  if (/\bcloudflare\b/.test(hay)) return renderBrand(siteIcons.cloudflare, className)
  if (/\bnetlify\b/.test(hay)) return renderBrand(siteIcons.netlify, className)
  if (/\bdiscord\b/.test(hay)) return renderBrand(siteIcons.discord, className)
  if (/\bslack\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.slack!, className)
  if (/\bplaywright\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.playwright!, className)
  if (/\bpuppeteer\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.puppeteer!, className)
  if (/\bdocker\b/.test(hay)) return renderBrand(brandIcons.docker, className)
  if (/\bkubernetes\b|\bk8s\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.kubernetes!, className)
  if (/\bmongo(?:db)?\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.mongodb!, className)
  if (/\bredis\b|\bupstash\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.redis!, className)
  if (/\bprisma\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.prisma!, className)
  if (/\bneon\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.neon!, className)
  if (/\bbrave\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.brave!, className)
  if (/\bdatadog\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.datadog!, className)
  if (/\bgrafana\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.grafana!, className)
  if (/\bobsidian\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.obsidian!, className)
  if (/\bposthog\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.posthog!, className)
  if (/\broblox\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.roblox!, className)
  if (/\bresend\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.resend!, className)
  if (/\bshopify\b/.test(hay)) return renderBrand(EXTRA_MCP_ICONS.shopify!, className)
  if (/\btrello\b/.test(hay)) return renderBrand(siteIcons.trello, className)
  if (/\bgoogle[-_\s]?(?:drive|docs|workspace)\b|\bgdrive\b/.test(hay)) {
    return renderBrand(siteIcons.googledocs, className)
  }
  if (/\bhuggingface\b|\bhf\b/.test(hay)) return renderBrand(siteIcons.huggingface, className)
  if (/\bclaude\b|\banthropic\b/.test(hay)) return <ClaudeIcon className={cn("size-4 shrink-0", className)} />
  if (/\bopenai\b|\bcodex\b/.test(hay)) return <OpenAIIcon className={cn("size-4 shrink-0", className)} />
  if (/\bkiro\b/.test(hay)) return <KiroIcon className={cn("size-4 shrink-0", className)} />
  if (/\bantigravity\b/.test(hay)) return <AntigravityIcon className={cn("size-4 shrink-0", className)} />
  if (/\bnext(?:\.?js)?\b/.test(hay)) return renderBrand(brandIcons.next, className)
  if (/\bshadcn\b/.test(hay)) return renderBrand(siteIcons.shadcnui, className)
  if (/\bgit\b|server-git/.test(hay)) return renderBrand(brandIcons.git, className)
  if (/\bfirecrawl\b/.test(hay)) return <Flame className={cn("size-4 shrink-0 text-orange-500", className)} aria-hidden="true" />
  if (/\bcontext7\b/.test(hay)) return <BookOpen className={cn("size-4 shrink-0 text-emerald-500", className)} aria-hidden="true" />
  if (/\bexa\b|\btavily\b|\bperplexity\b|\bsearch\b/.test(hay)) {
    return <Search className={cn("size-4 shrink-0 text-sky-500", className)} aria-hidden="true" />
  }
  if (/\baws\b|\bazure\b|\bgcp\b|\bcloud\b/.test(hay)) {
    return <Cloud className={cn("size-4 shrink-0 text-amber-500", className)} aria-hidden="true" />
  }
  if (/\bfilesystem\b|\bfiles\b/.test(hay)) {
    return <FolderOpen className={cn("size-4 shrink-0 text-amber-500", className)} aria-hidden="true" />
  }
  if (/\bmemory\b|\bknowledge\b/.test(hay)) {
    return <Brain className={cn("size-4 shrink-0 text-violet-500", className)} aria-hidden="true" />
  }
  if (/\bsequential[-_\s]?thinking\b|\bthink\b/.test(hay)) {
    return <Sparkles className={cn("size-4 shrink-0 text-primary", className)} aria-hidden="true" />
  }
  if (/\btime\b|\bclock\b/.test(hay)) {
    return <Clock className={cn("size-4 shrink-0 text-muted-foreground", className)} aria-hidden="true" />
  }
  if (/\bsql\b|\bdatabase\b|\bdb\b|\bmysql\b|\bturso\b/.test(hay)) {
    return <Database className={cn("size-4 shrink-0 text-blue-500", className)} aria-hidden="true" />
  }
  if (/\beverything\b|\btoolbox\b/.test(hay)) {
    return <Boxes className={cn("size-4 shrink-0 text-muted-foreground", className)} aria-hidden="true" />
  }

  return transport._tag === "stdio" ? (
    <Terminal className={cn("size-4 shrink-0 text-muted-foreground", className)} aria-hidden="true" />
  ) : (
    <Globe className={cn("size-4 shrink-0 text-muted-foreground", className)} aria-hidden="true" />
  )
}
