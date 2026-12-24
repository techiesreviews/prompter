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

/** A Prompter linked to a Studio whose saved texts are `texts[videoId]`. */
function linked(texts, script = {}) {
  const suite = new EventTarget();
  const scripts = openScripts();
  if (script.text) scripts.open(script);
  const at = { taking: false };
  const client = { readRole: async (id, role) => (role === "prompter" && texts[id] ? { text: texts[id] } : null) };
  const studio = linkStudio(suite, client, scripts, () => at.taking, (text, studioId) => scripts.open({ text, studioId }));
  const emit = async (type, detail) => {
    suite.dispatchEvent(new CustomEvent("techies:" + type, { detail }));
    await setImmediate();
  };
  return {
    scripts, at, emit,
    save: (videoId) => emit("helperevent", { type: "file-changed", videoId, role: "prompter" }),
    choose: (videoId) => emit("helperevent", { type: "active-changed", videoId }),
    async endTake() { at.taking = false; studio.idle(); await setImmediate(); },
  };
}

test("a video chosen in Studio during a take opens when the take ends, and its saves come through", async () => {
  const texts = { A: "A1", B: "B1" };
  const p = linked(texts);
  await p.emit("helperready", { activeId: "A" });
  p.at.taking = true;
  await p.choose("B");
  assert.equal(p.scripts.now.text, "A1");
  await p.endTake();
  assert.equal(p.scripts.now.text, "B1");
  texts.B = "B2";
  await p.save("B");
  assert.equal(p.scripts.now.text, "B2");
});

test("choosing the first video again during a take leaves its script open", async () => {
  const p = linked({ A: "A1", B: "B1" });
  await p.emit("helperready", { activeId: "A" });
  p.at.taking = true;
  await p.choose("B");
  await p.choose("A");
  await p.endTake();
  assert.equal(p.scripts.now.text, "A1");
});

test("a save during a take is picked up when the take ends, once", async () => {
  const texts = { A: "A1" };
  const p = linked(texts);
  await p.emit("helperready", { activeId: "A" });
  p.at.taking = true;
  texts.A = "A2";
  await p.save("A");
  await p.endTake();
  assert.equal(p.scripts.now.text, "A2");
  const { now } = p.scripts;
  await p.endTake();
  assert.equal(p.scripts.now, now);
});

test("a script opened by hand during a take is not replaced when the take ends", async () => {
  const p = linked({ A: "A1", B: "B1" });
  await p.emit("helperready", { activeId: "A" });
  p.at.taking = true;
  await p.choose("B");
  p.scripts.open({ text: "Pasted" });
  await p.endTake();
  assert.equal(p.scripts.now.text, "Pasted");
});

test("after a reload a Studio script catches up and follows later saves", async () => {
  const texts = { A: "A2", B: "B1" };
  const p = linked(texts, { text: "A1", studioId: "A" });
  await p.emit("helperready", { activeId: "B" });
  assert.equal(p.scripts.now.text, "A2");
  texts.A = "A3";
  await p.save("A");
  assert.equal(p.scripts.now.text, "A3");
});

test("after a reload a script opened by hand is never replaced by Studio", async () => {
  const p = linked({ A: "A1" }, { text: "Pasted" });
  await p.emit("helperready", { activeId: "A" });
  await p.save("A");
  await p.choose("A");
  assert.equal(p.scripts.now.text, "Pasted");
});

test("after a lost connection the open script catches up on a save it missed", async () => {
  const texts = { A: "A1", B: "B1" };
  const p = linked(texts);
  await p.emit("helperready", { activeId: "A" });
  texts.A = "A2";
  await p.emit("helperready", { activeId: "A" });
  assert.equal(p.scripts.now.text, "A1", "an ordinary repeat reads nothing");
  await p.emit("helperready", { activeId: "A", reconnected: true });
  assert.equal(p.scripts.now.text, "A2");
});

test("a lost connection during a take keeps the video chosen before it", async () => {
  const p = linked({ A: "A1", B: "B1" });
  await p.emit("helperready", { activeId: "A" });
  p.at.taking = true;
  await p.choose("B");
  await p.emit("helperready", { activeId: "B", reconnected: true });
  await p.endTake();
  assert.equal(p.scripts.now.text, "B1");
});

test("a lost connection leaves a script that is not from Studio alone", async () => {
  const p = linked({ A: "A1" }, { text: "my own" });
  await p.emit("helperready", { activeId: "A" });
  await p.emit("helperready", { activeId: "A", reconnected: true });
  assert.equal(p.scripts.now.text, "my own");
});
