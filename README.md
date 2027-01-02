<h1 align="center">
  <img src="apps/desktop/build/icon.png" alt="" width="56" valign="middle" /> Humanity
</h1>

<p align="center">
  <a href="https://github.com/cyronp/humanity/releases/latest"><img src="docs/assets/badge-download.svg" alt="Download the latest release" /></a>
  <img src="docs/assets/badge-platform.svg" alt="Platform: Windows" />
  <a href="LICENSE"><img src="docs/assets/badge-license.svg" alt="License: MIT" /></a>
</p>

<h3 align="center">Run coding agents in threads, and decide how much each one does on its own.</h3>

<p align="center">
  Bring the agents you already use: Claude Code, Codex, Kiro or Antigravity, signed in with your own plan.
  Each thread runs on its own, or asks you before every file change and command.
</p>

<h3 align="center"><a href="https://github.com/cyronp/humanity/releases/latest"><ins>Download for Windows</ins></a></h3>

<p align="center">
  <img src="docs/assets/readme-hero.jpg" alt="Humanity with a thread that added rate limiting to an API: the agent's work folded into phases, the diff in Source control and the tests passing in the terminal" width="960" />
</p>

## Features

- **Threads, side by side.** Run as many agents as you like, across projects and providers. The sidebar shows which are working, which need you and which stopped on an error, and <kbd>Alt</kbd>+click opens one beside the thread you're in.
- **Threads without a project.** Pick _No project_ to research something or run checks on your computer. The thread gets a folder of its own instead of a repository and a branch.
- **Autonomy per thread.** _Auto mode_ runs everything, _Accept edits_ asks before commands and tools, _Ask me_ shows every file change as a diff and every command before it runs, and _Plan first_ changes no file until you accept the agent's plan.
- **The agent's own commands.** `/` in a thread also lists what its agent takes: `/compact` on Claude Code and Codex, your own Claude Code commands, and whatever an ACP agent offers.
- **Goals.** Type `/goal` and an objective in an idle thread. Pick a turn limit and whether to delegate or run checks. The agent goes on by itself within that limit, under the thread's permissions. It waits for the agents it handed work to and picks up their results, and one task can start after another. Pause it whenever you like; it goes on after a restart.
- **Agents that split the work.** In Auto mode, an agent can give parts of a big task to up to four others, each in its own worktree, and bring the results together.
- **Keeps working while you are away.** The desktop app keeps the computer awake while agents work, and can open in the tray when you sign in.
- **Side questions.** Type `/side` and a question to open a read-only conversation beside the thread. Add the answer to your main draft when it's useful.
- **Drafts and queued messages.** Press <kbd>Ctrl</kbd>+<kbd>S</kbd> in the composer to set a draft aside or bring it back. Edit a queued message in place while the agent works.
- **Every call is visible.** Expand a turn to see the agent's steps and open each tool call.
- **Plan limits.** In _Settings → Usage_, compare consumption with the time elapsed in each known quota window. Hover over a bar or focus it with the keyboard to see the difference in percentage points.
- **Worktrees in one click.** A thread starts in your checkout and moves into its own branch and worktree whenever you want.
- **Source control.** Changes, commits, sync, pull requests and their checks on GitHub or GitLab, and review comments that go back to the agent.
- **Terminals shared with the agent.** Tabs in a dock under the chat. You type in them freely, and the agent can use them too, under the thread's permissions.
- **Agents that can use the app.** Ask one to open a pull request, set up a project, change your settings or theme, schedule a thread, or show you a mockup in the chat. When it needs a token, you type it in a private field.
- **Files and a browser.** An editor for the thread's folder, and a browser for your local dev server, with element picking and screenshots into the chat.
- **Checkpoints, rewind and fork.** Go back to before any message, or fork a thread into a new worktree to try another approach.
- **Switch models mid-thread.** Move a thread to another provider and keep the conversation, for example when you run out of quota.
- **Compare models.** Send one prompt to up to four models at once and keep the run you like best. Open their pages side by side, or ask another agent for its opinion.
- **Keep rules.** Turn a message into a rule in the project's `AGENTS.md` or `CLAUDE.md`, without leaving the chat.
- **Skills you can switch off.** Turn off a single skill everywhere, in Settings, or in one project. Claude Code and Codex then leave it out; Kiro and Antigravity go on reading the ones in their own folders.
- **Presets.** Start a thread with the skills, MCP servers and instructions for its kind of work. Pick one under <kbd>+</kbd> or with `/preset`, or give a project its own.
- **Templates.** Type <kbd>/</kbd> to start from a message you saved, and <kbd>Tab</kbd> to fill in its blanks.
- **Only the tools you want.** Settings, under Workflow, shows what each optional tool looks like and turns it on or off. Most start off.
- **Catch up quickly.** _Since you were away_ on Home, updates you can filter, quiet hours, and focus mode.
- **Continue from the terminal.** Bring in a conversation you had with Claude Code or Codex outside Humanity.
- **Command palette, search and usage.** <kbd>Ctrl</kbd>+<kbd>K</kbd> for everything, a search across every thread, and where your tokens and plan limits go.

## Supported agents

Humanity ships no agent of its own. It runs the CLI you installed and signed in to, the same one you use in a terminal:

<p>
  <kbd>Claude Code</kbd> <kbd>Codex</kbd> <kbd>Kiro (Beta)</kbd> <kbd>Antigravity (Beta)</kbd>
</p>

Settings, under Providers, shows each CLI's version, links to its install guide when it's missing, and has an Update button.

Each agent takes its own environment variables, launch options and extra models there too. To run Claude Code through a router such as OpenRouter or a local one, set `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN`, then add the router's models. Keys stay in a file only you can read. Claude Code also takes a backup model, which answers while yours is overloaded.

