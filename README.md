# Claude Code Toolbox

Four small MCP servers for Claude Code, one installer, and a home page that opens their dashboards. Everything runs on your computer.

![The home page with all four tools](docs/home.png)

| Tool | What it does | Ask Claude |
| --- | --- | --- |
| [usage radar](https://github.com/Nahomhacks/mcp-usage-radar) | Estimates when your usage limit resets and shows how fast you are using it | "Check my reset window." |
| [prompt vault](https://github.com/Nahomhacks/mcp-prompt-vault) | Copy-paste prompts and `CLAUDE.md` / `AGENTS.md` playbooks | "Suggest the best workflow for what I am about to build." |
| [token diet](https://github.com/Nahomhacks/mcp-token-diet) | Lets Claude read outlines of your code before whole files | "Use token-diet to show me the outline of this project." |
| [codex bridge](https://github.com/Nahomhacks/mcp-codex-bridge) | Lets Claude ask your local Codex CLI for a second opinion | "Ask Codex to review my uncommitted changes." |

## Install (Windows)

You need [Node.js](https://nodejs.org) 22 or newer, [Git](https://git-scm.com) and [Claude Code](https://claude.com/claude-code). Codex bridge also needs the [Codex CLI](https://github.com/openai/codex), signed in.

```powershell
git clone https://github.com/Nahomhacks/claude-code-toolbox.git
cd claude-code-toolbox
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

`-ExecutionPolicy Bypass` lets this one script run. [Read it first](install.ps1), along with the [small helper](installer-helper.mjs) it uses. It:

1. downloads the four tools into `MCP Tools` in your home folder and builds them
2. adds them to Claude Code for all your projects
3. puts a **Claude Code Toolbox** icon on your desktop

Each tool is installed at a fixed commit, listed at the top of `install.ps1`, so you get that version and not whatever is on the tool's `main` branch today. To update, run `git pull` in the `claude-code-toolbox` folder and then run the installer again.

| Option | What it does |
| --- | --- |
| `-Dest <folder>` | Install somewhere other than `MCP Tools` in your home folder |
| `-NoRegister` | Only download and build. Claude Code and the desktop are left alone |
| `-Force` | Replace existing Claude Code entries with the same names without asking, for unattended runs |

What it leaves alone:

- A tool is downloaded and built in a temporary folder first. If that fails, the copy you already have stays as it is, the other tools are still installed, and the summary at the end says what went wrong.
- If Claude Code already has a server called `codex-bridge`, `token-diet`, `usage-radar` or `prompt-vault` that runs from somewhere else, the installer asks before replacing it. With nobody to answer, it keeps yours. If adding the new entry fails, the old one is put back.
- If a tool folder was not downloaded by this installer, or holds your own files, changes or commits, it is renamed to `<tool>.old-<date>` instead of being deleted.

**macOS and Linux:** the installer is Windows only. Each tool's page has the commands to install it by hand.

## The dashboards

Double-click the desktop icon. Usage radar and prompt vault open any time. Token savings and Codex conversations appear while Claude Code is running, because those numbers live inside the running server.

![Token savings page](docs/savings.png)

The screenshot uses the small sample project in token diet. Figures are estimates, and compare with reading every file in full, so treat them as a best case.

## Privacy

The home page and dashboards listen on `127.0.0.1` only. The installer reads Claude Code's settings file to see whether a server with the same name is already there. So that the home page can link to them, running copies of codex bridge and token diet save their private page address in `.mcp-toolbox` in your home folder. Codex bridge sends what you ask it about to Codex, and usage radar fetches public release notes and feeds.

## Remove

```powershell
claude mcp remove --scope user codex-bridge
claude mcp remove --scope user token-diet
claude mcp remove --scope user usage-radar
claude mcp remove --scope user prompt-vault
```

Then delete the `MCP Tools` and `.mcp-toolbox` folders and the desktop icon.

## Status

Early release, built by one person with Claude Code. If something breaks, please open an issue. Changes are listed in the [changelog](CHANGELOG.md).

## Working on the installer

```powershell
node --test test/install.test.mjs
```

The tests run on Windows, with Windows PowerShell and, if installed, PowerShell 7. They use a fake `claude`, local git repositories and temporary folders, so they need no network and do not touch your settings or desktop.

At each release, move the pinned commits at the top of `install.ps1` to the versions being released.

## Licence

MIT
