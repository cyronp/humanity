export type GitVerb = "commit" | "push"

const OPERATORS = new Set([";", "&", "|", "(", ")", "<", ">", "{", "}", "\n", "\r", "`"])

const VALUE_OPTIONS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--attr-source",
])

const MAX_NESTING = 4

const LINE_CONTINUATION = /[\\`]\r?\n/g

const isSpace = (char: string) => char === " " || char === "\t"

const wordsOf = (command: string): ReadonlyArray<string | null> => {
  const words: Array<string | null> = []
  let word = ""
  let started = false
  let quote: string | undefined
  const end = () => {
    if (started) words.push(word)
    word = ""
    started = false
  }
  for (const char of command.replace(LINE_CONTINUATION, " ")) {
    if (quote !== undefined) {
      if (char === quote) quote = undefined
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (isSpace(char)) {
      end()
    } else if (OPERATORS.has(char)) {
      end()
      words.push(null)
    } else {
      word += char
      started = true
    }
  }
  end()
  return words
}

const isGit = (word: string): boolean => {
  const name = word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1).toLowerCase()
  return name === "git" || name === "git.exe" || name === "git.cmd"
}

const FOLDER_COMMANDS = new Set(["cd", "pushd", "chdir", "set-location", "sl"])
const FOLDER_OPTIONS = new Set(["-C", "--work-tree", "--git-dir", "-Path", "-LiteralPath"])

const collectFolders = (command: string, depth: number, found: Set<string>): void => {
  const words = wordsOf(command)
  words.forEach((word, index) => {
    if (word === null) return
    if (/\s/.test(word) && depth < MAX_NESTING) collectFolders(word, depth + 1, found)
    const inline = /^--(?:work-tree|git-dir)=(.+)$/.exec(word)?.[1]
    if (inline !== undefined) found.add(inline)
    const named = words[index + 1]
    if (named == null || named === "" || named === "-") return
    if (FOLDER_OPTIONS.has(word)) found.add(named)
    else if (FOLDER_COMMANDS.has(word.toLowerCase()) && !named.startsWith("-")) found.add(named)
    else if (word.toLowerCase() === "cd" && (named === "--" || named === "/d")) {
      const next = words[index + 2]
      if (next != null) found.add(next)
    }
  })
}

export const foldersNamedIn = (command: string): ReadonlyArray<string> => {
  const found = new Set<string>()
  collectFolders(command, 0, found)
  return [...found]
}

const collect = (command: string, depth: number, found: Set<GitVerb>): void => {
  const words = wordsOf(command)
  for (let index = 0; index < words.length; index++) {
    const word = words[index]
    if (word === null || word === undefined) continue
    if (/\s/.test(word) && depth < MAX_NESTING) collect(word, depth + 1, found)
    if (!isGit(word)) continue
    let next = index + 1
    for (let option = words[next]; option?.startsWith("-") === true; option = words[next]) {
      next += VALUE_OPTIONS.has(option) ? 2 : 1
    }
    const verb = words[next]
    if (verb === "commit" || verb === "push") found.add(verb)
    index = Math.min(next, words.length) - 1
  }
}

export const gitVerbsIn = (command: string): ReadonlyArray<GitVerb> => {
  const found = new Set<GitVerb>()
  collect(command, 0, found)
  return [...found]
}