You can also add any other agent that speaks [ACP](https://agentclientprotocol.com), such as Goose, OpenCode or Gemini CLI: pick it from the public list, or type the command that starts it. Humanity can't promise that such an agent asks before it acts, so it runs only in Auto mode, and only in projects whose agent settings you trust. When it is not signed in, Settings offers the ways it signs in, in your browser or in a terminal.

## Install

1. Download the installer from the [latest release](https://github.com/cyronp/humanity/releases/latest) and run it. It isn't code-signed yet, so Windows SmartScreen asks first: choose **More info**, then **Run anyway**.
2. Install and sign in to at least one agent CLI, for example [Claude Code](https://code.claude.com/docs/en/setup) (`claude auth login`) or [Codex](https://github.com/openai/codex#installing-and-running-codex-cli) (`codex login`). You can also sign in from Humanity, in Settings under Providers. Make sure **git** is on your `PATH`.
3. Open Humanity. A short setup guide connects your accounts and adds your first repository.

To list and clone your GitHub or GitLab repositories, sign in with `gh auth login` or `glab auth login`, or save a token in Settings, under Repositories. Public repositories need no token.

> [!NOTE]
> To try what comes next, the [nightly build](https://github.com/cyronp/humanity/releases/tag/nightly) is rebuilt from `main` every night it changes. Before a new version updates the database, Humanity saves a backup under `~/.humanity/backups/`. To go back to an older build, choose **Restore** on that backup in Settings, under Data, quit Humanity without opening it again, then install the older build.

## Permissions

Pick a thread's mode next to the message box. You can change it while the agent works.

| Mode             | What waits for you                                                   |
| ---------------- | -------------------------------------------------------------------- |
| **Auto mode**    | Only what always asks, and questions from the agent. The default     |
| **Accept edits** | Commands, web and MCP tools. File changes in the thread's folder run |
| **Ask me**       | Every file change, command, web and MCP tool                         |
| **Plan first**   | The plan, before any file changes. Commands, web and MCP tools too   |

Some calls ask in every mode: a change to protected or sensitive files or outside the thread's folder, a commit or push that would carry a secret, turning on an MCP server you turned off, and deleting a server or a preset. Outside Auto mode, so does anything that runs later without asking, such as a new MCP server, a setup script or a scheduled thread.

Reads never ask. Every other call reaches Humanity's own check, so a CLI's settings file can't pre-approve a tool behind your back. A request is answered with **Allow**, **Always allow in this thread** or **Deny**, with an optional comment for the agent. A plan is answered with **Start**, in the mode you pick for the work, or with what to change.

## Privacy

Humanity has no telemetry, no analytics and no account. It runs entirely on your machine, and there is no server of ours that your data could reach: we never see your code, your prompts or how you use the app, and have nothing to share or sell.

- **Your data stays local.** Everything Humanity writes lives in `~/.humanity/` (or `HUMANITY_HOME`), plus the folder each thread works in. Nothing is deleted on a timer: ending a thread or removing a project is what removes its data.
- **Your agent talks to its own provider.** Prompts and code go from the CLI you signed in to (Claude Code, Codex, Kiro or Antigravity) to its provider, under that provider's terms, exactly as they do in your terminal.
- **GitHub and GitLab are contacted only for your repositories,** with your own login, to clone, sync and show pull requests. The desktop app also checks GitHub's releases page for updates, which you can turn off in Settings.
- **Credentials stay with their tools.** Humanity never stores your Claude, OpenAI, GitHub or GitLab credentials in its database: each CLI keeps its own login. Its daemon listens on `127.0.0.1` only and needs its token to connect.

## Run from source

Requires **Node.js 22.13 or newer** (24 LTS recommended).

```sh
npm install
npm run dev              # daemon and web app; open the link it prints
npm run dev:desktop      # the same, in the desktop app's window
npm run package:desktop  # build the installer for this machine
```

<details>
<summary>More commands, environment variables and the repository layout</summary>

```sh
npm run lint        # ESLint
npm run typecheck   # TypeScript
npm run test        # Vitest; never calls the Anthropic or GitHub APIs
npm run build       # production build
npm start           # serve the built app on http://127.0.0.1:7420
```

| Variable                | Default       | Purpose                                                   |
| ----------------------- | ------------- | --------------------------------------------------------- |
| `HUMANITY_HOME`         | `~/.humanity` | Data directory                                            |
| `HUMANITY_PORT`         | `7420`        | Port of `npm start`. It always binds to `127.0.0.1`       |
| `HUMANITY_DESKTOP_PORT` | `7421`        | Port of the desktop app's daemon                          |
| `ANTHROPIC_API_KEY`     | (none)        | Optional. Claude Code bills this key instead of your plan |
| `GITHUB_TOKEN`          | (none)        | Used when no token is saved and `gh` is not signed in     |
| `GITLAB_TOKEN`          | (none)        | The same for GitLab and `glab`                            |
| `GITLAB_HOST`           | `gitlab.com`  | The GitLab instance `GITLAB_TOKEN` is for                 |

| Path                 | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `apps/server`        | The Effect 4 daemon: RPC, agent bridges, git, GitHub, GitLab, SQLite    |
| `apps/desktop`       | The Electron shell: starts the daemon and shows the web app in a window |
| `apps/web`           | Vite + React 19 + TanStack Router + shadcn/ui                           |
| `packages/contracts` | Schemas and RPC groups shared by the daemon and the web app             |
| `packages/diff`      | Pure diff logic on top of jsdiff                                        |

</details>

## Security

Threads in Auto mode run commands without asking, so use **Ask me** for anything you don't trust. See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
