import { MCP_REQUEST_TOOL, type Question, QUESTION_TOOL } from "@humanity/contracts"
import { Effect } from "effect"
import { isRecord } from "../unknown.ts"
import type { AgentRunOptions } from "./AgentRunner.ts"

export interface McpRequest {
  readonly id: string
  readonly server: string
  readonly mode: string | undefined
  readonly message: string
  readonly url: string | undefined
  readonly schema: unknown
}

export type McpAnswer =
  | { readonly action: "accept"; readonly content: Record<string, unknown> | null }
  | { readonly action: "decline"; readonly said?: string }

interface Field {
  readonly key: string
  readonly label: string
  readonly question: Omit<Question, "question">
  readonly hint: string
  /** Undefined is an answer that does not fit. */
  readonly read: (answer: string) => { readonly value: unknown } | undefined
}

const DECLINED: McpAnswer = { action: "decline" }
const LEAVE_EMPTY = "Leave empty"
const OPENED = "I opened it"
const DECLINE = "Decline"

// Answers are kept with the thread, and Humanity never keeps keys or tokens.
const SECRET = /pass(word|phrase|code)|secret|credential|token|(api|access|private)[ _-]?key/i

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined
const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined

const choicesOf = (schema: Record<string, unknown>): ReadonlyMap<string, string> | undefined => {
  const titled = schema["oneOf"] ?? schema["anyOf"]
  if (Array.isArray(titled)) {
    const choices = titled.flatMap((each) => {
      const value = isRecord(each) ? each["const"] : undefined
      return typeof value === "string" && isRecord(each)
        ? [[textOf(each["title"]) ?? value, value] as const]
        : []
    })
    return choices.length === titled.length && choices.length > 0 ? new Map(choices) : undefined
  }
  const values = schema["enum"]
  if (!Array.isArray(values) || values.length === 0) return undefined
  const names = Array.isArray(schema["enumNames"]) ? schema["enumNames"] : []
  return values.every((value) => typeof value === "string")
    ? new Map(values.map((value, at) => [textOf(names[at]) ?? value, value]))
    : undefined
}

const range = (from: number | undefined, to: number | undefined): string =>
  `${from === undefined ? "" : ` from ${from}`}${to === undefined ? "" : ` up to ${to}`}`

const fieldOf = (key: string, schema: unknown, required: boolean): Field | undefined => {
  if (!isRecord(schema)) return undefined
  const type = schema["type"]
  const label = textOf(schema["title"]) ?? key
  const leaveEmpty = required ? [] : [{ label: LEAVE_EMPTY }]
  const preset = schema["default"]
  const suggested =
    (typeof preset === "string" && preset.trim() !== "") || typeof preset === "number"
      ? [{ label: String(preset) }]
      : []
  const field = (
    options: Question["options"],
    hint: string,
    read: Field["read"],
    multiSelect = false,
  ): Field => ({
    key,
    label:
      textOf(schema["description"]) === undefined ? label : `${label}: ${schema["description"]}`,
    question: { options, ...(multiSelect ? { multiSelect } : {}) },
    hint,
    read: (answer) => (!required && answer === LEAVE_EMPTY ? { value: undefined } : read(answer)),
  })

  if (type === "boolean") {
    return field([{ label: "Yes" }, { label: "No" }, ...leaveEmpty], "Yes or No", (answer) =>
      /^(yes|no)$/i.test(answer) ? { value: /^yes$/i.test(answer) } : undefined,
    )
  }
  if (type === "number" || type === "integer") {
    const from = numberOf(schema["minimum"])
    const to = numberOf(schema["maximum"])
    const kind = type === "integer" ? "a whole number" : "a number"
    return field([...suggested, ...leaveEmpty], `${kind}${range(from, to)}`, (answer) => {
      const value = Number(answer)
      const fits =
        Number.isFinite(value) &&
        (type === "number" || Number.isInteger(value)) &&
        value >= (from ?? -Infinity) &&
        value <= (to ?? Infinity)
      return fits ? { value } : undefined
    })
  }
  if (type === "array") {
    const choices = isRecord(schema["items"]) ? choicesOf(schema["items"]) : undefined
    if (choices === undefined) return undefined
    const from = numberOf(schema["minItems"]) ?? (required ? 1 : 0)
    const to = numberOf(schema["maxItems"])
    return field(
      [...[...choices.keys()].map((name) => ({ label: name })), ...leaveEmpty],
      `options of the list${range(from, to)}`,
      (answer) => {
        const picked = [...choices].filter(([name]) => `, ${answer}, `.includes(`, ${name}, `))
        const fits = picked.length > 0 && picked.length >= from && picked.length <= (to ?? Infinity)
        return fits ? { value: picked.map(([, value]) => value) } : undefined
      },
      true,
    )
  }
  if (type !== "string") return undefined
  const choices = choicesOf(schema)
  if (choices !== undefined) {
    return field(
      [...[...choices.keys()].map((name) => ({ label: name })), ...leaveEmpty],
      "one of the options",
      (answer) => {
        const value = choices.get(answer) ?? [...choices.values()].find((each) => each === answer)
        return value === undefined ? undefined : { value }
      },
    )
  }
  if ("enum" in schema || "oneOf" in schema) return undefined
  const from = numberOf(schema["minLength"])
  const to = numberOf(schema["maxLength"])
  return field([...suggested, ...leaveEmpty], `text, in characters${range(from, to)}`, (answer) =>
    answer.length >= (from ?? 0) && answer.length <= (to ?? Infinity)
      ? { value: answer }
      : undefined,
  )
}

