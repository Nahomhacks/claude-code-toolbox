// Stands in for `claude mcp add|remove --scope user`, for install.test.mjs.
// Behaves like the real command where it matters: an option it does not know, before "--",
// is an error, and so is adding a name that already exists.
// Loaded two ways: run by the claude.cmd / claude.ps1 shims, or preloaded into a copy of
// node.exe named claude.exe.
const fs = require("node:fs");
const path = require("node:path");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function run(args) {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  if (!dir) fail("fake claude: CLAUDE_CONFIG_DIR is not set");
  const file = path.join(dir, ".claude.json");
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  config.mcpServers ??= {};
  fs.appendFileSync(path.join(dir, "calls.log"), `${JSON.stringify(args)}\n`);

  const [mcp, action, ...rest] = args;
  if (mcp !== "mcp") fail("fake claude: only mcp");
  const separator = rest.indexOf("--");
  const head = separator < 0 ? rest : rest.slice(0, separator);
  const tail = separator < 0 ? [] : rest.slice(separator + 1);
  const words = [];
  const env = {};
  for (let i = 0; i < head.length; i++) {
    if (head[i] === "--scope") i++;
    else if (head[i] === "-e") {
      const [key, ...value] = head[++i].split("=");
      env[key] = value.join("=");
    } else if (head[i].startsWith("-")) fail(`error: unknown option '${head[i]}'`);
    else words.push(head[i]);
  }
  const [name, ...positional] = words;

  if (action === "remove") {
    if (!config.mcpServers[name]) fail(`No MCP server named "${name}" in user scope`);
    delete config.mcpServers[name];
  } else if (action === "add") {
    if (process.env.FAKE_CLAUDE_FAIL_ADD === name) fail("fake claude: add failed on purpose");
    if (config.mcpServers[name]) fail(`MCP server ${name} already exists in user config`);
    const [command, ...commandArgs] = [...positional, ...tail];
    config.mcpServers[name] = { type: "stdio", command, args: commandArgs, env };
  } else fail("fake claude: add or remove only");
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
}

if (require.main === module) run(process.argv.slice(2));
else if (path.basename(process.execPath).toLowerCase() === "claude.exe") {
  // Node has turned the first argument ("mcp") into a full path by now.
  const [first, ...others] = process.argv.slice(1);
  run([path.basename(first), ...others]);
  process.exit(0);
}
