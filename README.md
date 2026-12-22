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

`-ExecutionPolicy Bypass` lets this one script run. [Read it first](install.ps1). It:

1. downloads the four tools into `MCP Tools` in your home folder and builds them
2. adds them to Claude Code for all your projects
3. puts a **Claude Code Toolbox** icon on your desktop

Run it again to update. Add `-NoRegister` to only download and build.

**macOS and Linux:** the installer is Windows only. Each tool's page has the commands to install it by hand.

## The dashboards

Double-click the desktop icon. Usage radar and prompt vault open any time. Token savings and Codex conversations appear while Claude Code is running, because those numbers live inside the running server.

![Token savings page](docs/savings.png)

The screenshot uses the small sample project in token diet. Figures are estimates, and compare with reading every file in full, so treat them as a best case.

## Privacy

The home page and dashboards listen on `127.0.0.1` only. So that the home page can link to them, running copies of codex bridge and token diet save their private page address in `.mcp-toolbox` in your home folder. Codex bridge sends what you ask it about to Codex, and usage radar fetches public release notes and feeds.

## Remove

```powershell
claude mcp remove --scope user codex-bridge
claude mcp remove --scope user token-diet
claude mcp remove --scope user usage-radar
claude mcp remove --scope user prompt-vault
```

Then delete the `MCP Tools` and `.mcp-toolbox` folders and the desktop icon.

## Status

Early release, built by one person with Claude Code. If something breaks, please open an issue.

## Licence

MIT
