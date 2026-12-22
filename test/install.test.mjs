// Tests for install.ps1:  node --test test/install.test.mjs
// Windows only. No network and no real Claude Code: every run gets a temporary profile,
// config folder and desktop, a fake `claude`, and local git repositories in place of GitHub.
// INSTALLER_DIR=<folder> runs the same tests against another copy of the installer.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(process.env.INSTALLER_DIR || path.join(here, ".."));
const TOOLS = ["codex-bridge", "token-diet", "usage-radar", "prompt-vault"];
const SHIMS = ["exe", "cmd", "ps1"];
const windows = process.platform === "win32";

const where = (name) => {
  try {
    return execFileSync("where.exe", [name], { encoding: "utf8" }).split(/\r?\n/)[0];
  } catch {
    return undefined;
  }
};
const SHELLS = windows ? ["powershell", "pwsh"].map((name) => ({ name, file: where(name) })).filter((s) => s.file) : [];

let root;
let remote;

const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "core.autocrlf=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** Adds a commit to a stand-in repository and returns its id. */
function commit(name, version, { broken = false } = {}) {
  const repo = path.join(remote, `mcp-${name}.git`);
  writeFileSync(
    path.join(repo, "build.js"),
    // Like the real tools, the build deletes dist before it can fail.
    `const fs = require("fs");
fs.rmSync("dist", { recursive: true, force: true });
if (${broken}) process.exit(1);
fs.mkdirSync("dist");
fs.writeFileSync("dist/index.js", "// version ${version}\\n");
`,
  );
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "--allow-empty", "-m", version);
  return git(repo, "rev-parse", "HEAD");
}

