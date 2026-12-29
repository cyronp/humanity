import {
  type CheckCategory,
  type DiscoveredCheck,
  type DiscoveredChecks,
  isSuiteName,
  MAX_SUITE_NAME_LENGTH,
} from "@humanity/contracts"
import { Effect } from "effect"
import { lstat, readdir, readFile, realpath } from "node:fs/promises"
import { basename, join, relative } from "node:path"
import { isInsideDir } from "../paths.ts"

const MAX_PACKAGE_JSON_BYTES = 256 * 1024
const MAX_PACKAGES = 40
const MAX_SCRIPT_PREVIEW = 160

const SAFE_SCRIPT_NAME = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/
const SAFE_PACKAGE_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const SAFE_RELATIVE_FOLDER = /^[A-Za-z0-9._/-]+$/

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "release",
  "coverage",
  ".turbo",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".cache",
  "out",
  "target",
])

const FALLBACK_CONTAINER_DIRS = [
  "apps",
  "packages",
  "services",
  "libs",
  "frontend",
  "backend",
  "client",
  "server",
  "web",
  "api",
]

const CATEGORY_ORDER: ReadonlyArray<CheckCategory> = ["lint", "typecheck", "test", "build", "e2e"]

interface PackageJsonData {
  readonly name: string | null
  readonly scripts: Readonly<Record<string, string>>
  readonly workspaces: ReadonlyArray<string>
}

interface PackageLocation {
  readonly folder: string
  readonly inWorkspace: boolean
  readonly data: PackageJsonData
}

const parseWorkspaces = (raw: unknown): ReadonlyArray<string> => {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string" && item.trim() !== "")
  }
  if (raw !== null && typeof raw === "object" && "packages" in raw) {
    const packages = (raw as { readonly packages?: unknown }).packages
    if (Array.isArray(packages)) {
      return packages.filter(
        (item): item is string => typeof item === "string" && item.trim() !== "",
      )
    }
  }
  return []
}

const readPackageJson = async (
  rootReal: string,
  dir: string,
): Promise<PackageJsonData | undefined> => {
  const pkgPath = join(dir, "package.json")
  const info = await lstat(pkgPath).catch(() => undefined)
  if (info === undefined || !info.isFile() || info.size > MAX_PACKAGE_JSON_BYTES) return undefined
  const real = await realpath(pkgPath).catch(() => undefined)
  if (
    real === undefined ||
    (!isInsideDir(rootReal, real) && real !== join(rootReal, "package.json"))
  ) {
    return undefined
  }
  const raw = await readFile(real, "utf8").catch(() => undefined)
  if (raw === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  const name =
    typeof record["name"] === "string" && record["name"].trim() !== ""
      ? record["name"].trim()
      : null
  const scripts: Record<string, string> = {}
  const rawScripts = record["scripts"]
  if (rawScripts !== null && typeof rawScripts === "object" && !Array.isArray(rawScripts)) {
    for (const [key, value] of Object.entries(rawScripts as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim() !== "") {
        scripts[key] = value.trim()
      }
    }
  }
  return {
    name,
    scripts,
    workspaces: parseWorkspaces(record["workspaces"]),
  }
}

const listSubdirs = async (rootReal: string, dir: string): Promise<ReadonlyArray<string>> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const found: Array<string> = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    const real = await realpath(full).catch(() => undefined)
    if (real !== undefined && isInsideDir(rootReal, real)) {
      found.push(full)
    }
  }
  return found.toSorted((a, b) => a.localeCompare(b))
}

const expandWorkspacePattern = async (
  rootReal: string,
  pattern: string,
): Promise<ReadonlyArray<string>> => {
  const cleaned = pattern.trim().replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "")
  if (cleaned === "" || cleaned.startsWith("!") || cleaned.includes("..")) return []
  if (!cleaned.includes("*")) {
    const full = join(rootReal, cleaned)
    const real = await realpath(full).catch(() => undefined)
    if (real === undefined || !isInsideDir(rootReal, real)) return []
    const info = await lstat(real).catch(() => undefined)
    return info?.isDirectory() ? [real] : []
  }
  // Support single trailing wildcard like "apps/*" or "packages/*"
  if (cleaned.endsWith("/*") && !cleaned.slice(0, -2).includes("*")) {
    const parent = join(rootReal, cleaned.slice(0, -2))
    const parentReal = await realpath(parent).catch(() => undefined)
    if (parentReal === undefined || !isInsideDir(rootReal, parentReal)) return []
    return listSubdirs(rootReal, parentReal)
  }
  return []
}

