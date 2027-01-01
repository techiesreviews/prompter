// `kit specs` and `kit shots` keep to one browser run at a time on this computer, with the shared Kit's own lock
// (kitMachineLock). The project, its suite and its browser here are stand-ins, and so is the lock's folder. Nothing
// here may ask for the real lock: inside `kit pr`, a run that waits for it would wait for this very test.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// GitHub's checks run without the shared Kit.
const kitLib = process.env.KIT_LIB_MJS || join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "agent-kit/current/kit-lib.mjs");
const skip = !existsSync(kitLib) ? "the shared Kit is not on this computer" : spawnSync("flock", ["--version"]).error ? "flock is not installed" : false;
const own = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

// What a stand-in run does: it notes its start, waits for the file "go" when told to, and fails when told to.
const RUN = (name) => `import { appendFileSync, existsSync } from "node:fs";
const note = (what) => appendFileSync(process.env.STANDIN_LOG, what + " ${name}\\n");
async function standin() {
  note("start");
  while (process.env.STANDIN_GO && !existsSync(process.env.STANDIN_GO)) await new Promise((r) => setTimeout(r, 20));
  if (process.env.STANDIN_FAILS) throw new Error("the stand-in fails");
  note("end");
}
`;

function project(t) {
  const root = mkdtempSync(join(tmpdir(), "prompter-browser-lock-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["scripts/agents", "test/browser", "test/ux", "state"]) mkdirSync(join(root, dir), { recursive: true });
  for (const file of ["scripts/agents/prompter-kit.mjs", "scripts/agents/kit", "test/specs-ports.mjs"]) copyFileSync(own(file), join(root, file));
  writeFileSync(join(root, "package.json"), '{ "type": "module" }');
  writeFileSync(join(root, "scripts/agents/kit.json"), "{}");
  writeFileSync(join(root, "scripts/build.mjs"), "export const build = () => ({ html: '' });\n");
  writeFileSync(join(root, "playwright.mjs"), "export const chromium = { launch: async () => ({ close: async () => {} }) };\n");
  writeFileSync(join(root, "test/browser/standin.mjs"), `${RUN("specs")}export const needsServer = false;\nexport async function run() { await standin(); return { checks: ["one"], screenshots: [] }; }\n`);
  writeFileSync(join(root, "test/ux/pictures.mjs"), `${RUN("shots")}export async function takePictures() { await standin(); return []; }\n`);
  // `kit pr` names itself as the one to ask for this computer's lock (KIT_BROWSER_SOCKET), or as its holder. That goes
  // before the lock's folder, so a stand-in must not know it.
  const outside = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("KIT_BROWSER_")));
  const env = { ...outside, KIT_ROOT: root, KIT_LIB_MJS: kitLib, KIT_PLAYWRIGHT_MODULE: join(root, "playwright.mjs"), XDG_STATE_HOME: join(root, "state"), STANDIN_LOG: join(root, "log") };
  const lock = join(root, "state/agent-kit/browser-run.lock");
  return {
    root, env, lock,
    log: () => (existsSync(env.STANDIN_LOG) ? readFileSync(env.STANDIN_LOG, "utf8").trim().split("\n") : []),
    free: () => spawnSync("flock", ["-n", lock, "true"]).status === 0,
    start(command, extra = {}) {
      const args = command === "shots" ? ["shots", "--steps", "any.mjs", "--out", join(root, "pictures")] : [command];
      // Through a shell that stays in between, as kit's own launcher does.
      const child = spawn("sh", ["-c", '"$@"; exit $?', "sh", process.execPath, join(root, "scripts/agents/prompter-kit.mjs"), ...args], { cwd: root, env: { ...env, ...extra }, detached: true });
      // The whole group: the run inside the shell would live on, and keep this test from ending.
      t.after(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* it has ended by itself */ } });
      const job = { text: "" };
      for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => { job.text += d; });
      job.ended = new Promise((done) => child.once("close", done));
      return job;
    },
  };
}

