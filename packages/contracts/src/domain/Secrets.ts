import { Schema } from "effect"
import { sensitiveMatcher } from "./Sensitive.ts"

export const SecretFinding = Schema.Struct({
  file: Schema.String,
  line: Schema.NullOr(Schema.Number),
  kind: Schema.String,
  excerpt: Schema.String,
})
export type SecretFinding = typeof SecretFinding.Type

export const MAX_SECRET_FINDINGS = 50

interface SecretRule {
  readonly kind: string
  readonly pattern: RegExp
}

const RULES: ReadonlyArray<SecretRule> = [
  { kind: "Private key", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----/ },
  { kind: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  {
    kind: "GitHub token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  { kind: "GitLab token", pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { kind: "Slack token", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/ },
  { kind: "Stripe key", pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/ },
  { kind: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: "Anthropic API key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { kind: "OpenAI API key", pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/ },
  { kind: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  {
    kind: "Password in a URL",
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s:/@]{6,}@[^\s/]+/i,
  },
]

const ASSIGNED_SECRET =
  /(?:api[_-]?key|secret|token|passw(?:or)?d|access[_-]?key|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i

const PLACEHOLDER =
  /^(?:x+|\*+|<[^>]*>|\$\{[^}]*\}|\{\{[^}]*\}\}|your[_-].*|changeme|example.*|dummy.*|test.*|fake.*|placeholder.*)$/i

const shannonEntropy = (text: string): number => {
  const counts = new Map<string, number>()
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
  let entropy = 0
  for (const count of counts.values()) {
    const share = count / text.length
    entropy -= share * Math.log2(share)
  }
  return entropy
}

export const maskSecret = (line: string, secret: string): string => {
  const shown = secret.length <= 8 ? secret.slice(0, 2) : secret.slice(0, 4)
  const masked = line.replace(secret, `${shown}${"•".repeat(8)}`)
  const trimmed = masked.trim()
  return trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed
}

export const secretsInLine = (
  line: string,
): ReadonlyArray<{ readonly kind: string; readonly excerpt: string }> => {
  const found: Array<{ readonly kind: string; readonly excerpt: string }> = []
  for (const rule of RULES) {
    const match = rule.pattern.exec(line)
    if (match !== null) found.push({ kind: rule.kind, excerpt: maskSecret(line, match[0]) })
  }
  if (found.length > 0) return found
  const assigned = ASSIGNED_SECRET.exec(line)
  const value = assigned?.[1]
  if (value !== undefined && !PLACEHOLDER.test(value) && shannonEntropy(value) >= 3.5) {
    found.push({ kind: "Possible secret", excerpt: maskSecret(line, value) })
  }
  return found
}

const unquotePath = (raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('"')) return trimmed
  try {
    return JSON.parse(trimmed) as string
  } catch {
    return trimmed.slice(1, -1)
  }
}

export const scanDiffForSecrets = (
  diff: string,
  sensitivePaths: ReadonlyArray<string> = [],
): ReadonlyArray<SecretFinding> => {
  const isSensitive = sensitiveMatcher(sensitivePaths)
  const findings: Array<SecretFinding> = []
  const flagged = new Set<string>()
  let file = ""
  let line = 0
  const add = (finding: SecretFinding) => {
    if (findings.length < MAX_SECRET_FINDINGS) findings.push(finding)
  }
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith("+++ ")) {
      const target = unquotePath(raw.slice(4))
      file = target === "/dev/null" ? "" : target.replace(/^b\//, "")
      if (file !== "" && !flagged.has(file) && isSensitive(file)) {
        flagged.add(file)
        add({ file, line: null, kind: "Sensitive file", excerpt: "" })
      }
      continue
    }
    if (raw.startsWith("--- ") || raw.startsWith("diff --git ")) continue
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (hunk !== null) {
      line = Number(hunk[1])
      continue
    }
    if (raw.startsWith("+")) {
      for (const secret of secretsInLine(raw.slice(1))) {
        add({ file, line, kind: secret.kind, excerpt: secret.excerpt })
      }
      line++
      continue
    }
    if (raw.startsWith(" ")) line++
  }
  return findings
}

export const scanFileForSecrets = (
  file: string,
  content: string,
  sensitivePaths: ReadonlyArray<string> = [],
): ReadonlyArray<SecretFinding> => {
  const findings: Array<SecretFinding> = []
  if (sensitiveMatcher(sensitivePaths)(file)) {
    findings.push({ file, line: null, kind: "Sensitive file", excerpt: "" })
  }
  content.split(/\r?\n/).forEach((text, index) => {
    for (const secret of secretsInLine(text)) {
      if (findings.length < MAX_SECRET_FINDINGS) {
        findings.push({ file, line: index + 1, kind: secret.kind, excerpt: secret.excerpt })
      }
    }
  })
  return findings
}

const MASK = "••••••••"

const SECRET_IN_COMMAND = [
  /(?:^|[\s;&|(])(?:export\s+|set\s+|\$env:)?[A-Za-z0-9_]*(?:key|secret|token|passw(?:or)?d|pwd|credentials?)[A-Za-z0-9_]*\s*=\s*("[^"]*"|'[^']*'|\S+)/gi,
  /(?:^|\s)--?(?:password|passwd|pass|token|secret|api[-_]?key|auth|access[-_]?key|client[-_]?secret)(?:=|\s+)("[^"]*"|'[^']*'|\S+)/gi,
  /(?:^|\s)-u\s+[^\s:]+:(\S+)/g,
  /\bAuthorization:\s*(?:Bearer|Basic|token)\s+([^\s"']+)/gi,
]

export const maskCommandSecrets = (line: string): string => {
  let masked = line
  for (const rule of RULES) {
    const global = new RegExp(rule.pattern.source, `${rule.pattern.flags.replace("g", "")}g`)
    masked = masked.replace(global, (found) => `${found.slice(0, 4)}${MASK}`)
  }
  for (const pattern of SECRET_IN_COMMAND) {
    masked = masked.replace(pattern, (found: string, value: string) =>
      value.length === 0 || value.includes(MASK) || /^\$\{?[A-Za-z_]/.test(value)
        ? found
        : `${found.slice(0, found.length - value.length)}${MASK}`,
    )
  }
  return masked
}
