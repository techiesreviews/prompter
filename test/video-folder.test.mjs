import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { linkStudio, openScripts, videoScript } from "../src/open-script.mjs";
import { suiteOpenBrowserVideoFolder, suiteCreateHelperClient } from "../src/prompter-suite.mjs";

function directory(entries) {
  function entry(name) {
    if (!(name in entries)) throw new DOMException("Missing", "NotFoundError");
    return entries[name];
  }
  return {
    async *values() {
      for (const [name, value] of Object.entries(entries)) {
        yield { name, kind: typeof value === "string" ? "file" : "directory" };
      }
    },
    getDirectoryHandle: (name) => directory(entry(name)),
    getFileHandle(name) {
      const text = entry(name);
      return { getFile: () => new Blob([text]) };
    },
  };
}

for (const six of [true, false]) {
  test(`${six ? "Six-folder" : "Flat"} video prefers prompter.md and falls back only when missing`, async () => {
    const files = { "prompter.md": "For camera", "script.md": "Draft" };
    const root = directory(six ? { "05 Script and notes": files, "prompter.md": "Wrong" } : files);
    const folder = await suiteOpenBrowserVideoFolder(root);
    assert.equal(await videoScript(folder.readRole), "For camera");
    files["prompter.md"] = "";
    assert.equal(await videoScript(folder.readRole), "");
    delete files["prompter.md"];
    assert.equal(await videoScript(folder.readRole), "Draft");
    delete files["script.md"];
    assert.equal(await videoScript(folder.readRole), null);
  });
}

test("Studio skips updates during a read, including a read that starts while the file is in flight", async () => {
  const suite = new EventTarget();
  const scripts = openScripts();
  const emit = (type, detail) => suite.dispatchEvent(new CustomEvent("techies:" + type, { detail }));
  const change = () => emit("helperevent", { type: "file-changed", videoId: "A", role: "prompter" });
  let scrolling = false;
  let saved = null;
  let reads = 0;
  const client = suiteCreateHelperClient({ fetchImpl: async (url) => {
    reads++;
    const text = url.endsWith("/script") ? "Draft" : saved;
    return text === null ? new Response(null, { status: 404 }) : Response.json({ text });
  } });
  linkStudio(suite, client, scripts, () => scrolling, (text, studioId) => scripts.open({ text, studioId }));
  emit("helperready", { activeId: "A" });
  await setImmediate();
  assert.equal(scripts.now.text, "Draft");
  assert.equal(reads, 2);
  saved = "Updated";
  scrolling = true;
  emit("helperready", { activeId: "A" });
  change();
  assert.equal(reads, 2);
  scrolling = false;
  change();
  scrolling = true;
  await setImmediate();
  assert.equal(scripts.now.text, "Draft");
  scrolling = false;
  emit("helperevent", { type: "file-changed", videoId: "B", role: "prompter" });
  emit("helperevent", { type: "file-changed", videoId: "A", role: "script" });
  assert.equal(reads, 3);
  change();
  await setImmediate();
  assert.equal(scripts.now.text, "Updated");
  emit("helperevent", { type: "active-changed", videoId: "B" });
  await setImmediate();
  assert.equal(scripts.now.studioId, "B");
  emit("videoselect", { id: "A" });
  await setImmediate();
  assert.equal(scripts.now.studioId, "A");
  saved = "Late";
  change();
  scripts.open({ text: "Pasted" });
  await setImmediate();
  change();
  await setImmediate();
  assert.equal(scripts.now.text, "Pasted");
});
