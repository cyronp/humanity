import { readVisual, VISUAL_LIMITS, VISUAL_NAMES, type VisualToolName } from "@humanity/contracts"
import { Effect, Result } from "effect"
import type { ToolText } from "../terminal/agentTools.ts"

const SHARED = {
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
} as const

const titleArgument = { type: "string", maxLength: VISUAL_LIMITS.title }
const labelArgument = { type: "string", maxLength: VISUAL_LIMITS.label }
const unitArgument = {
  type: "string",
  maxLength: VISUAL_LIMITS.unit,
  description: "Such as `ms`, `kB`, `%` or `$`.",
}
const sourceArgument = {
  type: "string",
  maxLength: VISUAL_LIMITS.detail,
  description: "Where the data comes from: the command, file or page.",
}

export const VISUAL_TOOL_DEFINITIONS = [
  {
    name: "show_chart",
    title: "Show a chart",
    description:
      "Draws a line, bar or area chart in your reply, for the human. Use it, and the other show_ tools, only when the picture says it better than a sentence or a short table would: a trend, a ranking, a before and after. Pass only numbers you measured or read, never estimates, and name their `source`. Humanity styles it; pass plain text, no markdown or HTML. The human sees it where you call it, so say what it means instead of repeating it. Check results, usage and the pull request already show in the app.",
    inputSchema: {
      type: "object",
      properties: {
        title: titleArgument,
        type: {
          type: "string",
          enum: ["line", "bar", "area"],
          description: "`line` or `area` over time or an ordered scale; `bar` to compare items.",
        },
        labels: {
          type: "array",
          items: labelArgument,
          minItems: 2,
          maxItems: VISUAL_LIMITS.points,
          description: `One per point or bar (at most ${VISUAL_LIMITS.bars} bars in all), in the order to show.`,
        },
        series: {
          type: "array",
          minItems: 1,
          maxItems: VISUAL_LIMITS.series,
          items: {
            type: "object",
            properties: {
              name: labelArgument,
              values: {
                type: "array",
                items: { type: ["number", "null"] },
                description: "One per label, null where there is none.",
              },
            },
            required: ["name", "values"],
            additionalProperties: false,
          },
          description: "All in the same unit; draw another chart for another unit.",
        },
        unit: unitArgument,
        source: sourceArgument,
      },
      required: ["title", "type", "labels", "series", "source"],
      additionalProperties: false,
    },
    ...SHARED,
  },
  {
    name: "show_numbers",
    title: "Show key numbers",
    description:
      "Shows one to six headline numbers in your reply. With `before`, Humanity works out and shows the change; `better` says which way is good, so it can color it.",
    inputSchema: {
      type: "object",
      properties: {
        title: titleArgument,
        numbers: {
          type: "array",
          minItems: 1,
          maxItems: VISUAL_LIMITS.numbers,
          items: {
            type: "object",
            properties: {
              label: labelArgument,
              value: { type: "number" },
              unit: unitArgument,
              before: { type: "number", description: "The same measure before the change." },
              better: { type: "string", enum: ["lower", "higher"] },
            },
            required: ["label", "value"],
            additionalProperties: false,
          },
        },
        source: sourceArgument,
      },
      required: ["title", "numbers", "source"],
      additionalProperties: false,
    },
    ...SHARED,
  },
  {
    name: "show_comparison",
    title: "Show a comparison",
    description:
      "Shows two to four options side by side in your reply, one row per criterion, when the human has a choice to make. To let them pick one, ask them after it.",
    inputSchema: {
      type: "object",
      properties: {
        title: titleArgument,
        options: {
          type: "array",
          items: labelArgument,
          minItems: 2,
          maxItems: VISUAL_LIMITS.options,
        },
        rows: {
          type: "array",
          minItems: 1,
          maxItems: VISUAL_LIMITS.rows,
          items: {
            type: "object",
            properties: {
              label: labelArgument,
              values: {
                type: "array",
                items: { type: "string", maxLength: VISUAL_LIMITS.cell },
                description: "One per option, a few words each; `Yes` and `No` get an icon.",
              },
            },
            required: ["label", "values"],
            additionalProperties: false,
          },
        },
        recommended: { type: "string", description: "The option you would pick, as written." },
        reason: {
          type: "string",
          maxLength: VISUAL_LIMITS.detail,
          description: "Why, in a sentence.",
        },
        source: sourceArgument,
      },
      required: ["title", "options", "rows"],
      additionalProperties: false,
    },
    ...SHARED,
  },
  {
    name: "show_timeline",
    title: "Show a timeline",
    description:
      "Shows ordered steps and where each stands in your reply: a plan to agree on, a migration, what happened in an incident. Not for your own to-do list.",
    inputSchema: {
      type: "object",
      properties: {
        title: titleArgument,
        steps: {
          type: "array",
          minItems: 1,
          maxItems: VISUAL_LIMITS.steps,
          items: {
            type: "object",
            properties: {
              title: titleArgument,
              status: { type: "string", enum: ["done", "current", "next", "blocked"] },
              detail: { type: "string", maxLength: VISUAL_LIMITS.detail },
              when: { ...labelArgument, description: "A date, a time or a duration." },
            },
            required: ["title", "status"],
            additionalProperties: false,
          },
        },
        source: sourceArgument,
      },
      required: ["title", "steps"],
      additionalProperties: false,
    },
    ...SHARED,
  },
  {
    name: "show_page",
    title: "Show a page",
    description:
      "Shows an HTML page you wrote in your reply: a mockup, a layout to pick from, a small demo. Styles and scripts go inline; it runs on its own, with no network, storage or access to Humanity. Fit it to the chat's width, about 700 pixels. For data, use the other show_ tools; for the project's own pages, the Browser.",
    inputSchema: {
      type: "object",
      properties: {
        title: titleArgument,
        html: { type: "string", maxLength: VISUAL_LIMITS.html },
        height: {
          type: "integer",
          minimum: VISUAL_LIMITS.height.min,
          maximum: VISUAL_LIMITS.height.max,
          description: `In pixels; ${VISUAL_LIMITS.height.usual} if left out.`,
        },
      },
      required: ["title", "html"],
      additionalProperties: false,
    },
    annotations: SHARED.annotations,
  },
]

export const showVisual = (tool: VisualToolName, args: unknown): Effect.Effect<ToolText> =>
  Effect.succeed(
    Result.match(readVisual(tool, args), {
      onSuccess: ({ data }) => ({
        text: `The human sees ${VISUAL_NAMES[tool]} here: "${data.title}". Say what it means; don't repeat it.`,
        isError: false,
      }),
      onFailure: (problem) => ({
        text: `Nothing was shown. Fix the arguments and call ${tool} again:\n${problem}`,
        isError: true,
      }),
    }),
  )