const SKIP_SCRIPT_PATTERN =
  /(^|[:_-])(dev|start|serve|watch|fix|format|fmt|clean|prepare|prepack|postinstall|preinstall|release|publish|deploy|storybook|preview|generate|codegen|migrate)($|[:_-])/i

export const classifyNpmScript = (
  scriptName: string,
): { readonly category: CheckCategory; readonly priority: number } | null => {
  if (!SAFE_SCRIPT_NAME.test(scriptName)) return null
  if (SKIP_SCRIPT_PATTERN.test(scriptName)) return null
  const lower = scriptName.toLowerCase()

  if (
    lower === "e2e" ||
    lower === "test:e2e" ||
    lower === "e2e:test" ||
    lower === "test:playwright" ||
    lower === "playwright" ||
    lower === "cypress" ||
    lower === "test:cypress" ||
    /(^|[:_-])e2e($|[:_-])/.test(lower)
  ) {
    return { category: "e2e", priority: lower === "e2e" || lower === "test:e2e" ? 0 : 1 }
  }

  if (
    lower === "typecheck" ||
    lower === "type-check" ||
    lower === "check-types" ||
    lower === "check:types" ||
    lower === "types" ||
    lower === "tsc" ||
    lower === "ts:check"
  ) {
    return {
      category: "typecheck",
      priority: lower === "typecheck" || lower === "type-check" ? 0 : 1,
    }
  }

  if (
    lower === "lint" ||
    lower === "lint:check" ||
    lower === "check:lint" ||
    lower === "eslint" ||
    lower === "biome" ||
    lower === "oxlint"
  ) {
    return { category: "lint", priority: lower === "lint" ? 0 : 1 }
  }

  if (
    lower === "test" ||
    lower === "test:unit" ||
    lower === "test:ci" ||
    lower === "test:run" ||
    lower === "unit" ||
    lower === "vitest" ||
    lower === "jest"
  ) {
    return { category: "test", priority: lower === "test" ? 0 : 1 }
  }

  if (lower === "build" || lower === "compile" || lower === "build:prod") {
    return { category: "build", priority: lower === "build" ? 0 : 1 }
  }

  return null
}

const sanitizeSuiteName = (raw: string): string => {
  const cleaned = raw
    .replace(/[^A-Za-z0-9_.:-]/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, MAX_SUITE_NAME_LENGTH)
  if (isSuiteName(cleaned)) return cleaned
  return "check"
}

