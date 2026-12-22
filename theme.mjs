// The shared look. The home page imports it; `node theme.mjs <page.ts>...` copies it
// into the dashboards between the /*@theme-X*/ ... /*@end-X*/ markers.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DARK =
  "color-scheme:dark;--page:#101113;--surface:#191a1c;--ink:#efefef;--ink2:#a3a6ab;--line:#2c2e32;--accent:#519ced;--on-accent:#08111d;--soft:#172335;--track:#303236;--code:#121315;--good-ink:#53c556;--warn-ink:#fbb315;--bad-ink:#ff8889;--shadow:none";

export const CSS = `:root{color-scheme:light;--page:#f5f6f8;--surface:#ffffff;--ink:#191919;--ink2:#5c6066;--line:#e1e4e8;--accent:#2370cd;--on-accent:#ffffff;--soft:#eaf2fc;--track:#e6e9ed;--code:#f4f5f7;--good:#0aac23;--good-ink:#006c10;--warn:#fbb315;--warn-ink:#8a5a00;--bad:#dc3c3d;--bad-ink:#b3282a;--shadow:0 1px 2px rgba(0,0,0,.05),0 6px 20px rgba(0,0,0,.05)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${DARK}}}
:root[data-theme=dark]{${DARK}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
.wrap{max-width:940px;margin:0 auto;padding:28px 20px 56px}
.top{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:22px}
.logo{width:44px;height:44px;border-radius:12px;background:var(--accent);color:var(--on-accent);display:grid;place-items:center;font-weight:700;font-size:17px;flex:none}
h1{font-size:22px;line-height:1.2;margin:0}
.sub{margin:2px 0 0;color:var(--ink2);font-size:14px}
.grow{flex:1;min-width:200px}
.pill{display:inline-flex;align-items:center;gap:7px;padding:4px 12px;border-radius:99px;border:1px solid var(--line);background:var(--surface);font-size:13px;color:var(--ink2);white-space:nowrap}
.pill::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--ink2)}
.pill.ok::before{background:var(--good)}
.pill.busy::before{background:var(--warn)}
.pill.bad::before{background:var(--bad)}
button,.btn{font:inherit;font-size:13px;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:9px;padding:7px 14px;cursor:pointer;text-decoration:none}
button:hover,.btn:hover{border-color:var(--accent)}
button.primary,.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:600}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px 20px;box-shadow:var(--shadow);min-width:0}
.try{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}
.try li{display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--soft);border-radius:10px;padding:9px 9px 9px 14px;text-align:left}
.try button{flex:none}`;

// Plain ES5 with no backslashes or backticks, so it survives inside any template literal.
export const JS = `var themeButton = document.getElementById("theme");
var themeFound = document.cookie.match(/(?:^|; )mcp-theme=(light|dark)/);
var theme = themeFound ? themeFound[1] : "auto";
function applyTheme() {
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  themeButton.textContent = "Theme: " + theme.charAt(0).toUpperCase() + theme.slice(1);
}
themeButton.addEventListener("click", function () {
  theme = theme === "auto" ? "light" : theme === "light" ? "dark" : "auto";
  document.cookie = "mcp-theme=" + theme + "; path=/; max-age=31536000; SameSite=Strict";
  applyTheme();
});
applyTheme();
function tryList(prompts) {
  var ul = document.createElement("ul");
  ul.className = "try";
  prompts.forEach(function (text) {
    var li = document.createElement("li");
    var span = document.createElement("span");
    var button = document.createElement("button");
    span.textContent = text;
    button.type = "button";
    button.textContent = "Copy";
    button.addEventListener("click", function () {
      function done(label) {
        button.textContent = label;
        setTimeout(function () { button.textContent = "Copy"; }, 1500);
      }
      navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done("Select it"); });
    });
    li.append(span, button);
    ul.append(li);
  });
  return ul;
}`;

function stamp(file) {
  let text = readFileSync(file, "utf8");
  for (const [name, value] of [["theme-CSS", CSS], ["theme-JS", JS]]) {
    const mark = `/*@${name}*/`;
    const end = `/*@end-${name}*/`;
    const from = text.indexOf(mark);
    if (from < 0) continue;
    const to = text.indexOf(end, from);
    const tail = to < 0 ? from + mark.length : to + end.length;
    text = `${text.slice(0, from)}${mark}\n${value}\n${end}${text.slice(tail)}`;
  }
  writeFileSync(file, text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.argv.slice(2).forEach(stamp);
