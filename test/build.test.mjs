import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build, FONTS, INLINED, LIVE_HOST, pageScript } from "../scripts/build.mjs";
import { ANSWER_MS, studioFetch } from "../src/open-script.mjs";

const PREVIEW_HOST = "preview-prompter.techies.tools";
const dist = process.env.PROMPTER_DIST || build(resolve(import.meta.dirname, "../.scratch/test-dist")).dir;
const html = readFileSync(join(dist, "index.html"), "utf8");
const headers = readFileSync(join(dist, "_headers"), "utf8");

test("the page is one self-contained file: no external scripts, styles or fetches", () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"/i);
  assert.doesNotMatch(html, /@import|XMLHttpRequest|import\(|sendBeacon|EventSource/);
  // Its only calls go to its own site, for the live connection to your agent: a token and the relay,
  // Studio Helper and CamFrame on this computer (127.0.0.1 only).
  assert.deepEqual(html.match(/fetch\([^,)]*/g), [
    "fetch(...call", // only Studio Helper's, with its time limit (studioSend)
    "fetch(TOKEN_PATH", "fetch(`${CAMFRAME_ORIGIN}/camframe/${path}`",
    "fetch(`${base}/api/health`", "fetch(`${base}/api/events/poll`",
    "fetch(`${base}/api/videos`", "fetch(`${base}/api/active`",
    "fetch(`${this._helperBaseUrl(", "fetch(`${this._helperBaseUrl(", // Check the saved video after a lost reply, and save a pick.
  ]);
  assert.deepEqual(html.match(/fetchImpl\([^,)]*/g), ["fetchImpl(`${root}${path}`"]);
  for (const key of ["DEFAULT_HELPER_URL", "DEFAULT_SUITE_HELPER_URL"]) {
    assert.ok(html.includes(`const ${key} = 'http://127.0.0.1:47830';`));
  }
  assert.match(html, /<techies-suite app="prompter" placement="dock" surface="dark" enable-helper>/);
  assert.ok(html.includes('const TOKEN_PATH = "/api/agent-token";'), "the token comes from this site");
  assert.ok(html.includes('const CAMFRAME_ORIGIN = "http://127.0.0.1:47833";'), "CamFrame is reached on this computer only");
  // The Worker asks GitHub for CamFrame's newest file (TOOLS-555) through a passed-in fetch, which the fetch(
  // check above cannot see: that code stays in the Worker-only src/camframe-latest.mjs, never in the page.
  assert.doesNotMatch(html, /api\.github\.com|camframeDownloadTarget|pickCamframeAsset/, "the Worker's GitHub call stays out of the page");
  // The tab link opens its sockets on the address the page gives it: this site's relay. The OBS link opens
  // its one on OBS's own WebSocket server: on this computer (127.0.0.1:4455), or at the address typed in
  // OBS's popover (TOOLS-541), read only through obsAddress, so it is always a ws:// or wss:// address.
  assert.deepEqual(html.match(/new \w*WebSocket\([^,)]*/g), ["new WebSocket(url", "new WebSocket(url", "new WebSocket(url"]);
  assert.ok(html.includes('const OBS_URL = "ws://127.0.0.1:4455";'), "OBS is on this computer unless told otherwise");
  assert.equal((html.match(/= obsLink\(\{/g) || []).length, 1, "one OBS link");
  assert.match(html.match(/= obsLink\(\{[^}]*\}/)?.[0] || "", /\burl: obsHere\(\)\.url\b/, "the page's OBS link goes to the address kept on this device");
  assert.equal((html.match(/obs\.turn\(/g) || []).length, 2, "turned on, off or to a new address in two places only");
  assert.ok(html.includes("const obsHere = () => obsAddress(store.get(STORED.obsAddress)) || obsAddress(\"\");"), "an address kept on this device that no longer reads is this computer");
  assert.equal((html.match(/= relayLink\(\{/g) || []).length, 1, "one tab link");
  assert.ok(html.includes('url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${RELAY_PATH}`'), "the relay is on this site");
  assert.ok(html.includes('const RELAY_PATH = "/api/relay";'));
  assert.doesNotMatch(html, /^export /m);
  assert.ok(html.includes("function parse(md)"));
  assert.ok(html.includes("function rangeField(field"), "the range field's script is inlined");
  assert.ok(html.includes('.range-field > input[type="range"]::-webkit-slider-thumb') && !html.includes("/*@UI-CSS@*/"), "and its styles, at the marker");
  assert.ok(html.includes("<!--SCRIPT-START-->") && html.includes("<!--SCRIPT-END-->"));
});

test("the shared menu uses the theme cookie without reading or writing device storage", () => {
  const file = "src/prompter-suite.mjs";
  const suite = readFileSync(resolve(import.meta.dirname, "..", file), "utf8");
  // techies-suite 05fa19b, as generated.
  assert.equal(createHash("sha256").update(suite).digest("hex"), "778dc689c31a949e87cf2718f5a7f7a8fc1d15c86d7c40ac49f03762284951aa");
  const script = pageScript([file], path => path === file ? suite : "return { suiteGetTheme, suiteSetTheme };");
  const calls = [];
  const storage = { getItem(key) { calls.push(key); return "dark"; }, setItem(key) { calls.push(key); } };
  const { suiteGetTheme, suiteSetTheme } = new Function("localStorage", "studioSend", `return ${script.trim()}`)(storage);
  const documentObj = { cookie: "" };
  assert.equal(suiteGetTheme({ documentObj }), "system");
  suiteSetTheme("light", { documentObj, hostname: LIVE_HOST });
  assert.match(documentObj.cookie, /^techies_theme=light;.*Domain=\.techies\.tools/);
  assert.equal(suiteGetTheme({ documentObj }), "light");
  assert.deepEqual(calls, []);
});

test("everything the page asks Studio Helper, a file, a folder or a link has a time limit", () => {
  const page = (file) => readFileSync(resolve(import.meta.dirname, "..", file), "utf8");
  // The menu knows no other fetch than the one the page hands it, which breaks off a silent helper.
  const suite = page("src/prompter-suite.mjs");
  const file = "src/prompter-suite.mjs";
  const script = pageScript([file], path => path === file ? suite : "return { suiteCreateHelperClient };");
  assert.ok(script.includes("((localStorage, fetch) => {\n") && script.includes("})(null, studioSend);"));
  assert.equal(pageScript().match(/const studioSend = studioFetch\(/g)?.length, 1);
  assert.doesNotMatch(suite, /(window|self)\.fetch/);
  assert.deepEqual(suite.match(/.*globalThis\.fetch.*/g), ["    fetchImpl = globalThis.fetch,"], "only the client's default, which the page replaces");
  // The client's own calls, those for a script too.
  const limits = [], sent = [];
  const made = studioFetch(async (url, { signal }) => { sent.push(signal); return new Response(null, { status: 404 }); }, { setTimeout: (_, ms) => { limits.push(ms); } });
  const { suiteCreateHelperClient } = new Function("studioSend", `return ${script.trim()}`)(made);
  suiteCreateHelperClient({ fetchImpl: made }).readRole("a", "prompter");
  assert.deepEqual(limits, [ANSWER_MS]);
  assert.ok(sent[0] instanceof AbortSignal);
  // app.js: what comes from outside is asked for through inTime, or through that fetch.
  const app = page("src/app.js");
  const untimed = app.split("\n").filter((line) => /\b(decodeScript|encodeScript|suiteOpenBrowserVideoFolder)\(|\bfile\.(text|arrayBuffer)\(/.test(line) && !line.includes("scripts.inTime("));
  assert.deepEqual(untimed.map((line) => line.trim()), ["const link = `${publicBase()}#s=${await encodeScript(text)}${linkExtras(preset, saved, name)}`;"], "only Copy link, which nothing waits for");
  assert.deepEqual(app.match(/suiteCreateHelperClient\([^)]*\)/g), ["suiteCreateHelperClient({ fetchImpl: studioSend })"]);
  assert.deepEqual(app.match(/await window\.show\w+\(/g), ["await window.showDirectoryPicker("], "a person's own choice has no limit");
});

test("the CSP pins the hash of the inline script", () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.equal(script, pageScript());
  const hash = createHash("sha256").update(script).digest("base64");
  assert.ok(headers.includes(`script-src 'sha256-${hash}'`));
  assert.match(headers, /default-src 'none'/);
  assert.match(headers, /frame-src https:\/\/www\.youtube\.com;/);
  assert.doesNotMatch(headers, /nocookie/);
  assert.match(headers, /font-src 'self';/);
});

test("connect-src names each address in full; the one wildcard is OBS's WebSocket, at any address (TOOLS-541, docs/adr)", () => {
  const sources = headers.match(/connect-src ([^;]*);/)[1].split(" ");
  assert.deepEqual(sources, ["'self'", "wss://prompter.techies.tools", "http://127.0.0.1:47833", "http://127.0.0.1:47830", "ws://*:*"], "calls only to this site, Studio Helper and CamFrame on this computer and OBS's WebSocket wherever it is");
  // The exact list above pins today's sources; this loop guards whatever is added to it later. Only
  // WebSockets may go anywhere (OBS on another computer or port); fetches stay with this site, Studio Helper and CamFrame.
  for (const source of sources) {
    assert.ok(!source.includes("*") || source === "ws://*:*", `no other wildcard in ${source}`);
    assert.ok(!/^[a-z]+:$/.test(source), `no bare scheme in ${source}`);
  }
});

test("the live build lets search engines in; a preview build allows its own relay and keeps them out", () => {
  assert.equal(readFileSync(join(dist, "robots.txt"), "utf8"), "User-agent: *\nAllow: /\nDisallow: /mcp\n");
  assert.doesNotMatch(headers, /X-Robots-Tag/);
  const preview = build(resolve(import.meta.dirname, "../.scratch/test-dist-preview"), { host: PREVIEW_HOST });
  assert.match(preview.headers, /connect-src 'self' wss:\/\/preview-prompter\.techies\.tools http:\/\/127\.0\.0\.1:47833 http:\/\/127\.0\.0\.1:47830 ws:\/\/\*:\*;/);
  assert.match(preview.headers, /^\/\*\n(  .*\n)*  X-Robots-Tag: noindex\n/, "on every page");
  assert.equal(readFileSync(join(preview.dir, "robots.txt"), "utf8"), "User-agent: *\nAllow: /\n", "a crawler must reach the page to see its noindex");
  assert.equal(build(resolve(import.meta.dirname, "../.scratch/test-dist-live"), { host: LIVE_HOST }).headers, headers);
  for (const host of ["", "evil.example; script-src *", "x\n  Y: z", "localhost"]) assert.throws(() => build(resolve(import.meta.dirname, "../.scratch/test-dist-bad"), { host }), /not a host name/);
});

test("the start screen of a preview build says Preview and its version; the live page says nothing", () => {
  const version = "0123456789abcdef0123456789abcdef01234567";
  const preview = (v) => build(resolve(import.meta.dirname, "../.scratch/test-dist-preview"), { host: PREVIEW_HOST, version: v }).html;
  const label = `      <p data-version="${version}">Preview 0123456</p>\n`;
  const clean = preview(version);
  assert.ok(clean.includes(`${label}    </div>`), "the last line of the start screen's foot");
  assert.equal(clean.replace(label, ""), html, "and the only difference from the live page");
  assert.ok(preview(`${version}+`).includes(`<p data-version="${version}+">Preview 0123456+</p>`), "a build with uncommitted changes says so");
  assert.ok(preview("").includes('<p data-version="">Preview</p>'), "a copy without Git has no version to name");
  assert.doesNotMatch(html, /data-version|@PREVIEW@/);
  const live = build(resolve(import.meta.dirname, "../.scratch/test-dist-live"), { version }).html;
  assert.equal(live, html, "a version never shows on the live page");
  for (const bad of ["main", '"><script>', "0123456"]) assert.throws(() => preview(bad), /not a commit/);
});

test("the build's command line: --host and --host=, and a bad flag stops it instead of building for the live site", () => {
  const script = resolve(import.meta.dirname, "../scripts/build.mjs");
  const out = resolve(import.meta.dirname, "../.scratch/test-dist-cli");
  const runBuild = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  for (const args of [[out, "--host", PREVIEW_HOST], [`--host=${PREVIEW_HOST}`, out]]) {
    rmSync(out, { recursive: true, force: true });
    assert.equal(runBuild(...args).status, 0, args.join(" "));
    assert.equal(readFileSync(join(out, "robots.txt"), "utf8"), "User-agent: *\nAllow: /\n", args.join(" "));
    assert.match(readFileSync(join(out, "_headers"), "utf8"), /X-Robots-Tag: noindex/, args.join(" "));
    const commit = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", cwd: import.meta.dirname }).stdout.trim();
    assert.match(readFileSync(join(out, "index.html"), "utf8"), new RegExp(`data-version="${commit}\\+?"`), "the version is the commit it was built from");
  }
  for (const args of [[out, "--host"], [out, "--host", "--other"], [out, "--hots", "x.example"], [out, "extra"], [out, "--host="]]) {
    rmSync(out, { recursive: true, force: true });
    assert.notEqual(runBuild(...args).status, 0, args.join(" "));
    assert.ok(!existsSync(join(out, "robots.txt")), `${args.join(" ")} built nothing`);
  }
});

test("the preview Worker is its own, on its own address, with the live Worker's Durable Objects", () => {
  const config = JSON.parse(readFileSync(resolve(import.meta.dirname, "../wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  const preview = config.env.preview;
  assert.equal(config.name, "techies-prompter");
  assert.notEqual(preview.name, config.name, "a test build must never replace the live Worker");
  assert.deepEqual(preview.durable_objects, config.durable_objects, "Wrangler does not carry Durable Objects into an env");
  assert.deepEqual(preview.routes, [
    { pattern: PREVIEW_HOST, custom_domain: true },
    { pattern: "preview.prompter.techies.tools", custom_domain: true }, // the address before TOOLS-601 keeps working
  ]);
  assert.deepEqual(config.routes, [{ pattern: LIVE_HOST, custom_domain: true }]);
  assert.equal(preview.build.command, `node scripts/build.mjs --host ${preview.routes[0].pattern}`, "the preview's build names its own address");
  assert.equal(config.build.command, "node scripts/build.mjs");
  for (const key of ["observability", "logpush", "tail_consumers"]) assert.ok(!(key in preview), `the preview must not set ${key}: it inherits request logs off`);
  assert.deepEqual(config.observability, { enabled: false });
});

test("the fonts and their licence ship in dist/fonts; the page loads them only when served", () => {
  for (const file of FONTS) assert.ok(existsSync(join(dist, "fonts", file)), file);
  const licence = readFileSync(join(dist, "fonts", "OFL.txt"), "utf8");
  assert.match(licence, /The Inter Project Authors[\s\S]*The Roboto Mono Project Authors[\s\S]*SIL OPEN FONT LICENSE[\s\S]*Version 1\.1/);
  assert.match(headers, /\/fonts\/\*\n {2}Cache-Control: public, max-age=2592000\n/);
  assert.doesNotMatch(html.replace(/<script>[\s\S]*?<\/script>/, ""), /@font-face/, "no @font-face in the stylesheet: offline copies use system fonts");
  assert.ok(pageScript().includes('src:url("/fonts/${file}")'));
});

test("the inlined script parses as JavaScript", () => {
  assert.doesNotThrow(() => new Function(pageScript()));
});

test("an inlined module may import from one inlined before it; the build drops that line", () => {
  const files = { "src/a.mjs": "export const A = 1;\n", "src/b.mjs": 'import { A } from "./a.mjs";\nexport const B = A + 1;\n', "src/ui/c.mjs": 'import { B } from "../b.mjs";\nexport function c() { return B; }\n', "src/app.js": "return c();\n" };
  const script = pageScript(["src/a.mjs", "src/b.mjs", "src/ui/c.mjs"], (file) => files[file]);
  assert.doesNotMatch(script, /import/);
  assert.equal(new Function(`return ${script.trim()}`)(), 2, "the names are in scope, in order");
  assert.throws(() => pageScript(["src/b.mjs", "src/a.mjs"], (file) => files[file]), /src\/b\.mjs imports \.\/a\.mjs, which is not inlined before it/);
  assert.throws(() => pageScript(["src/b.mjs"], () => 'import { X } from "./x.mjs";\n'), /not inlined before it/);
  assert.throws(() => pageScript(["src/b.mjs"], () => 'import X from "./x.mjs";\n'), /must not import anything/, "only named imports of an inlined module");
  assert.throws(() => pageScript(["src/b.mjs"], () => 'import { X } from "node:fs";\n'), /must not import anything/);
  assert.throws(() => pageScript(["src/a.mjs", "src/b.mjs"], (file) => ({ ...files, "src/b.mjs": 'import { A as Z } from "./a.mjs";\nexport const B = Z;\n' })[file]), /an aliased import .* cannot be inlined/, "the page shares one scope: no new names");
  // The page's tab link reads the wire list this way.
  assert.ok(INLINED.indexOf("src/wire.mjs") >= 0 && INLINED.indexOf("src/wire.mjs") < INLINED.indexOf("src/relay-link.mjs"));
});

test("lex preset lives in one place and reaches the page", () => {
  assert.ok(html.includes("prep first, then intro"));
  assert.equal((readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8").match(/five words/g) || []).length, 0);
});
