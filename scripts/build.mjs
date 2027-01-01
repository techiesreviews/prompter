#!/usr/bin/env node
// Builds dist/: one self-contained index.html (the shared modules in INLINED, then app.js, and the range field's styles), the _headers file whose
// Content-Security-Policy pins that inline script's hash, the two font files
// (the page falls back to system fonts without them), and the browser helper's zip (helper/prompter-helper.zip).
// Usage: node scripts/build.mjs [outDir=dist] [--host <host> | --host=<host>]
// --host names the address the page is served from (default the live prompter.techies.tools): the relay's
// WebSocket is allowed there, and any other address (the preview) asks search engines to stay away and says
// Preview with the commit it was built from on its start screen ("+" when files had changes not yet committed).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");

/** Font files served from /fonts/ (SIL OFL 1.1; the licence travels with them). */
export const FONTS = ["inter-latin.woff2", "roboto-mono-latin.woff2", "OFL.txt"];

/**
 * Shared modules inlined into the page, in this order, without `export`. A module may import names from
 * one inlined before it (`import { … } from "./wire.mjs";`): they share the page's scope, so that line is dropped.
 */
export const INLINED = ["src/core.mjs", "src/settings.mjs", "src/follow.mjs", "src/own-words.mjs", "src/open-script.mjs", "src/speech.mjs", "src/agent.mjs", "src/wire.mjs", "src/relay-link.mjs", "src/suggestions.mjs", "src/camframe.mjs", "src/camframe-download.mjs", "src/obs.mjs", "src/reading-line.mjs", "src/snap.mjs", "src/next-up.mjs", "src/main-screen.mjs", "src/spot.mjs", "src/stay-awake.mjs", "src/helper.mjs", "src/ui/range-field.mjs", "src/prompter-suite.mjs"];

/** The browser helper's files (helper/), zipped into one folder for the download at /helper/prompter-helper.zip. */
export const HELPER_FILES = ["manifest.json", "background.js", "screen.js", "content.js", "spot.js", "waiting.html", "waiting.js"];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data) => {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/**
 * A zip of the given [name, bytes] entries, stored (not compressed), with a fixed date, so the same files
 * always give the same bytes. Windows' Extract All opens it.
 */
export function zipStore(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const head = (size, sig) => {
      const b = Buffer.alloc(size);
      b.writeUInt32LE(sig, 0);
      return b;
    };
    const local = head(30, 0x04034b50);
    local.writeUInt16LE(10, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // 00:00
    local.writeUInt16LE((2026 - 1980) << 9 | 1 << 5 | 1, 12); // 2026-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = head(46, 0x02014b50);
    central.writeUInt16LE(20, 4); // made by
    local.copy(central, 6, 4, 30); // the same fields from version needed to the name's length
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/** Shared component styles inlined into the page's style at its marker. */
const UI_CSS = ["src/ui/range-field.css"];

/** Inline the page script: the shared modules, then the app, in one function scope. */
export function pageScript(files = INLINED, source = read) {
  const modules = files.map((file, i) => {
    const code = source(file).replace(/^import \{([^}]*)\} from "(\.\.?\/[^"]+)";[ \t]*\n/gm, (line, names, spec) => {
      if (/\bas\b/.test(names)) throw new Error(`${file}: an aliased import (${line.trim()}) cannot be inlined`);
      if (!files.slice(0, i).includes(posix.join(posix.dirname(file), spec))) throw new Error(`${file} imports ${spec}, which is not inlined before it`);
      return "";
    });
    if (/^\s*import\s/m.test(code)) throw new Error(`${file} must not import anything`);
    const stripped = code.replace(/^export (?=(async )?function |const |let |class )/gm, "");
    if (/^export\b/m.test(stripped)) throw new Error(`${file} has an export form the build cannot strip`);
    if (file === "src/prompter-suite.mjs") {
      // Share the theme by cookie only. Hide device storage from the unmodified Suite copy, and give it the fetch
      // with a time limit (src/open-script.mjs): its own calls would wait forever for a helper that stays silent.
      const names = [...code.matchAll(/^export (?:function|const) (\w+)/gm)].map(match => match[1]).join(", ");
      return `const { ${names} } = ((localStorage, fetch) => {\n${stripped}\nreturn { ${names} };\n})(null, studioSend);`;
    }
    return stripped;
  });
  return `\n(() => {\n${modules.join("\n")}\n${source("src/app.js")}\n})();\n`;
}

