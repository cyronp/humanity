import { describe, expect, it } from "vitest"
import { matchScore, rankMatches, type Rankable } from "@/features/palette/rank"

const item = (title: string, ...keywords: ReadonlyArray<string>): Rankable => ({ title, keywords })
const ranked = (items: ReadonlyArray<Rankable>, query: string) =>
  rankMatches(items, (each) => each, query).map(({ title }) => title)

describe("rankMatches", () => {
  it("puts a setting's own name before a loose match, wherever it was listed", () => {
    expect(
      ranked(
        [
          item("Color theme: Vitesse", "theme", "near black and white, with a quiet green"),
          item("Settings: Terminal", "scrollback"),
          item("Scrollback", "terminal", "history"),
        ],
        "Scrollback",
      ),
    ).toEqual(["Scrollback", "Settings: Terminal"])
  })

  it("orders by the title's start, its words, its middle, then what describes it", () => {
    expect(
      ranked(
        [
          item("Usage", "report"),
          item("Unreported errors"),
          item("Fix the report"),
          item("Report an issue"),
        ],
        "report",
      ),
    ).toEqual(["Report an issue", "Fix the report", "Unreported errors", "Usage"])
  })

  it("needs every word of the search, in any order", () => {
    const items = [item("New thread"), item("Next thread"), item("New branch")]
    expect(ranked(items, "thread new")).toEqual(["New thread"])
  })

  it("orders equal matches by use, then as listed", () => {
    const items = [item("Open files"), { ...item("Open notes"), use: 2 }, item("Open git")]
    expect(ranked(items, "open")).toEqual(["Open notes", "Open files", "Open git"])
  })

  it("falls back to loose matches only when nothing else matches", () => {
    const items = [item("New thread"), item("Usage")]
    expect(ranked(items, "nwthread")).toEqual(["New thread"])
    expect(ranked(items, "zzzz")).toEqual([])
  })

  it("keeps the list as it is without a search", () => {
    expect(ranked([item("B"), item("A")], "  ")).toEqual(["B", "A"])
  })
})

describe("matchScore", () => {
  it("finds text without letters or digits only where it is written", () => {
    expect(matchScore(item("Fix the => arrow"), "=>")).toBe(3)
    expect(matchScore(item("Fix the arrow"), "=>")).toBe(0)
  })
})