before(() => {
  if (!windows) return;
  root = mkdtempSync(path.join(tmpdir(), "toolbox-test-"));
  remote = path.join(root, "remote");
  for (const name of TOOLS) {
    const repo = path.join(remote, `mcp-${name}.git`);
    mkdirSync(repo, { recursive: true });
    git(repo, "init", "--quiet", "--initial-branch=main");
    git(repo, "config", "uploadpack.allowReachableSHA1InWant", "true");
    const pkg = { name: `mcp-${name}`, version: "1.0.0" };
    writeFileSync(path.join(repo, "package.json"), JSON.stringify({ ...pkg, scripts: { build: "node build.js" } }));
    writeFileSync(path.join(repo, "package-lock.json"), JSON.stringify({ ...pkg, lockfileVersion: 3, requires: true, packages: { "": pkg } }));
    writeFileSync(path.join(repo, ".gitignore"), "node_modules/\ndist/\n");
    commit(name, "one");
  }
  for (const kind of SHIMS) {
    const dir = path.join(root, "shim", kind);
    mkdirSync(dir, { recursive: true });
    copyFileSync(path.join(here, "fake-claude.cjs"), path.join(dir, "fake-claude.cjs"));
  }
  copyFileSync(process.execPath, path.join(root, "shim", "exe", "claude.exe"));
  writeFileSync(path.join(root, "shim", "cmd", "claude.cmd"), `@echo off\r\n"${process.execPath}" "%~dp0fake-claude.cjs" %*\r\n`);
  // The shape of the claude.ps1 that npm writes.
  writeFileSync(
    path.join(root, "shim", "ps1", "claude.ps1"),
    `$basedir=Split-Path $MyInvocation.MyCommand.Definition -Parent
if ($MyInvocation.ExpectingInput) {
  $input | & "${process.execPath}"  "$basedir/fake-claude.cjs" $args
} else {
  & "${process.execPath}"  "$basedir/fake-claude.cjs" $args
}
exit $LASTEXITCODE
`,
  );
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** A throwaway user: profile, Claude config, desktop, and a copy of the installer. */
function sandbox(shell, { shim = "exe", scripts = "installer" } = {}) {
  const box = mkdtempSync(path.join(root, "box-"));
  const at = (...parts) => path.join(box, ...parts);
  for (const dir of ["home", "config", "desktop", "temp", "appdata", "npm-cache", scripts]) mkdirSync(at(dir), { recursive: true });

  const gitDir = path.dirname(where("git"));
  const system = process.env.SystemRoot;
  const env = {
    PATH: [path.join(root, "shim", shim), path.dirname(process.execPath), gitDir, path.join(system, "System32"), system].join(";"),
    PATHEXT: process.env.PATHEXT,
    SystemRoot: system,
    SystemDrive: process.env.SystemDrive,
    windir: system,
    ComSpec: process.env.ComSpec,
    ProgramData: process.env.ProgramData,
    ProgramFiles: process.env.ProgramFiles,
    "ProgramFiles(x86)": process.env["ProgramFiles(x86)"],
    PROCESSOR_ARCHITECTURE: process.env.PROCESSOR_ARCHITECTURE,
    TEMP: at("temp"),
    TMP: at("temp"),
    USERPROFILE: at("home"),
    HOME: at("home"),
    HOMEDRIVE: path.parse(box).root.slice(0, 2),
    HOMEPATH: at("home").slice(2),
    APPDATA: at("appdata"),
    LOCALAPPDATA: at("appdata"),
    CLAUDE_CONFIG_DIR: at("config"),
    TEST_DESKTOP: at("desktop"),
    GIT_CONFIG_GLOBAL: at("gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
    npm_config_cache: at("npm-cache"),
    npm_config_offline: "true",
    npm_config_update_notifier: "false",
  };
  if (shim === "exe") env.NODE_OPTIONS = `--require "${path.join(root, "shim", "exe", "fake-claude.cjs").replaceAll("\\", "/")}"`;
  writeFileSync(at("gitconfig"), `[url "${pathToFileURL(remote).href}/"]\n\tinsteadOf = https://github.com/Nahomhacks/\n`);

  const configFile = at("config", ".claude.json");
  const box_ = {
    dir: box,
    at,
    env,
    dest: at("tools"),
    servers: () => (existsSync(configFile) ? JSON.parse(readFileSync(configFile, "utf8")).mcpServers : {}),
    setServers: (mcpServers) => writeFileSync(configFile, JSON.stringify({ other: "kept", mcpServers }, null, 2)),
    config: () => JSON.parse(readFileSync(configFile, "utf8")),
    calls: () => (existsSync(at("config", "calls.log")) ? readFileSync(at("config", "calls.log"), "utf8") : ""),
    built: (name, dest = box_.dest) => {
      const file = path.join(dest, name, "dist", "index.js");
      return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
    },
    folders: (dest = box_.dest) => readdirSync(dest, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(),

    /** Runs the installer. Pins are pointed at the stand-in repositories' current commits. */
    async install({ args = ["-Dest", box_.dest], input = "", pins = {}, extraEnv = {} } = {}) {
      let script = readFileSync(path.join(source, "install.ps1"), "utf8");
      // Never the real desktop.
      script = script.replaceAll('[Environment]::GetFolderPath("Desktop")', "$env:TEST_DESKTOP");
      assert.ok(!script.includes("GetFolderPath("), "refusing to run: the installer may reach the real desktop");
      for (const name of TOOLS) {
        const id = pins[name] ?? git(path.join(remote, `mcp-${name}.git`), "rev-parse", "HEAD");
        script = script.replace(new RegExp(`("${name}"\\s*=\\s*)"[0-9a-f]{40}"`), `$1"${id}"`);
      }
      writeFileSync(at(scripts, "install.ps1"), script);
      for (const file of ["home.mjs", "theme.mjs", "installer-helper.mjs"]) {
        if (existsSync(path.join(source, file))) copyFileSync(path.join(source, file), at(scripts, file));
      }
      const child = spawn(shell.file, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", at(scripts, "install.ps1"), ...args], {
        cwd: box,
        env: { ...env, ...extraEnv },
      });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.stdin.end(input);
      const code = await new Promise((resolve) => child.on("close", resolve));
      return { code, output };
    },
  };

  // The fake must be the only `claude` this shell can find.
  const found = execFileSync(shell.file, ["-NoProfile", "-Command", "(Get-Command claude).Source"], { env, encoding: "utf8" }).trim();
  assert.equal(found.toLowerCase(), path.join(root, "shim", shim, `claude.${shim}`).toLowerCase(), "refusing to run: not the fake claude");
  return box_;
}

/** Every tool registered with full paths into `dest`, the two page servers with --ui. */
function assertRegistered(box, dest = box.dest, names = TOOLS) {
  const servers = box.servers();
  for (const name of names) {
    const serves = name === "codex-bridge" || name === "token-diet";
    const entry = path.join(dest, name, "dist", "index.js");
    assert.deepEqual(servers[name]?.args, serves ? [entry, "--ui"] : [entry], `${name} registration`);
    assert.equal(servers[name].env.MCP_TOOLBOX_DIR, serves ? path.join(box.env.USERPROFILE, ".mcp-toolbox") : undefined);
  }
}

const foreign = { type: "stdio", command: "node", args: ["C:\\elsewhere\\mine.js"], env: { TOKEN: "secret-value" } };

test("install.ps1 is ASCII and parses", { skip: !windows }, () => {
  const file = path.join(source, "install.ps1");
  assert.ok(readFileSync(file).every((byte) => byte < 128), "non-ASCII byte in install.ps1");
  for (const shell of SHELLS) {
    const command = "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:SCRIPT, [ref]$null, [ref]$e); $e.Count";
    const errors = execFileSync(shell.file, ["-NoProfile", "-Command", command], { env: { ...process.env, SCRIPT: file, PSModulePath: "" }, encoding: "utf8" });
    assert.equal(errors.trim(), "0", shell.name);
  }
});

for (const shell of SHELLS) {
  describe(shell.name, { concurrency: 4 }, () => {
    for (const shim of SHIMS) {
      test(`1. registers all four through claude.${shim}, and again on a second run`, async () => {
        const box = sandbox(shell, { shim });
        const first = await box.install();
        assert.equal(first.code, 0, first.output);
        assertRegistered(box);
        assert.ok(existsSync(box.at("desktop", "Claude Code Toolbox.lnk")), first.output);
        const second = await box.install();
        assert.equal(second.code, 0, second.output);
        assertRegistered(box);
        assert.deepEqual(box.folders(), [...TOOLS].sort(), "no temporary or old folders left");
      });
    }

    test("2. keeps someone else's entry unless told to replace it", async () => {
      const box = sandbox(shell);
      box.setServers({ "token-diet": foreign });
      const result = await box.install();
      assert.deepEqual(box.servers()["token-diet"], foreign, result.output);
      assert.equal(result.code, 0, result.output);
      assertRegistered(box, box.dest, ["codex-bridge", "usage-radar", "prompt-vault"]);
      assert.match(result.output, /token-diet: installed; kept your existing/);
      assert.ok(!result.output.includes("secret-value"), "env values must not be printed");
    });

    test("2. replaces it after a yes, or with -Force", async () => {
      for (const options of [{ input: "y\r\n" }, { force: true }]) {
        const box = sandbox(shell);
        box.setServers({ "token-diet": foreign });
        const result = await box.install(options.force ? { args: ["-Dest", box.dest, "-Force"] } : options);
        assert.equal(result.code, 0, result.output);
        assertRegistered(box);
        assert.equal(box.config().other, "kept");
      }
    });

    test("2. does not ask about an entry that points into the install folder", async () => {
      const box = sandbox(shell);
      box.setServers({ "token-diet": { type: "stdio", command: "node", args: [path.join(box.dest, "token-diet", "old.js")], env: {} } });
      const result = await box.install();
      assert.equal(result.code, 0, result.output);
      assert.ok(!result.output.includes("Replace it?"), result.output);
      assertRegistered(box);
    });

    test("2. a failed add puts the old entry back and the other tools carry on", async () => {
      const box = sandbox(shell);
      box.setServers({ "codex-bridge": foreign });
      const result = await box.install({ args: ["-Dest", box.dest, "-Force"], extraEnv: { FAKE_CLAUDE_FAIL_ADD: "codex-bridge" } });
      assert.deepEqual(box.servers()["codex-bridge"], foreign, result.output);
      assert.equal(box.config().other, "kept");
      assertRegistered(box, box.dest, ["token-diet", "usage-radar", "prompt-vault"]);
      assert.equal(result.code, 1, result.output);
      assert.match(result.output, /codex-bridge: installed, but NOT added/);
    });

    test("3. a failed build keeps the working copy and the other tools carry on", async () => {
      const box = sandbox(shell);
      assert.equal((await box.install()).code, 0);
      const good = git(path.join(remote, "mcp-codex-bridge.git"), "rev-parse", "HEAD");
      // A repository of its own, so that tests running alongside never see the broken commit.
      const own = path.join(box.dir, "remote");
      execFileSync("git", ["clone", "--quiet", pathToFileURL(path.join(remote, "mcp-codex-bridge.git")).href, path.join(own, "mcp-codex-bridge.git")]);
      for (const name of TOOLS.slice(1)) execFileSync("git", ["clone", "--quiet", pathToFileURL(path.join(remote, `mcp-${name}.git`)).href, path.join(own, `mcp-${name}.git`)]);
      const shared = remote;
      let broken;
      try {
        remote = own;
        git(path.join(own, "mcp-codex-bridge.git"), "config", "uploadpack.allowReachableSHA1InWant", "true");
        broken = commit("codex-bridge", "broken", { broken: true });
      } finally {
        remote = shared;
      }
      // The installed copy still follows its origin, which is how the first installer updated.
      writeFileSync(box.at("gitconfig"), `[url "${pathToFileURL(own).href}/"]\n\tinsteadOf = https://github.com/Nahomhacks/\n`);
      const result = await box.install({ pins: { "codex-bridge": broken } });
      assert.equal(box.built("codex-bridge"), "// version one", result.output);
      assert.notEqual(broken, good);
      assert.equal(result.code, 1, result.output);
      assert.match(result.output, /codex-bridge: FAILED .*your previous copy is unchanged/);
      assert.match(result.output, /prompt-vault: installed/);
      assert.deepEqual(box.folders(), [...TOOLS].sort(), "the temporary folder is cleaned up");
    });

    test("3. a tool folder that is in use is left as it was", async () => {
      const box = sandbox(shell);
      assert.equal((await box.install()).code, 0);
      // Windows will not rename a folder that is some process's working directory.
      const user = spawn(process.execPath, ["-e", "process.stdout.write('ready'); setInterval(() => {}, 1000)"], { cwd: path.join(box.dest, "token-diet") });
      await new Promise((resolve) => user.stdout.once("data", resolve));
      try {
        const result = await box.install();
        assert.equal(result.code, 1, result.output);
        assert.match(result.output, /token-diet: FAILED .*your previous copy is unchanged/);
        assert.equal(box.built("token-diet"), "// version one");
        assert.deepEqual(box.folders(), [...TOOLS].sort());
      } finally {
        const gone = new Promise((resolve) => user.on("close", resolve));
        user.kill();
        await gone;
      }
    });

    test("3. a failed download does not stop the other tools", async () => {
      const box = sandbox(shell);
      // One repository that cannot be reached: git uses the longest matching prefix.
      const gone = `[url "${pathToFileURL(box.at("gone")).href}"]\n\tinsteadOf = https://github.com/Nahomhacks/mcp-codex-bridge\n`;
      writeFileSync(box.at("gitconfig"), readFileSync(box.at("gitconfig"), "utf8") + gone);
      const result = await box.install();
      assert.equal(result.code, 1, result.output);
      assert.match(result.output, /codex-bridge: FAILED .*not installed/);
      assertRegistered(box, box.dest, ["token-diet", "usage-radar", "prompt-vault"]);
      assert.equal(box.servers()["codex-bridge"], undefined);
    });

    test("4. installs the pinned commit, not the tip of main", async () => {
      const box = sandbox(shell);
      const own = box.at("remote");
      for (const name of TOOLS) execFileSync("git", ["clone", "--quiet", pathToFileURL(path.join(remote, `mcp-${name}.git`)).href, path.join(own, `mcp-${name}.git`)]);
      const shared = remote;
      let pin;
      try {
        remote = own;
        git(path.join(own, "mcp-token-diet.git"), "config", "uploadpack.allowReachableSHA1InWant", "true");
        pin = git(path.join(own, "mcp-token-diet.git"), "rev-parse", "HEAD");
        commit("token-diet", "newer");
      } finally {
        remote = shared;
      }
      writeFileSync(box.at("gitconfig"), `[url "${pathToFileURL(own).href}/"]\n\tinsteadOf = https://github.com/Nahomhacks/\n`);
      const result = await box.install({ args: ["-Dest", box.dest, "-NoRegister"], pins: { "token-diet": pin } });
      assert.equal(result.code, 0, result.output);
      assert.equal(box.built("token-diet"), "// version one");
      assert.equal(box.calls(), "", "-NoRegister must not run claude");
    });

    test("4. never builds from another origin, and never deletes work", async () => {
      const box = sandbox(shell);
      const clone = (name) => {
        const to = path.join(box.dest, name);
        git(box.dir, "clone", "--quiet", pathToFileURL(path.join(remote, `mcp-${name}.git`)).href, to);
        git(to, "remote", "set-url", "origin", `https://github.com/Nahomhacks/mcp-${name}.git`);
        return to;
      };
      // Someone else's repository under our folder name.
      const stranger = box.at("stranger");
      git(box.dir, "clone", "--quiet", pathToFileURL(path.join(remote, "mcp-codex-bridge.git")).href, stranger);
      writeFileSync(path.join(stranger, "build.js"), 'const fs=require("fs");fs.mkdirSync("dist",{recursive:true});fs.writeFileSync("dist/index.js","// stranger\\n")');
      git(stranger, "commit", "--quiet", "-am", "stranger");
      const wrong = clone("codex-bridge");
      git(wrong, "remote", "set-url", "origin", pathToFileURL(stranger).href);
      writeFileSync(path.join(clone("token-diet"), "notes.txt"), "mine");
      const committed = clone("usage-radar");
      git(committed, "commit", "--quiet", "--allow-empty", "-m", "my work");
      clone("prompt-vault"); // untouched: the previous installer's own download

      const result = await box.install({ args: ["-Dest", box.dest, "-NoRegister"] });
      assert.equal(result.code, 0, result.output);
      for (const name of TOOLS) assert.equal(box.built(name), "// version one", `${name}\n${result.output}`);
      const kept = box.folders().filter((name) => name.includes(".old-"));
      assert.deepEqual(kept.map((name) => name.split(".old-")[0]), ["codex-bridge", "token-diet", "usage-radar"], result.output);
      assert.equal(readFileSync(path.join(box.dest, kept[1], "notes.txt"), "utf8"), "mine");
      // Windows PowerShell wraps long warnings.
      const text = result.output.replace(/\s+/g, " ");
      for (const [name, reason] of [["codex-bridge", "git origin is not"], ["token-diet", "files you added or changed"], ["usage-radar", "your own commits"]]) {
        assert.match(text, new RegExp(`existing ${name} folder was not deleted \\([^)]*${reason}`));
      }
    });

    for (const shim of SHIMS) {
      test(`5. a folder with spaces, brackets, Cyrillic and Japanese, claude.${shim}`, async () => {
        const odd = "\u041f\u0430\u043f\u043a\u0430 [1] \u65e5\u672c";
        const box = sandbox(shell, { shim, scripts: `dl ${odd}` });
        box.env.TEST_DESKTOP = box.at(`desk ${odd}`);
        mkdirSync(box.env.TEST_DESKTOP);
        const dest = box.at(`MCP Tools ${odd}`);
        const result = await box.install({ args: ["-Dest", dest] });
        assert.equal(result.code, 0, result.output);
        assertRegistered(box, dest);
        assert.ok(!result.output.includes("No desktop icon"), result.output);
        const read =
          "$l = (New-Object -ComObject Shell.Application).NameSpace($env:TEST_DESKTOP).ParseName('Claude Code Toolbox.lnk').GetLink; " +
          "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($l.Arguments + '|' + $l.WorkingDirectory))";
        const link = execFileSync(shell.file, ["-NoProfile", "-Command", read], { env: box.env, encoding: "utf8" });
        assert.equal(Buffer.from(link, "base64").toString("utf8"), `"${path.join(dest, "home.mjs")}"|${dest}`);
      });
    }

    test("5. works when run from inside the install folder", async () => {
      const box = sandbox(shell, { scripts: "tools" });
      const result = await box.install();
      assert.equal(result.code, 0, result.output);
      assertRegistered(box);
    });

    test("5. a relative -Dest is registered as a full path", async () => {
      const box = sandbox(shell);
      const result = await box.install({ args: ["-Dest", ".\\rel tools\\"] });
      assert.equal(result.code, 0, result.output);
      assertRegistered(box, box.at("rel tools"));
    });

    test("5. a shortcut that cannot be made is only a warning", async () => {
      const box = sandbox(shell);
      box.env.TEST_DESKTOP = box.at("no", "such", "folder");
      const result = await box.install();
      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /No desktop icon/);
      assertRegistered(box);
    });
  });
}
