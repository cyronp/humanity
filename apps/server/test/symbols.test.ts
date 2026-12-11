import { assert, describe, it } from "@effect/vitest"
import { parseSymbolGrep, symbolGrepPattern } from "@humanity/contracts"
import { Effect } from "effect"
import { git, tempRepo } from "./helpers.ts"

const grep = (repo: string, query: string) =>
  git(
    repo,
    "grep",
    "-n",
    "-I",
    "-i",
    "-E",
    "--untracked",
    "--exclude-standard",
    "--null",
    "--no-color",
    "-e",
    symbolGrepPattern(query),
  )

describe("symbol search", () => {
  it.effect("finds definitions by part of their name, best matches first", () =>
    Effect.gen(function* () {
      const repo = yield* tempRepo({
        "src/log.ts": "export function parseLog(text: string) {}\nconst logParser = 1\n",
        "src/other.py": "def parse_log_line(line):\n    pass\n",
        "src/usage.ts": "parseLog(input)\n",
        "src/Widget.tsx": "export default class LogView extends Component {}\n",
      })
      const found = parseSymbolGrep(grep(repo, "log"), "log")
      assert.deepStrictEqual(
        found.map((symbol) => [symbol.name, symbol.kind, symbol.path, symbol.line]),
        [
          ["LogView", "class", "src/Widget.tsx", 1],
          ["logParser", "constant", "src/log.ts", 2],
          ["parseLog", "function", "src/log.ts", 1],
          ["parse_log_line", "function", "src/other.py", 1],
        ],
      )
    }),
  )
})
