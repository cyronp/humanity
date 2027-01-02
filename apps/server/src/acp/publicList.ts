import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"

/** The public list of agents that speak ACP. Its text is only ever shown, never followed. */
export const PUBLIC_LIST_URL =
  "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json"

/** Humanity knows these well enough to make them ask, so they are not offered a second time. */
const BUILT_IN: ReadonlySet<string> = new Set([
  "claude-acp",
  "codex-acp",
  "kiro",
  "antigravity-acp",
])
export const builtInHere = (id: string) => BUILT_IN.has(id)

// The id and the version name folders, so neither can climb out of one.
const FolderName = Schema.String.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._+-]*$/),
)
const Short = Schema.String.check(Schema.isMaxLength(1_024))
const Https = Schema.String.check(
  Schema.isMaxLength(2_048),
  Schema.isPattern(/^https:\/\/[^@\s]+$/),
)

const launch = {
  args: Schema.optional(Schema.Array(Short)),
  env: Schema.optional(Schema.Record(Schema.String, Short)),
}

// An exact version only: what the human adds is what runs until they update it.
const NpmPackage = Schema.String.check(
  Schema.isMaxLength(256),
  Schema.isPattern(/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*@\d+\.\d+\.\d+[\w.+-]*$/i),
)
const PythonPackage = Schema.String.check(
  Schema.isMaxLength(256),
  Schema.isPattern(/^[a-z0-9][\w.-]*(?:@|==)\d+(?:\.\d+)+[\w.+-]*$/i),
)

const ListedRecord = Schema.Struct({
  id: FolderName,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  version: FolderName,
  description: Short,
  website: Schema.optional(Https),
  repository: Schema.optional(Https),
  distribution: Schema.Struct({
    npx: Schema.optional(Schema.Struct({ package: NpmPackage, ...launch })),
    uvx: Schema.optional(Schema.Struct({ package: PythonPackage, ...launch })),
    binary: Schema.optional(
      Schema.Record(
        Schema.String,
        Schema.Struct({
          archive: Https,
          cmd: Short,
          sha256: Schema.optional(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/i))),
          ...launch,
        }),
      ),
    ),
  }),
})
export type ListedRecord = typeof ListedRecord.Type

const decodeList = decode(
  Schema.fromJsonString(Schema.Struct({ agents: Schema.Array(Schema.Unknown) })),
)
const decodeListed = decode(ListedRecord)

/** Read one by one, so that an entry Humanity can't read costs only itself. */
export const decodePublicList = (text: string): ReadonlyArray<ListedRecord> => {
  const list = decodeList(text)
  if (Option.isNone(list)) throw new Error("it is not in a form Humanity reads")
  return list.value.agents.flatMap((entry) => Option.toArray(decodeListed(entry)))
}

const SYSTEMS: Readonly<Partial<Record<NodeJS.Platform, string>>> = {
  darwin: "darwin",
  linux: "linux",
  win32: "windows",
}

export const platformKey = (
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string => `${SYSTEMS[platform] ?? platform}-${arch === "arm64" ? "aarch64" : "x86_64"}`

export const problemHere = (agent: ListedRecord, key: string = platformKey()): string | null =>
  agent.distribution.npx !== undefined ||
  agent.distribution.uvx !== undefined ||
  agent.distribution.binary?.[key] !== undefined
    ? null
    : "Not made for this computer"

export const nameOfPackage = (spec: string): string => spec.slice(0, spec.lastIndexOf("@"))

/** Words as a shell would part them, without a shell: nothing else in it means anything. */
export const splitCommand = (text: string): ReadonlyArray<string> =>
  (text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map((word) =>
    word.replace(
      /"([^"]*)"|'([^']*)'/g,
      (_, double?: string, single?: string) => double ?? single ?? "",
    ),
  )

export const commandShown = (program: string, args: ReadonlyArray<string>): string =>
  [program, ...args].map((word) => (/\s/.test(word) ? `"${word}"` : word)).join(" ")