async function until(fn, what) {
  for (const end = Date.now() + 10_000; !fn(); await new Promise((r) => setTimeout(r, 20))) assert.ok(Date.now() < end, what());
}

test("a second browser run says whom it waits for, and starts once the first has ended", { skip }, async (t) => {
  const p = project(t);
  const go = join(p.root, "go");
  const first = p.start("specs", { ASE_OWNER: "first", STANDIN_GO: go });
  await until(() => p.log().includes("start specs"), () => `the first run starts: ${first.text}`);
  const second = p.start("shots", { ASE_OWNER: "second" });
  await until(() => second.text.includes("shots: waiting for first's full browser run"), () => `the second run waits: ${second.text}`);
  assert.deepEqual(p.log(), ["start specs"], "nothing of the second run has started");
  writeFileSync(go, "");
  assert.deepEqual([await first.ended, await second.ended], [0, 0], first.text + second.text);
  assert.deepEqual(p.log(), ["start specs", "end specs", "start shots", "end shots"]);
  assert.ok(p.free(), "free again at the end");
});

test("a failed run lets the lock go", { skip }, async (t) => {
  const p = project(t);
  for (const command of ["specs", "shots"]) {
    const run = p.start(command, { STANDIN_FAILS: "1" });
    assert.equal(await run.ended, 1, run.text);
    assert.match(run.text, /RESULT: fail .*the stand-in fails/);
    assert.ok(p.free(), `${command}: free after the failure`);
    assert.equal(readFileSync(p.lock, "utf8"), "", `${command}: names no holder any more`);
  }
});

test("a run started by the lock's holder, as kit pr does, goes on without waiting and leaves the lock held", { skip }, async (t) => {
  const p = project(t);
  const { kitMachineLock } = await import(pathToFileURL(kitLib));
  const held = await kitMachineLock("browser-run", { owner: "landing", env: p.env });
  t.after(() => held.release());
  for (const command of ["specs", "shots"]) {
    const run = p.start(command, command === "shots" ? { KIT_LIB_MJS: "" } : {}); // without it, the launcher names the Kit
    await until(() => p.log().includes(`end ${command}`), () => `${command} runs inside the holder's lock: ${run.text}`);
    assert.equal(await run.ended, 0, run.text);
    assert.doesNotMatch(run.text, /waiting for/);
    assert.ok(!p.free(), "the holder still has it");
  }
});

test("without a working ps, a run started by the lock's holder still goes on without waiting", { skip: skip || (!existsSync("/proc/self/status") && "no /proc here") }, async (t) => {
  const p = project(t);
  mkdirSync(join(p.root, "bin"));
  writeFileSync(join(p.root, "bin/ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const { kitMachineLock } = await import(pathToFileURL(kitLib));
  const held = await kitMachineLock("browser-run", { owner: "landing", env: p.env });
  t.after(() => held.release());
  const run = p.start("specs", { PATH: `${join(p.root, "bin")}:${process.env.PATH}` });
  await until(() => p.log().includes("end specs"), () => `it runs inside the holder's lock: ${run.text}`);
  assert.equal(await run.ended, 0, run.text);
  assert.doesNotMatch(run.text, /waiting for/);
});

test("inside a kit pr that hands out this computer's lock, the stand-ins never ask for it", { skip }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "prompter-kit-pr-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  let asked = 0;
  const kitPr = createServer((socket) => { asked++; socket.destroy(); });
  await new Promise((done) => kitPr.listen(join(folder, "run"), done));
  t.after(() => kitPr.close());
  const before = process.env.KIT_BROWSER_SOCKET;
  process.env.KIT_BROWSER_SOCKET = join(folder, "run");
  t.after(() => { if (before === undefined) delete process.env.KIT_BROWSER_SOCKET; else process.env.KIT_BROWSER_SOCKET = before; });
  const p = project(t);
  const run = p.start("specs");
  assert.equal(await run.ended, 0, run.text);
  assert.equal(asked, 0);
  assert.equal(readFileSync(p.lock, "utf8"), "", "the stand-in folder's own lock was used, and let go");
});
