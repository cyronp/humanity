import { describe, expect, it } from "vitest"
import { composeMessage, type DraftBlock, pasteLabel } from "@/features/chat/blocks"
import { readSentMessage } from "@/features/chat/sentBlocks"

const block = (kind: DraftBlock["kind"], text: string): DraftBlock => ({
  id: kind,
  kind,
  title: "",
  text,
})

const read = (text: string) => {
  const sent = readSentMessage(text)
  return {
    text: sent.text,
    blocks: sent.blocks.map(({ kind, title, detail }) => [kind, title, detail]),
  }
}

describe("what was attached to a sent message", () => {
  it("leaves a message without attachments untouched", () => {
    const text = "  Fix this\r\n\r\n\r\nplease "
    expect(readSentMessage(text)).toEqual({ text, blocks: [] })
  })

  it("gives back a paste exactly, whatever is in it", () => {
    const pasted = "first\n\nIssue #3: x\n\nhttps://a.dev\n```\nlast"
    const sent = readSentMessage(
      composeMessage("Look", [
        { ...block("paste", pasted), ...pasteLabel(pasted) },
        block("terminal", "From terminal dev:\n\n```console\nready\n```"),
      ]),
    )
    expect(sent.text).toBe("Look")
    expect(sent.blocks.map((each) => each.kind)).toEqual(["paste", "terminal"])
    expect(sent.blocks[0]?.text).toBe(pasted)
    expect(sent.blocks[0]?.detail).toBe("7 lines")
  })

  it("gives back a citation without its quote marks", () => {
    const sent = readSentMessage(composeMessage("Why?", [block("citation", "one\n\ntwo")]))
    expect(sent.text).toBe("Why?")
    expect(sent.blocks).toEqual([
      { kind: "citation", title: "Agent reply", detail: "one two", text: "one\n\ntwo" },
    ])
  })

  it("reads checks, terminals and issues, and keeps the words around them", () => {
    expect(
      read(
        [
          "Please help",
          "1 check failed.\n\n`npm test` failed with exit code 1:\n\n```\nboom\n```\n\nFix what fails, then run the checks again.",
          "Then this",
          "This command failed with exit code 2 in C:\\app:\n\n```console\n$ npm run lint\nbad\n```",
          "Issue #12: Broken page\n\nhttps://github.com/a/b/issues/12\n\nIt breaks.",
        ].join("\n\n"),
      ),
    ).toEqual({
      text: "Please help\n\nThen this",
      blocks: [
        ["checks", "Checks output", "npm test"],
        ["terminal", "npm run lint", expect.any(String)],
        ["issue", "Issue #12", "Broken page"],
      ],
    })
  })
})
