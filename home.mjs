#!/usr/bin/env node
// The Claude Code Toolbox home page: one place to open all four dashboards.
// Listens on 127.0.0.1 only, behind a random path. No dependencies.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSS, JS } from "./theme.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const data = process.env.MCP_TOOLBOX_DIR || path.join(homedir(), ".mcp-toolbox");
const homeFile = path.join(data, "home.json");
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\/[\w\-./?=&]*$/;
const IDLE_MS = 2 * 60 * 60 * 1000;
const noOpen = process.argv.includes("--no-open");
process.title = "Claude Code Toolbox";

function openBrowser(url) {
  if (noOpen) return;
  const [command, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(command, args, { stdio: "ignore", detached: true })
    .on("error", () => console.log(`Open this address: ${url}`))
    .unref();
}

// Already running? Just show it again.
try {
  const old = JSON.parse(readFileSync(homeFile, "utf8")).url;
  if (LOCAL.test(old) && (await fetch(old, { signal: AbortSignal.timeout(1500) })).ok) {
    openBrowser(old);
    process.exit(0);
  }
} catch {
  // No earlier copy.
}

// Usage radar and prompt vault read from disk, so the home page runs them itself.
const own = {
  "usage-radar": { args: ["--ui"] },
  "prompt-vault": { args: ["--ui", "--no-open"] },
};

function start(id) {
  const tool = own[id];
  const entry = path.join(here, id, "dist", "index.js");
  tool.url = undefined;
  tool.problem = undefined;
  if (!existsSync(entry)) {
    tool.problem = "Not installed. Run install.ps1 again.";
    return;
  }
  // The pipe to stdin stays open for as long as this process lives.
  tool.child = spawn(process.execPath, [entry, ...tool.args], { cwd: here, stdio: ["pipe", "ignore", "pipe"] });
  let errors = "";
  tool.child.stderr.on("data", (chunk) => {
    errors = (errors + chunk).slice(-2000);
    tool.url ??= /http:\/\/127\.0\.0\.1:\d+\/\S*/.exec(errors)?.[0];
  });
  const stopped = () => {
    tool.child = undefined;
    tool.url = undefined;
    tool.problem = errors.trim().split("\n").pop() || "It stopped unexpectedly.";
  };
  tool.child.on("error", stopped);
  tool.child.on("exit", stopped);
}

/** Pages announced by the copies of codex-bridge and token-diet that Claude is running. */
function liveViews(id) {
  const folder = path.join(data, "live");
  let names = [];
  try {
    names = readdirSync(folder).filter((name) => name.startsWith(`${id}-`) && name.endsWith(".json"));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const file = path.join(folder, name);
    try {
      const { url, cwd, pid } = JSON.parse(readFileSync(file, "utf8"));
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code !== "EPERM") throw error;
      }
      // Folders the desktop app makes itself have names that mean nothing to people.
      const folder = path.basename(String(cwd));
      return LOCAL.test(url) ? [{ url, label: /^scratch-\d/.test(folder) || !folder ? "Claude session" : folder }] : [];
    } catch {
      rmSync(file, { force: true });
      return [];
    }
  });
}

function state() {
  const mine = (id) => {
    const { url, problem, child } = own[id];
    if (!child && !problem) start(id);
    return { id, views: url ? [{ url, label: "Open" }] : [], problem };
  };
  const live = (id) => ({ id, views: liveViews(id) });
  return { tools: [mine("usage-radar"), mine("prompt-vault"), live("token-diet"), live("codex-bridge")] };
}