const uniqueSuiteName = (base: string, used: Set<string>): string => {
  const first = sanitizeSuiteName(base)
  if (!used.has(first)) {
    used.add(first)
    return first
  }
  for (let n = 2; n < 100; n++) {
    const suffix = `-${n}`
    const candidate = sanitizeSuiteName(
      `${first.slice(0, MAX_SUITE_NAME_LENGTH - suffix.length)}${suffix}`,
    )
    if (!used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
  }
  return first
}

const folderPrefix = (workingFolder: string, packageName: string | null): string => {
  if (packageName !== null) {
    const unscoped = packageName.includes("/")
      ? (packageName.split("/").pop() ?? packageName)
      : packageName
    if (unscoped !== "") return unscoped
  }
  return basename(workingFolder)
}

const commandFor = (
  workingFolder: string,
  inWorkspace: boolean,
  packageName: string | null,
  scriptName: string,
): string | null => {
  if (!SAFE_SCRIPT_NAME.test(scriptName)) return null
  if (workingFolder === ".") return `npm run ${scriptName}`
  if (inWorkspace && packageName !== null && SAFE_PACKAGE_NAME.test(packageName)) {
    return `npm run ${scriptName} --workspace=${packageName}`
  }
  if (!SAFE_RELATIVE_FOLDER.test(workingFolder)) return null
  return `npm --prefix ${workingFolder} run ${scriptName}`
}

const collectPackages = async (projectPath: string): Promise<ReadonlyArray<PackageLocation>> => {
  const rootReal = await realpath(projectPath).catch(() => undefined)
  if (rootReal === undefined) return []
  const locations: Array<PackageLocation> = []
  const seen = new Set<string>()

  const rootPkg = await readPackageJson(rootReal, rootReal)
  if (rootPkg !== undefined) {
    seen.add(".")
    locations.push({ folder: ".", inWorkspace: false, data: rootPkg })
  }

  const workspacePatterns = rootPkg?.workspaces ?? []
  const addCandidateDir = async (dir: string, inWorkspace: boolean) => {
    if (locations.length >= MAX_PACKAGES) return
    const rel = relative(rootReal, dir).replaceAll("\\", "/")
    if (rel === "" || rel.startsWith("..") || seen.has(rel)) return
    const pkg = await readPackageJson(rootReal, dir)
    if (pkg === undefined) return
    seen.add(rel)
    locations.push({ folder: rel, inWorkspace, data: pkg })
  }

  if (workspacePatterns.length > 0) {
    for (const pattern of workspacePatterns) {
      for (const dir of await expandWorkspacePattern(rootReal, pattern)) {
        await addCandidateDir(dir, true)
      }
    }
  } else {
    for (const container of FALLBACK_CONTAINER_DIRS) {
      const candidate = join(rootReal, container)
      const real = await realpath(candidate).catch(() => undefined)
      if (real === undefined || !isInsideDir(rootReal, real)) continue
      const info = await lstat(real).catch(() => undefined)
      if (info === undefined || !info.isDirectory()) continue
      await addCandidateDir(real, false)
      for (const sub of await listSubdirs(rootReal, real)) {
        await addCandidateDir(sub, false)
      }
    }
  }

  return locations
}

export const discoverNpmChecks = async (projectPath: string): Promise<DiscoveredChecks> => {
  const packages = await collectPackages(projectPath)
  const rootCategories = new Set<CheckCategory>()
  const usedNames = new Set<string>()
  const suggestions: Array<DiscoveredCheck> = []

  const extractForPackage = (pkg: PackageLocation) => {
    const bestByCategory = new Map<
      CheckCategory,
      { readonly scriptName: string; readonly scriptBody: string; readonly priority: number }
    >()
    for (const [scriptName, scriptBody] of Object.entries(pkg.data.scripts)) {
      const classified = classifyNpmScript(scriptName)
      if (classified === null) continue
      const current = bestByCategory.get(classified.category)
      if (current === undefined || classified.priority < current.priority) {
        bestByCategory.set(classified.category, {
          scriptName,
          scriptBody,
          priority: classified.priority,
        })
      }
    }

    const isRoot = pkg.folder === "."
    for (const category of CATEGORY_ORDER) {
      const picked = bestByCategory.get(category)
      if (picked === undefined) continue
      if (isRoot) rootCategories.add(category)
      const command = commandFor(pkg.folder, pkg.inWorkspace, pkg.data.name, picked.scriptName)
      if (command === null) continue
      const rawName = isRoot ? category : `${folderPrefix(pkg.folder, pkg.data.name)}:${category}`
      const name = uniqueSuiteName(rawName, usedNames)
      const isCore = category === "lint" || category === "typecheck" || category === "test"
      suggestions.push({
        name,
        category,
        scriptName: picked.scriptName,
        command,
        workingFolder: pkg.folder,
        packageName: pkg.data.name,
        scriptBody:
          picked.scriptBody.length > MAX_SCRIPT_PREVIEW
            ? `${picked.scriptBody.slice(0, MAX_SCRIPT_PREVIEW)}…`
            : picked.scriptBody,
        recommendedAutoRun: isCore,
        selectedByDefault: isCore && (isRoot || !rootCategories.has(category)),
      })
    }
  }

  // Process root first so sub-packages know which categories root already covers.
  const sorted = [...packages].toSorted((a, b) =>
    a.folder === "." ? -1 : b.folder === "." ? 1 : a.folder.localeCompare(b.folder),
  )
  for (const pkg of sorted) {
    extractForPackage(pkg)
  }

  return { suggestions }
}

export const discoverProjectChecks = (projectPath: string): Effect.Effect<DiscoveredChecks> =>
  Effect.tryPromise(() => discoverNpmChecks(projectPath)).pipe(
    Effect.orElseSucceed((): DiscoveredChecks => ({ suggestions: [] })),
  )
