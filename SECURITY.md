# Security policy

Humanity runs a local daemon that lets a coding agent read files, edit files and run commands on your machine, so security reports are taken seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub:
<https://github.com/cyronp/humanity/security/advisories/new>

Include what you found, how to reproduce it and what an attacker could do with it. You can expect a first answer within a few days.

## Supported versions

Only the latest release and the `main` branch receive security fixes.

## Security model

- The daemon binds to `127.0.0.1` only and refuses WebSocket connections without the token in `~/.humanity/auth-token`. Treat that token like a password.
- Never expose the daemon's port to a network without putting your own authenticated, encrypted tunnel in front of it.
- Threads in **Auto mode** run commands and edit files without asking. Use **Ask me** for repositories or tasks you do not trust. Threads in **Plan first** change no file until you accept a plan, then work in the mode you pick there.
- Humanity never uses the Agent SDK's `bypassPermissions` mode, and never writes outside `~/.humanity/` or the folder a session works in, unless you allow an agent's file change there.
- API keys and tokens are never stored in the database. A secret you give an agent is kept in a file in `~/.humanity/secrets`, readable by your user only, and deleted when the agent stops. The agent's commands can read it, so give one only to an agent you trust with it.
- An app you add in Settings can open threads in any project, in that project's mode, so in Auto mode it can run commands. Treat its key like a password. Remove the app to cut it off.
- In Auto mode an agent can also set up what runs later: an MCP server, a preset, a project's scripts and checks, a scheduled thread. These also act on threads in stricter modes: a check runs after their turns too. In the other modes the agent asks first. Scheduled threads run only while Humanity is open, and Settings lists them all.
