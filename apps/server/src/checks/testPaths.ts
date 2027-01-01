const TEST_PATH_PATTERNS = [
  /(^|\/)(__tests__|tests?|specs?)\//i,
  /\.(test|spec)\.[^./]+$/i,
  /(_test|_spec)\.[^./]+$/i,
  /(^|\/)test_[^/]+$/i,
]

const HARNESS_PATH_PATTERNS = [
  /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|vitest\.config\.[^/]+|jest\.config\.[^/]+|playwright\.config\.[^/]+|tsconfig(\.[^/]+)?\.json|eslint\.config\.[^/]+|\.eslintrc(\.[^/]+)?|Makefile|pyproject\.toml|pytest\.ini|setup\.cfg|tox\.ini|Cargo\.toml|go\.mod)$/i,
  /(^|\/)\.github\/workflows\//i,
]

const clean = (path: string) => path.replaceAll("\\", "/").replace(/^\.\//, "")

export const isTestPath = (path: string): boolean =>
  TEST_PATH_PATTERNS.some((pattern) => pattern.test(clean(path)))

export const classifyTamperedPath = (path: string): "test" | "harness" | null => {
  if (isTestPath(path)) return "test"
  return HARNESS_PATH_PATTERNS.some((pattern) => pattern.test(clean(path))) ? "harness" : null
}
