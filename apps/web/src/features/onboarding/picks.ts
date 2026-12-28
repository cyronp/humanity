import type { FolderEntry, RecentFolder } from "@humanity/contracts"
import type { CloneTarget } from "@/features/github/atoms"
import {
  folderPath,
  type FolderQuery,
  folderQuery,
  parseLocalPath,
} from "@/features/github/repoInput"

export type Place = "computer" | "github" | "gitlab"

export interface Pick {
  readonly key: string
  readonly place: Place
  readonly name: string
  readonly note: string
  readonly usedAt?: string
  readonly source:
    | { readonly kind: "local"; readonly path: string }
    | { readonly kind: "clone"; readonly target: CloneTarget }
}

export type Row =
  | { readonly kind: "pick"; readonly pick: Pick }
  | { readonly kind: "folder"; readonly name: string; readonly path: string }

export const localPick = (path: string, name?: string, usedAt?: string): Pick => ({
  key: path,
  place: "computer",
  name: name ?? path.split(/[\\/]/).findLast((part) => part !== "") ?? path,
  note: path,
  ...(usedAt === undefined ? {} : { usedAt }),
  source: { kind: "local", path },
})

export const clonePick = (target: CloneTarget, note: string, usedAt?: string): Pick => {
  const name = target.provider === "github" ? target.fullName : target.fullPath
  return {
    key: `${target.provider}:${name.toLowerCase()}`,
    place: target.provider,
    name,
    note,
    ...(usedAt === undefined ? {} : { usedAt }),
    source: { kind: "clone", target },
  }
}

export const togglePick = (picks: ReadonlyArray<Pick>, pick: Pick): ReadonlyArray<Pick> =>
  picks.some(({ key }) => key === pick.key)
    ? picks.filter(({ key }) => key !== pick.key)
    : [...picks, pick]

export const isRepositoryUrl = (text: string): boolean =>
  /^(?:https?:\/\/|ssh:\/\/|git@|(?:www\.)?git(?:hub|lab)\.com\/)/i.test(text.trim())

/** The folder to list for what was typed: a name is looked for in the home folder. */
export const folderSearch = (text: string, browseHome: boolean): FolderQuery | undefined => {
  const typed = text.trim()
  if (typed === "") return browseHome ? { folder: "~/", prefix: "" } : undefined
  const query = folderQuery(text.trimStart())
  if (query !== undefined) return query
  return /[\\/:]/.test(typed) ? undefined : { folder: "~/", prefix: typed }
}

export const computerRows = (
  text: string,
  recent: ReadonlyArray<RecentFolder>,
  query: FolderQuery | undefined,
  entries: ReadonlyArray<FolderEntry>,
): ReadonlyArray<Row> => {
  const needle = text.trim().toLowerCase()
  const known = recent
    .filter(({ name, path }) => `${name} ${path}`.toLowerCase().includes(needle))
    .map(({ name, path, usedAt }) => localPick(path, name, usedAt))
  const keys = new Set(known.map(({ key }) => key))
  const listed =
    query === undefined
      ? []
      : entries
          .filter(({ name }) => name.toLowerCase().startsWith(query.prefix.toLowerCase()))
          .map((entry): Row => {
            const path = `${query.folder}${entry.name}`
            return entry.isRepository
              ? { kind: "pick", pick: localPick(path, entry.name) }
              : { kind: "folder", name: entry.name, path: folderPath(query, entry.name) }
          })
          .filter((row) => row.kind === "folder" || !keys.has(row.pick.key))
  const typed = parseLocalPath(text)?.replace(/[\\/]+$/, "")
  const whole =
    typed !== undefined &&
    /[^:]$/.test(typed) &&
    (query === undefined || query.prefix === "" || listed.length === 0) &&
    !keys.has(typed)
      ? [localPick(typed)]
      : []
  return [...[...whole, ...known].map((pick): Row => ({ kind: "pick", pick })), ...listed]
}
