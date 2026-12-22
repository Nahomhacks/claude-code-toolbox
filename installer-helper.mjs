// The parts of install.ps1 that are safer in Node.
//
//   inspect <name> <folder>   What is Claude Code's user-scope entry called <name>?
//                             TOOLBOX_WANT holds the entry the installer is about to add.
//   restore <name>            Put back the entry held in TOOLBOX_SAVED.
//   remove <path>             Delete a folder, without following links inside it.
//
// Entries travel base64-encoded and replies are plain ASCII, so Windows PowerShell
// never re-encodes a path with non-English characters in it.
import { existsSync, promises, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

/** The file in which Claude Code keeps user-scope servers. */
function configFile() {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const inside = path.join(dir || path.join(homedir(), ".claude"), ".config.json");
  return existsSync(inside) ? inside : path.join(dir || homedir(), ".claude.json");
}

function load() {
  const file = configFile();
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

const shape = (entry) => [entry.type ?? "stdio", entry.command, entry.args ?? [], entry.env ?? {}];

/** True if the entry runs a program or script that lives inside the folder. */
function runsFrom(entry, folder) {
  const root = path.win32.join(folder, "\\").toLowerCase();
  return [entry.command, entry.args?.[0]].some(
    (value) => typeof value === "string" && path.win32.normalize(value).toLowerCase().startsWith(root),
  );
}

/** A short description for the question "replace it?". Never includes env values or headers. */
function describe(entry) {
  if (entry.command) return [entry.command, entry.args?.[0]].filter(Boolean).join(" ");
  try {
    return `a remote server at ${new URL(entry.url).host}`;
  } catch {
    return "a server of another kind";
  }
}

function inspect(name, folder) {
  const entry = load().mcpServers?.[name];
  if (entry === undefined) return { state: "none" };
  const want = JSON.parse(process.env.TOOLBOX_WANT);
  const state = isDeepStrictEqual(shape(entry), shape(want)) ? "same" : runsFrom(entry, folder) ? "ours" : "other";
  return { state, shows: describe(entry), saved: Buffer.from(JSON.stringify(entry)).toString("base64") };
}

function restore(name) {
  const config = load();
  config.mcpServers ??= {};
  config.mcpServers[name] = JSON.parse(Buffer.from(process.env.TOOLBOX_SAVED, "base64").toString("utf8"));
  const file = configFile();
  const temp = `${file}.toolbox-${process.pid}`;
  writeFileSync(temp, JSON.stringify(config, null, 2), { mode: 0o600 });
  try {
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

const ascii = (value) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

const [action, target, folder] = process.argv.slice(2);
try {
  if (action === "inspect") console.log(ascii(inspect(target, folder)));
  else if (action === "restore") restore(target);
  else if (action === "remove") await promises.rm(target, { recursive: true, force: true, maxRetries: 3 });
  else throw new Error(`Unknown action: ${action}`);
} catch (error) {
  // A JSON error message can quote the file, which may hold secrets.
  console.error(error instanceof SyntaxError ? `${configFile()} is not valid JSON.` : error.message);
  process.exitCode = 1;
}
