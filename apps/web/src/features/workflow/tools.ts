import type { WorkflowTool } from "@humanity/contracts"

export interface WorkflowToolInfo {
  readonly tool: WorkflowTool
  readonly label: string
  readonly detail: string
  readonly keywords: ReadonlyArray<string>
}

export const WORKFLOW_GROUPS: ReadonlyArray<{
  readonly title: string
  readonly tools: ReadonlyArray<WorkflowToolInfo>
}> = [
  {
    title: "In a thread",
    tools: [
      {
        tool: "proof",
        label: "Proof of work",
        detail: "What was verified after a turn, and what was not",
        keywords: ["evidence", "requirements", "checks", "verified"],
      },
      {
        tool: "replay",
        label: "Replay",
        detail: "A thread's timeline, its states compared, and the turn that broke a check",
        keywords: ["timeline", "history", "bisect", "what broke"],
      },
      {
        tool: "visualChecks",
        label: "Visual checks",
        detail: "Before and after pictures, three screen sizes and recorded steps",
        keywords: ["screenshot", "responsive", "adjust", "frontend", "steps"],
      },
      {
        tool: "stuck",
        label: "Notice a stuck agent",
        detail: "Points out an agent that keeps failing the same way",
        keywords: ["loop", "repeated", "failing"],
      },
      {
        tool: "limitHandoff",
        label: "Continue when a plan runs out",
        detail: "Offers to hand the thread to another agent at a usage limit",
        keywords: ["limit", "handoff", "quota"],
      },
    ],
  },
  {
    title: "Writing to agents",
    tools: [
      {
        tool: "dictation",
        label: "Voice input",
        detail: "A microphone in the message box",
        keywords: ["dictation", "speech", "microphone"],
      },
      {
        tool: "library",
        label: "Templates and bookmarks",
        detail: "Prompts to use again, and messages to find again",
        keywords: ["prompts", "saved", "reuse"],
      },
      {
        tool: "memory",
        label: "Project memory",
        detail: "Rules every agent of a project gets, and the decisions behind the code",
        keywords: ["remember", "conventions", "architecture", "rules"],
      },
    ],
  },
  {
    title: "Across threads and models",
    tools: [
      {
        tool: "briefing",
        label: "Since you were away",
        detail: "What happened in your threads, on the start page and in the sidebar",
        keywords: ["updates", "briefing", "news"],
      },
      {
        tool: "mergeTools",
        label: "Activity map and merge simulator",
        detail: "Which files agents work on, and whether their branches merge",
        keywords: ["overlap", "conflicts", "branches"],
      },
      {
        tool: "arena",
        label: "Arena",
        detail: "One prompt on several models, compared side by side",
        keywords: ["compare models", "runs"],
      },
      {
        tool: "outcomes",
        label: "Model outcomes",
        detail: "How each model did on your work, by your own checks",
        keywords: ["statistics", "success", "models"],
      },
    ],
  },
]
