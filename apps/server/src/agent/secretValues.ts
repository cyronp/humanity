const SHORTEST = 6

export const HIDDEN = "••••••"

const written = (value: string): ReadonlyArray<string> => [
  value,
  JSON.stringify(value).slice(1, -1),
]

export const withoutSecrets = <A>(value: A, secrets: ReadonlySet<string> | undefined): A => {
  if (secrets === undefined || secrets.size === 0) return value
  const forms = [
    ...new Set([...secrets].filter((each) => each.length >= SHORTEST).flatMap(written)),
  ].sort((a, b) => b.length - a.length)
  if (forms.length === 0) return value
  const hide = (each: unknown): unknown => {
    if (typeof each === "string") {
      return forms.reduce((text, form) => text.replaceAll(form, () => HIDDEN), each)
    }
    if (Array.isArray(each)) return each.map(hide)
    if (typeof each === "object" && each !== null) {
      return Object.fromEntries(Object.entries(each).map(([key, inside]) => [key, hide(inside)]))
    }
    return each
  }
  return hide(value) as A
}