/** The live address; a build for any other host (the preview) is kept out of search engines. */
export const LIVE_HOST = "prompter.techies.tools";

/** The commit in the working folder, with "+" when files differ from it; "" in a copy without Git. */
function commitHere() {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return git("rev-parse", "HEAD") + (git("status", "--porcelain") && "+");
  } catch {
    return "";
  }
}

export function build(dir = join(root, "dist"), { host = LIVE_HOST, version = "" } = {}) {
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) throw new Error(`not a host name: ${host}`);
  if (!/^([0-9a-f]{40}\+?)?$/.test(version)) throw new Error(`not a commit: ${version}`);
  const cssMarker = "/*@UI-CSS@*/";
  const labelMarker = "      <!--@PREVIEW@-->\n";
  const source = read("src/page.html");
  if (!source.includes(labelMarker)) throw new Error(`src/page.html is missing ${labelMarker.trim()}`);
  const label = `Preview ${version.slice(0, 7)}${version.slice(40)}`.trim();
  const page = source.replace(labelMarker, host === LIVE_HOST ? "" : `      <p data-version="${version}">${label}</p>\n`);
  if (!page.includes(cssMarker)) throw new Error(`src/page.html is missing ${cssMarker}`);
  const template = page.replace(cssMarker, () => UI_CSS.map((file) => read(file).trim()).join("\n"));
  const marker = "<script>/*@APP@*/</script>";
  if (!template.includes(marker)) throw new Error(`src/page.html is missing ${marker}`);
  const script = pageScript();
  if (/<\/script/i.test(script)) throw new Error("page script must not contain </script");
  const html = template.replace(marker, () => `<script>${script}</script>`);
  const hash = createHash("sha256").update(script).digest("base64");
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    "img-src data:",
    "font-src 'self'",
    // Only the page's own calls: a token for Wait for MCP and the relay's WebSocket (wss: spelled out for
    // browsers whose 'self' does not cover it), plus Studio Helper and optional CamFrame on this computer,
    // and room for OBS's WebSocket at any address and port (ws:// also covers wss://) for the record light's OBS
    // link, src/obs.mjs, once the person turns it on: OBS may run on another computer or port (TOOLS-541, docs/adr).
    `connect-src 'self' wss://${host} http://127.0.0.1:47833 http://127.0.0.1:47830 ws://*:*`,
    "frame-src https://www.youtube.com",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = `/*
  Content-Security-Policy: ${csp}
  Referrer-Policy: strict-origin-when-cross-origin
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(self), geolocation=()
${host === LIVE_HOST ? "" : "  X-Robots-Tag: noindex\n"}/fonts/*
  Cache-Control: public, max-age=2592000
`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
  writeFileSync(join(dir, "_headers"), headers);
  // A preview lets crawlers read every page, or they would never see its noindex header and could list the address.
  writeFileSync(join(dir, "robots.txt"), `User-agent: *\nAllow: /\n${host === LIVE_HOST ? "Disallow: /mcp\n" : ""}`);
  mkdirSync(join(dir, "fonts"), { recursive: true });
  for (const file of FONTS) copyFileSync(join(root, "fonts", file), join(dir, "fonts", file));
  mkdirSync(join(dir, "helper"), { recursive: true });
  writeFileSync(join(dir, "helper", "prompter-helper.zip"), zipStore(HELPER_FILES.map((file) => [`prompter-helper/${file}`, readFileSync(join(root, "helper", file))])));
  return { html, headers, dir };
}

if (import.meta.main) {
  // A --host with no value, or any other flag, stops the build rather than quietly building for the live site.
  const args = process.argv.slice(2);
  let host = LIVE_HOST;
  const dirs = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--host" && args[i + 1] && !args[i + 1].startsWith("-")) host = args[++i];
    else if (args[i].startsWith("--host=")) host = args[i].slice("--host=".length);
    else if (args[i].startsWith("-") || dirs.length) { console.error(`Usage: node scripts/build.mjs [outDir=dist] [--host <host>] (not: ${args.slice(i).join(" ")})`); process.exit(2); }
    else dirs.push(args[i]);
  }
  const { dir, html } = build(resolve(root, dirs[0] || "dist"), { host, version: host === LIVE_HOST ? "" : commitHere() });
  console.log(`Wrote ${dir}/index.html (${html.length} bytes), _headers, robots.txt, fonts/, helper/prompter-helper.zip for ${host}`);
}
