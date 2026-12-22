import { parseMcpToolName, parseQuestions, QUESTION_TOOL, SKILL_TOOL } from "@humanity/contracts"
import { Bot, MessageCircleQuestion, Plug, Sparkles, Wrench } from "lucide-react"
import { Markdown } from "@/features/chat/Markdown"
import { describeInput, stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { DetailSection, JsonBlock, Line, Mono, OutputText } from "./common.tsx"

function Output({ call }: ToolCallProps) {
  const output = call?.output
  if (output == null) return null
  return (
    <DetailSection label={output.isError ? "Error" : "Result"}>
      <OutputText text={output.content} error={output.isError} />
    </DetailSection>
  )
}

const loadedSkill = (input: unknown) => ({
  skill: stringField(input, "skill") ?? stringField(input, "name") ?? "unknown",
  file: stringField(input, "file"),
})

export const skillRenderer: ToolRenderer = {
  name: "Skill",
  match: (toolName) => toolName === "Skill" || toolName === SKILL_TOOL,
  Icon: () => <Sparkles />,
  Summary: ({ input, state }) => {
    const { skill, file } = loadedSkill(input)
    return (
      <Line
        verb={
          file === undefined
            ? said(state, { doing: "Loading skill", done: "Loaded skill", asked: "Load skill" })
            : said(state, {
                doing: "Reading from skill",
                done: "Read from skill",
                asked: "Read from skill",
              })
        }
      >
        <span className="truncate">{skill}</span>
        {file !== undefined && <Mono>{file}</Mono>}
      </Line>
    )
  },
  Detail: (props) => {
    const { skill, file } = loadedSkill(props.input)
    const args = stringField(props.input, "args")
    return (
      <div className="flex flex-col gap-2">
        {file === undefined ? (
          <p>
            The agent loaded the <code>{skill}</code> skill: its instructions are now part of the
            conversation.
          </p>
        ) : (
          <p>
            The agent read <code>{file}</code> from the <code>{skill}</code> skill.
          </p>
        )}
        {args !== undefined && (
          <DetailSection label="Why / arguments">
            <p className="whitespace-pre-wrap">{args}</p>
          </DetailSection>
        )}
        <Output {...props} />
      </div>
    )
  },
}

export const subagentRenderer: ToolRenderer = {
  name: "Subagent",
  match: (toolName) => toolName === "Task" || toolName === "Agent",
  Icon: () => <Bot />,
  Summary: ({ input }) => {
    const type = stringField(input, "subagent_type")
    return (
      <Line verb="Subagent">
        <span className="truncate">{stringField(input, "description") ?? ""}</span>
        {type !== undefined && <span className="shrink-0 text-muted-foreground">· {type}</span>}
      </Line>
    )
  },
  Detail: (props) => {
    const prompt = stringField(props.input, "prompt")
    return (
      <div className="flex flex-col gap-2">
        {prompt !== undefined && (
          <DetailSection label="Task">
            <div className="rounded-md border bg-muted/40 p-2">
              <Markdown text={prompt} />
            </div>
          </DetailSection>
        )}
        {props.nested !== undefined && (
          <DetailSection label="Steps">
            <div className="flex min-w-0 flex-col gap-1">{props.nested}</div>
          </DetailSection>
        )}
        {props.call?.output != null && (
          <DetailSection label="Report">
            <div className="rounded-md border p-2">
              <Markdown text={props.call.output.content} />
            </div>
          </DetailSection>
        )}
      </div>
    )
  },
}

export const questionRenderer: ToolRenderer = {
  name: "Question",
  match: (toolName, input) => toolName === QUESTION_TOOL && parseQuestions(input) !== undefined,
  Icon: () => <MessageCircleQuestion />,
  Summary: ({ input, state }) => {
    const questions = parseQuestions(input) ?? []
    return (
      <Line verb={said(state, { doing: "Asking", done: "Asked", asked: "Asks" })}>
        <span className="truncate">{questions[0]?.question}</span>
        {questions.length > 1 && (
          <span className="shrink-0 text-muted-foreground">+{questions.length - 1} more</span>
        )}
      </Line>
    )
  },
  Detail: ({ input, approval }) => {
    const confirmation = approval?._tag === "confirmation" ? approval.confirmation : undefined
    const unanswered =
      confirmation?.status === "denied"
        ? "You chose to talk about it instead."
        : confirmation?.status === "expired"
          ? "Not answered."
          : confirmation?.status === "pending"
            ? "Waiting for your answer."
            : undefined
    return (
      <div className="flex flex-col gap-2">
        {(parseQuestions(input) ?? []).map((question) => (
          <DetailSection key={question.question} label={question.question}>
            {confirmation?.answers?.[question.question] !== undefined ? (
              <p className="font-medium">{confirmation.answers[question.question]}</p>
            ) : (
              <ul className="list-disc pl-4 text-muted-foreground">
                {question.options.map((option) => (
                  <li key={option.label}>{option.label}</li>
                ))}
              </ul>
            )}
          </DetailSection>
        ))}
        {unanswered !== undefined && <p className="text-muted-foreground">{unanswered}</p>}
      </div>
    )
  },
}

export const mcpRenderer: ToolRenderer = {
  name: "MCP",
  match: (toolName) => parseMcpToolName(toolName) !== undefined,
  Icon: () => <Plug />,
  Summary: ({ toolName, input }) => {
    const parsed = parseMcpToolName(toolName)
    return (
      <Line verb={parsed?.server ?? toolName}>
        <span className="shrink-0" title={toolName}>
          {parsed?.tool.replaceAll(/[_-]+/g, " ")}
        </span>
        <span className="flex min-w-0 text-muted-foreground">
          <Mono>{describeInput(input)}</Mono>
        </span>
      </Line>
    )
  },
  Detail: (props) => (
    <div className="flex flex-col gap-2">
      <DetailSection label="Input">
        <JsonBlock value={props.input} />
      </DetailSection>
      <Output {...props} />
    </div>
  ),
}

export const genericRenderer: ToolRenderer = {
  name: "Generic",
  match: () => true,
  Icon: () => <Wrench />,
  Summary: ({ toolName, input }) => (
    <Line verb={toolName}>
      <Mono>{describeInput(input)}</Mono>
    </Line>
  ),
  Detail: (props) => (
    <div className="flex flex-col gap-2">
      <DetailSection label="Input">
        <JsonBlock value={props.input} />
      </DetailSection>
      {props.call?.structuredOutput !== undefined ? (
        <DetailSection label="Result">
          <JsonBlock value={props.call.structuredOutput} />
        </DetailSection>
      ) : (
        <Output {...props} />
      )}
    </div>
  ),
}