const page = (nonce) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Claude Code Toolbox</title>
<link rel="icon" href="data:,">
<style nonce="${nonce}">
${CSS}
#tools{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(340px,1fr))}
.tool{display:flex;flex-direction:column;gap:12px}
.name{display:flex;gap:12px;align-items:center}
.name h2{margin:0;font-size:17px;flex:1}
.tool p{margin:0;color:var(--ink2)}
.tool .try{margin:0}
.open{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}
.open .btn{font-size:15px;padding:10px 22px}
.wait{color:var(--ink2);font-size:13px}
footer{margin-top:20px;color:var(--ink2);font-size:13px}
</style>
</head>
<body>
<main class="wrap">
<header class="top">
<div class="logo">CT</div>
<div class="grow"><h1>Claude Code Toolbox</h1><p class="sub">Four helpers for Claude Code. Open one, or copy a sentence and paste it into Claude.</p></div>
<button id="theme" type="button">Theme</button>
<button id="quit" type="button">Quit</button>
</header>
<div id="tools"></div>
<footer>Everything here stays on this computer. Keep this tab open while you use it.</footer>
</main>
<script nonce="${nonce}">
"use strict";
${JS}
const TOOLS = {
  "usage-radar": { logo: "Ur", name: "Usage radar", about: "When your limits reset, and how much you have used.", say: "Check my reset window." },
  "prompt-vault": { logo: "Pv", name: "Prompt Vault", about: "Ready-made prompts to copy into Claude.", say: "Suggest the best workflow for what I am about to build." },
  "token-diet": { logo: "Td", name: "Token savings", about: "How much less text Claude had to read.", say: "Use token-diet to show me the outline of this project." },
  "codex-bridge": { logo: "Cx", name: "Codex conversations", about: "What Claude asked Codex, and what came back.", say: "Ask Codex to review my uncommitted changes." },
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const cards = {};
for (const [id, info] of Object.entries(TOOLS)) {
  const card = el("section", "card tool");
  const name = el("div", "name");
  const pill = el("span", "pill", "Starting");
  name.append(el("div", "logo", info.logo), el("h2", "", info.name), pill);
  const open = el("div", "open");
  card.append(name, el("p", "", info.about), tryList([info.say]), open);
  document.getElementById("tools").append(card);
  cards[id] = { pill, open, last: "" };
}
function show(tool) {
  const card = cards[tool.id];
  const signature = JSON.stringify(tool);
  if (signature === card.last) return;
  card.last = signature;
  const ready = tool.views.length > 0;
  const live = tool.id === "token-diet" || tool.id === "codex-bridge";
  card.pill.textContent = ready ? (live ? "Live" : "Ready") : tool.problem ? "Problem" : live ? "Waiting" : "Starting";
  card.pill.className = "pill " + (ready ? "ok" : tool.problem ? "bad" : "busy");
  card.open.replaceChildren(...tool.views.map((view) => {
    const link = el("a", "btn primary", live ? "Open (" + view.label + ")" : "Open");
    link.href = view.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }));
  if (!ready) card.open.append(el("span", "wait", tool.problem || (live ? "Its page appears here while Claude Code is running." : "Starting\\u2026")));
}
let closed = false;
async function refresh() {
  if (closed) return;
  try {
    const response = await fetch("state", { cache: "no-store" });
    (await response.json()).tools.forEach(show);
  } catch {
    Object.values(cards).forEach((card) => { card.last = ""; card.pill.textContent = "Closed"; card.pill.className = "pill bad"; card.open.replaceChildren(el("span", "wait", "Double-click Claude Code Toolbox on your desktop to start it again.")); });
  }
}
document.getElementById("quit").addEventListener("click", async () => {
  await fetch("quit", { method: "POST" }).catch(() => {});
  setTimeout(refresh, 400);
});
refresh();
setInterval(refresh, 2000);
</script>
</body>
</html>`;

const token = randomBytes(18).toString("base64url");
let port = 0;
let lastSeen = Date.now();

const server = createServer((request, response) => {
  const reply = (status, type, body, extra = {}) => {
    response.writeHead(status, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      ...extra,
    });
    response.end(body);
  };
  // A rebound DNS name would arrive with a foreign Host header.
  const host = request.headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return reply(403, "text/plain", "Forbidden");
  const route = (request.url ?? "").split("?")[0];
  if (request.method === "POST" && route === `/${token}/quit`) {
    reply(200, "text/plain", "Bye");
    return void setTimeout(() => process.exit(0), 100);
  }
  if (request.method !== "GET") return reply(405, "text/plain", "Method not allowed");
  if (route === `/${token}/`) {
    lastSeen = Date.now();
    const nonce = randomBytes(16).toString("base64");
    return reply(200, "text/html", page(nonce), {
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    });
  }
  if (route === `/${token}/state`) {
    lastSeen = Date.now();
    return reply(200, "application/json", JSON.stringify(state()));
  }
  reply(404, "text/plain", "Not found");
});

process.on("exit", () => {
  for (const tool of Object.values(own)) tool.child?.kill();
  rmSync(homeFile, { force: true });
});
for (const name of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(name, () => process.exit(0));
setInterval(() => Date.now() - lastSeen > IDLE_MS && process.exit(0), 60_000);

server.listen(0, "127.0.0.1", () => {
  port = server.address().port;
  const url = `http://127.0.0.1:${port}/${token}/`;
  mkdirSync(data, { recursive: true });
  writeFileSync(homeFile, JSON.stringify({ url }), { mode: 0o600 });
  Object.keys(own).forEach(start);
  console.log("Claude Code Toolbox is running. Close this window, or press Quit on the page, to stop it.");
  console.log(url);
  openBrowser(url);
});