const asksForSecret = (message: string, properties: Record<string, unknown>) =>
  Object.entries(properties).some(
    ([key, schema]) =>
      isRecord(schema) &&
      schema["type"] === "string" &&
      choicesOf(schema) === undefined &&
      [message, key, schema["title"], schema["description"], schema["format"]].some(
        (text) => typeof text === "string" && SECRET.test(text),
      ),
  )

const isWebAddress = (url: string | undefined): url is string =>
  url !== undefined && URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)

/** Puts what an MCP server asks in the middle of a call to the human, and reads their answer. */
export const answerMcpRequest = (
  { canUseTool, onNotice }: Pick<AgentRunOptions, "canUseTool" | "onNotice">,
  { id, server, mode, message, url, schema }: McpRequest,
): Effect.Effect<McpAnswer> => {
  const declineAloud = (notice: string) =>
    Effect.as(onNotice?.(notice) ?? Effect.void, { action: "decline", said: notice } as const)
  const cannotShow = declineAloud(
    `${server} asked for something Humanity cannot show, so it was declined.`,
  )

  const ask = (questions: ReadonlyArray<Question>) =>
    Effect.map(
      canUseTool({ toolName: QUESTION_TOOL, input: { questions }, toolUseId: id }),
      (decision) => {
        if (decision.behavior === "deny") return { said: decision.message }
        const answers = decision.updatedInput?.["answers"]
        return isRecord(answers) ? { answers } : {}
      },
    )

  if (mode === "url") {
    if (!isWebAddress(url)) return cannotShow
    const question = `${server} asks you to open a page: ${message}`
    const options = [{ label: OPENED }, { label: DECLINE }]
    return Effect.map(ask([{ question, link: url, options }]), ({ answers, said }): McpAnswer => {
      const answer = answers?.[question]
      if (answer === OPENED) return { action: "accept", content: null }
      const own = typeof answer === "string" && answer !== DECLINE ? answer : said
      return own === undefined ? DECLINED : { action: "decline", said: own }
    })
  }
  if (mode !== undefined && mode !== "form") return cannotShow

  const properties = isRecord(schema) && isRecord(schema["properties"]) ? schema["properties"] : {}
  if (Object.keys(properties).length === 0) {
    return Effect.map(
      canUseTool({ toolName: MCP_REQUEST_TOOL, input: { server, message }, toolUseId: id }),
      (decision): McpAnswer =>
        decision.behavior === "allow"
          ? { action: "accept", content: {} }
          : { action: "decline", said: decision.message },
    )
  }
  if (asksForSecret(message, properties)) {
    return declineAloud(
      `${server} asked for a key or password, which Humanity does not take. Set it in that server's own settings.`,
    )
  }
  const required = isRecord(schema) && Array.isArray(schema["required"]) ? schema["required"] : []
  const fields = Object.entries(properties).map(([key, each]) =>
    fieldOf(key, each, required.includes(key)),
  )
  if (!fields.every((field) => field !== undefined)) return cannotShow

  const askFor = (
    wanted: ReadonlyArray<Field>,
    given: ReadonlyMap<string, unknown>,
    again: boolean,
  ): Effect.Effect<McpAnswer> => {
    const labels = wanted.map(({ label }) => label)
    const asked = wanted.map((field, at) => {
      const name =
        labels.indexOf(field.label) === at ? field.label : `${field.label} (${field.key})`
      const hint = again ? ` It must be ${field.hint}.` : ""
      return { field, text: `${server} asks: ${message} (${name})${hint}` }
    })
    return ask(asked.map(({ field, text }) => ({ question: text, ...field.question }))).pipe(
      Effect.flatMap(({ answers, said }): Effect.Effect<McpAnswer> => {
        if (answers === undefined) {
          return Effect.succeed(said === undefined ? DECLINED : { action: "decline", said })
        }
        const values = new Map(given)
        const wrong = asked.flatMap(({ field, text }) => {
          const answer = answers[text]
          const read = typeof answer === "string" ? field.read(answer.trim()) : undefined
          if (read === undefined) return [field]
          if (read.value !== undefined) values.set(field.key, read.value)
          return []
        })
        return wrong.length === 0
          ? Effect.succeed({ action: "accept", content: Object.fromEntries(values) })
          : askFor(wrong, values, true)
      }),
    )
  }
  return askFor(fields, new Map(), false)
}
