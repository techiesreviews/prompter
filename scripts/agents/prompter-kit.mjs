#!/usr/bin/env node
// This project's own kit commands: specs (browser checks), shots (pictures for kit ux) and size (scripts/agents/project.d/), and the extra
// doctor checks (checks.doctor in scripts/agents/kit.json). Unit tests run through the shared `kit unit`.
// Evidence: .scratch/prompter/<command>-<time>/. No installs, no deploys.
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { gzipSync } from "node:zlib";

const [command, ...args] = process.argv.slice(2);
const root = process.env.KIT_ROOT || resolve(import.meta.dirname, "../..");
const settings = JSON.parse(readFileSync(join(root, "scripts/agents/kit.json"), "utf8"));
const modulePath = process.env.KIT_PLAYWRIGHT_MODULE || settings.playwright;
const landBase = `origin/${settings.branches?.land || "main"}`;
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
const kitResult = (status, text) => console.log(`RESULT: ${status} ${oneLine(text)}`);
const usage = {
  doctor: "Usage: node scripts/agents/prompter-kit.mjs doctor (run by kit doctor)\nChecks Node >=24, the required files, a scratch build, Playwright + Chromium launch, cached Wrangler (reported, not required) and conflict markers.",
  specs: `Usage: kit specs [suite] [--affected [--base REF]] [--static]\nRuns the browser suites in test/browser/ with screenshots (each file one suite; a name runs only the suites whose file name holds it: kit specs range-field; and suite:part only that part: kit specs page:mobile).\n--affected (kit pr uses it) runs the suites the changes since --base (default ${landBase}, from branches.land in scripts/agents/kit.json; committed or not, new files too) can reach, as REACHES in scripts/agents/specs-affected.mjs says; none for docs (.md) only.\nTakes this computer's browser lock first, as kit shots does, and waits while another run holds it.\nThe suites run side by side: a pool of KIT_SPECS_POOL (default 4) workers, each with its own browser, its own local server and its own ports for the OBS and CamFrame stand-ins (Chromium maps the page's fixed 127.0.0.1:4455 and 127.0.0.1:47833 to them; test/specs-ports.mjs), with KIT_SPECS_SLOTS (default 1, as more failed now and then on a busy machine; always 1 through wrangler) jobs at once in each. A suite that exports \`parts\` runs as one job per part (run({ part }); without part, all of it in order). SPECS_PORTS in this file names the fixed ports (OBS 4455, CamFrame 47833) each job may use; two jobs that share one never run at once in the same worker, a job not named there counts as using both, and one marked "alone" has its browser to itself. SPECS_COST orders the jobs, longest first. specs.json keeps each job's seconds under timings.\nThe page suite (page.mjs) serves the build through local \`wrangler dev\` (cached Wrangler only) or, with --static or without Wrangler, a local static server; suites that need no server (range-field.mjs) skip it.\nWhat each suite checks: the comments and assertion messages in its file. A failure names error.txt (the full error with the values) in the evidence folder.\nPlaywright: KIT_PLAYWRIGHT_MODULE, else "playwright" in scripts/agents/kit.json.`,
  shots: "Usage: kit shots --steps FILE --out DIR [--width 390,1280]\nTakes the pictures kit ux judges: runs a Steps file (test/ux/) at each width against a local static server, and writes the pictures, one contact sheet per width and index.json to DIR. The page has one look, so there is no light and dark pair. Nothing outside this computer is reached, and no real Studio, OBS or CamFrame.",
  size: "Usage: kit size\nReports raw and gzip bytes of the built page and the Worker sources. Report only; no budget.",
};
if (args.includes("--help") || args.includes("-h")) { console.log(usage[command] || "Unknown command"); process.exit(0); }

// Rough seconds per job (a part as suite:part), longest first so the pool ends together; a new suite counts 30.
const SPECS_COST = {
  "record-light:main": 75, "record-light:more": 75, "hand-scroll:early": 45, "hand-scroll:letting-go": 40, "hand-scroll:late": 45, "own-words:first": 42, "own-words:later": 42, helper: 59, "page:camframe": 78, "page:cuts": 50, "page:text-only": 45,
  "page:windows": 45, "page:voice": 35, "page:links": 30, "page:desktop": 95, "page:reading-line": 25, "take-script": 20,
  studio: 16, "best-mark": 16, "page:mobile": 12, "reading-wrap": 4, paragraphs: 4,
};

// The fixed ports a job may use: OBS (4455) and CamFrame (47833), as a stand-in listening there or as the
// page's link turned on and looking (which finds the other job's stand-in). A job not named here may use both.
// Jobs that share a port never run at once in the same worker. "alone": the job has its browser to itself,
// for checks that time a scroll closely (beside others they fail now and then on a busy machine) and for
// jobs that open real windows, which take the focus from the other jobs' pages (a page without focus stops
// auto-scroll).
const BOTH = ["obs", "camframe"];
const SPECS_PORTS = {
  "page:desktop": [...BOTH, "alone"], "page:voice": [], "page:links": [],
  "page:cuts": ["alone"], "page:windows": ["alone"], "page:reading-line": [], "page:mobile": ["camframe"], "page:camframe": [...BOTH, "alone"],
  "page:text-only": ["camframe"], "page:offline": BOTH, "record-light:main": BOTH, "record-light:more": BOTH, "best-mark": ["obs"],
  helper: ["obs", "alone"], "own-words:first": BOTH, "own-words:later": BOTH, studio: ["obs"], "take-script": ["obs"], "hand-scroll:early": ["alone"], "hand-scroll:letting-go": ["alone"],
  "hand-scroll:late": ["alone"], paragraphs: ["alone"], "preview-label": [], "range-field": [], "reading-wrap": [],
};

const takenPorts = new Set(); // no two workers, nor one worker's two stand-ins, get the same port

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = command === "specs-worker" ? JSON.parse(args[0]).out : join(root, ".scratch/prompter", `${command}-${stamp}`);
mkdirSync(out, { recursive: true });
const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

function findWrangler() {
  try { return run("npx", ["--no-install", "--package", "wrangler", "-c", "command -v wrangler"]).trim() || null; }
  catch { return null; }
}

async function buildInto(dir) {
  const { build } = await import(pathToFileURL(join(root, "scripts/build.mjs")));
  return build(dir);
}

const cleanups = [];
try {
  if (command === "doctor") {
    if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Node >=24 required");
    run("git", ["rev-parse", "--verify", "HEAD"]);
    for (const file of ["src/core.mjs", "src/agent.mjs", "src/mcp.mjs", "src/limiter.mjs", "src/relay.mjs", "src/token.mjs", "src/wire.mjs", "src/worker.mjs", "src/app.js", "src/page.html", "scripts/build.mjs", "wrangler.jsonc", "docs/agents/kitchen-extras.md"]) {
      if (!existsSync(join(root, file))) throw Error(`Missing ${file}`);
    }
    const built = await buildInto(join(out, "dist"));
    if (!modulePath || !existsSync(modulePath)) throw Error(`Missing Playwright at ${modulePath} (KIT_PLAYWRIGHT_MODULE or "playwright" in scripts/agents/kit.json)`);
    const { chromium } = await import(pathToFileURL(modulePath));
    const browser = await chromium.launch({ headless: true });
    await browser.close();
    const wrangler = findWrangler();
    const wranglerVersion = wrangler ? run(wrangler, ["--version"]).trim() : "missing (specs will use a static server)";
    let markers = "";
    try { markers = run("git", ["grep", "-n", "-E", "^(<<<<<<< |=======$|>>>>>>> )", "--", ":!scripts/agents"]).trim(); }
    catch (error) { if (error.status !== 1) throw error; }
    if (markers) throw Error("Conflict markers found");
    const report = { node: process.version, root, head: run("git", ["rev-parse", "HEAD"]).trim(), build: `${built.html.length} bytes`, playwrightModule: modulePath, chromiumLaunch: "passed", wrangler: wrangler || null, wranglerVersion, conflictMarkers: "none" };
    writeFileSync(join(out, "doctor.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } else if (command === "specs") {
    // One suite per file in test/browser/; a name runs only the suites whose file name holds it.
    const at = args.indexOf("--base");
    const base = at < 0 ? landBase : args[at + 1];
    if (at >= 0 && (!base || base.startsWith("-") || !args.includes("--affected"))) throw Error(`--base needs a branch or commit after it, and --affected beside it (${usage.specs.split("\n")[0]})`);
    const [pick, pickPart] = (args.find((a, i) => !a.startsWith("-") && args[i - 1] !== "--base") || "").split(":");
    let names = readdirSync(join(root, "test/browser")).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4)).filter((n) => !pick || n.includes(pick));
    if (args.includes("--affected")) {
      const { changedSince, suitesFor } = await import(pathToFileURL(join(root, "scripts/agents/specs-affected.mjs")));
      names = suitesFor(names, changedSince(base, root));
      console.log(`affected since ${base}: ${names.join(", ") || "no browser suite"}`);
      if (!names.length) { kitResult("ok", "specs no browser suite affected"); process.exit(0); }
    }
    if (!names.length) throw Error(`no browser suite matches ${pick}`);
    const suites = await Promise.all(names.map(async (name) => [name, await import(pathToFileURL(join(root, "test/browser", `${name}.mjs`)))]));
    await holdBrowserLock();
    const dist = join(out, "dist");
    await buildInto(dist);
    // A suite with `parts` (page.mjs) runs as one job per part; the jobs share a small pool of workers, each
    // with its own browser, its own server and its own ports for the stand-ins (startWorker), so the fixed
    // ports (OBS 4455, CamFrame 47833) and /mcp's per-address limits never clash between browsers.
    // Inside one worker a few jobs run at once, each in its own browser contexts, but never two that may
    // touch the same fixed port (SPECS_PORTS); through wrangler one at a time, as /mcp limits per address.
    const key = (job) => (job.part ? `${job.name}:${job.part}` : job.name);
    const jobs = suites.flatMap(([name, suite]) => (suite.parts || [null]).filter((part) => !pickPart || part === pickPart).map((part) => ({ name, part, needsServer: suite.needsServer !== false })));
    if (!jobs.length) throw Error(`no part ${pickPart} in ${names.join(", ")}`);
    const queue = [...jobs].sort((a, b) => (SPECS_COST[key(b)] ?? 30) - (SPECS_COST[key(a)] ?? 30));
    const pool = Math.max(1, Math.min(queue.length, Number(process.env.KIT_SPECS_POOL) || 4));
    const mode = args.includes("--static") || !jobs.some((j) => j.needsServer) || !findWrangler() ? "static" : "auto";
    const slots = mode === "static" ? Math.max(1, Number(process.env.KIT_SPECS_SLOTS) || 1) : 1;
    const results = new Map();
    let failure = null;
    const startedAt = Date.now();
    const portsOf = (job) => SPECS_PORTS[key(job)] ?? ["obs", "camframe"];
    await Promise.all(Array.from({ length: pool }, (_, w) => (async () => {
      const worker = await startWorker({ dist, wantServer: jobs.some((j) => j.needsServer), mode, id: w });
      cleanups.push(worker.stop);
      const running = new Set();
      try {
        await new Promise((allDone) => {
          const pump = () => {
            while (!failure && running.size < slots) {
              const busy = new Set([...running].flatMap(portsOf));
              if (busy.has("alone")) break;
              const at = queue.findIndex((job) => !portsOf(job).some((p) => busy.has(p)) && !(running.size && portsOf(job).includes("alone")));
              if (at < 0) break;
              const [job] = queue.splice(at, 1);
              running.add(job);
              const t0 = Date.now();
              worker.run(job).catch((error) => ({ error: { message: error.message, stack: error.stack } })).then((reply) => {
                running.delete(job);
                if (reply.error) failure ||= { job, ...reply.error };
                else results.set(job, { result: reply.result, mode: reply.mode, seconds: Math.round((Date.now() - t0) / 100) / 10 });
                pump();
              });
            }
            if (!running.size) allDone();
          };
          pump();
        });
      } finally { await worker.stop(); }
    })()));
    if (failure) {
      // What finished is still kept, so a failure can be read without a rerun.
      const done = Object.fromEntries(jobs.filter((j) => results.has(j)).map((j) => [key(j), { seconds: results.get(j).seconds, checks: results.get(j).result.checks }]));
      writeFileSync(join(out, "specs.json"), JSON.stringify({ failed: key(failure.job), finished: done }, null, 2));
      const error = Error(`${failure.job.name}${failure.job.part ? `:${failure.job.part}` : ""}: ${failure.message}`);
      Object.assign(error, { stack: failure.stack, details: failure.details });
      if (failure.hasValues) Object.assign(error, { actual: failure.actual, expected: failure.expected });
      throw error;
    }
    // One entry per suite, its parts' checks and screenshots in the file's order, as one browser would give them.
    const report = { mode: null, pool, slots, seconds: Math.round((Date.now() - startedAt) / 1000), suites: {}, timings: {} };
    for (const job of jobs) {
      const { result, mode, seconds } = results.get(job);
      if (mode !== "none") report.mode = mode;
      report.timings[key(job)] = seconds;
      const into = report.suites[job.name] ??= { ...result, checks: [], screenshots: [] };
      into.checks.push(...result.checks);
      into.screenshots.push(...result.screenshots);
    }
    report.mode ??= "none";
    writeFileSync(join(out, "specs.json"), JSON.stringify(report, null, 2));
    const all = Object.values(report.suites);
    console.log(`specs (${report.mode}; ${names.join(", ")}): ${all.flatMap((r) => r.checks).length} checks passed; ${all.flatMap((r) => r.screenshots).length} screenshots; ${report.seconds} s on ${pool} browser${pool > 1 ? "s" : ""}${slots > 1 ? `, up to ${slots} jobs at once in each` : ""}`);
    for (const shot of all.flatMap((r) => r.screenshots)) console.log(`  ${shot}`);
  } else if (command === "specs-worker") {
    // One worker of `specs`: its own server and browser; runs the jobs the parent sends, one at a time.
    const opts = JSON.parse(args[0]);
    const { chromium } = await import(pathToFileURL(modulePath));
    let server = { mode: "none" };
    if (opts.wantServer) {
      const wrangler = opts.mode === "static" ? null : findWrangler();
      server = wrangler ? await startWrangler(wrangler, opts.dist, `w${opts.id}`) : await startStatic(opts.dist);
      cleanups.push(server.stop);
    }
    // The page's fixed OBS and CamFrame addresses go to this worker's own ports (test/specs-ports.mjs).
    Object.assign(process.env, { KIT_SPECS_OBS_PORT: String(opts.ports.obs), KIT_SPECS_CAMFRAME_PORT: String(opts.ports.camframe) });
    const { PORT_ARGS } = await import(pathToFileURL(join(root, "test/specs-ports.mjs")));
    const browser = await chromium.launch({ headless: true, args: PORT_ARGS });
    cleanups.push(() => browser.close());
    const suites = {};
    process.send({ ready: true });
    await new Promise((done) => {
      process.on("message", async ({ id, ...job }) => {
        if (job.stop) return done();
        try {
          const suite = suites[job.name] ??= await import(pathToFileURL(join(root, "test/browser", `${job.name}.mjs`)));
          const result = await suite.run({ browser, base: job.needsServer ? server.base : undefined, mode: job.needsServer ? server.mode : "none", dist: opts.dist, out: opts.out, part: job.part ?? undefined });
          process.send({ id, result, mode: server.mode });
        } catch (error) {
          const hasValues = "actual" in Object(error);
          process.send({ id, error: { message: String(error.message), stack: error.stack, details: error.details, hasValues, actual: hasValues ? inspect(error.actual, { depth: 6 }) : undefined, expected: hasValues ? inspect(error.expected, { depth: 6 }) : undefined } });
        }
      });
    });
  } else if (command === "shots") {
    const given = Object.fromEntries(args.flatMap((a, i) => (i % 2 ? [] : [[a, args[i + 1]]])));
    const widths = (given["--width"] ?? "390,1280").split(",").map(Number);
    if (!given["--steps"] || !given["--out"] || !widths.every((w) => w >= 320)) throw Error(usage.shots.split("\n")[0]);
    await holdBrowserLock();
    await buildInto(join(out, "dist"));
    const server = await startStatic(join(out, "dist"));
    cleanups.push(server.stop);
    Object.assign(process.env, { KIT_SPECS_OBS_PORT: String(await freePort()), KIT_SPECS_CAMFRAME_PORT: String(await freePort()) });
    const { PORT_ARGS } = await import(pathToFileURL(join(root, "test/specs-ports.mjs")));
    const { chromium } = await import(pathToFileURL(modulePath));
    const { host } = new URL(server.base);
    // Only this server and the stand-ins' ports are found; the real Studio Helper's address and every site are not.
    const browser = await chromium.launch({ headless: true, args: [`${PORT_ARGS[0]}, MAP ${host} ${host}, MAP * ~NOTFOUND`] });
    cleanups.push(() => browser.close());
    const { takePictures } = await import(pathToFileURL(join(root, "test/ux/pictures.mjs")));
    const bad = await takePictures({ browser, base: server.base, steps: resolve(given["--steps"]), out: resolve(given["--out"]), widths });
    if (bad.length) throw Error(bad.join("; "));
  } else if (command === "size") {
    const dist = join(out, "dist");
    await buildInto(dist);
    const files = [["dist/index.html", join(dist, "index.html")], ...["src/core.mjs", "src/mcp.mjs", "src/limiter.mjs", "src/relay.mjs", "src/token.mjs", "src/wire.mjs", "src/worker.mjs", "src/guard.mjs", "src/suggestions.mjs", "src/camframe-download.mjs", "src/camframe-latest.mjs"].map((f) => [f, join(root, f)])];
    const report = files.map(([file, path]) => { const data = readFileSync(path); return { file, bytes: data.length, gzipBytes: gzipSync(data).length }; });
    const worker = report.filter((r) => r.file.startsWith("src/")).reduce((sum, r) => ({ bytes: sum.bytes + r.bytes, gzipBytes: sum.gzipBytes + r.gzipBytes }), { bytes: 0, gzipBytes: 0 });
    const summary = { files: report, workerSourceTotal: worker, note: "Report only. Free plan Worker limit is 3 MB compressed; the page is one self-contained file." };
    writeFileSync(join(out, "size.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } else {
    throw Error(`unknown adapter command ${command}`);
  }
  kitResult("ok", `${command} evidence ${out}`);
} catch (error) {
  // An assertion with its own message leaves the values out of the message: keep them, and
  // the whole error, in the evidence folder so a failure can be read without a rerun.
  const values = "actual" in Object(error) ? `actual:   ${inspect(error.actual, { depth: 6 })}\nexpected: ${inspect(error.expected, { depth: 6 })}\n` : "";
  writeFileSync(join(out, "error.txt"), `${error.details || ""}${values}${error.stack || error.message}\n`);
  console.error(error.stack || error.message);
  if (values) console.log(values.trimEnd());
  kitResult("fail", `${command} ${String(error.message).split("\n")[0]}; details ${join(out, "error.txt")}`);
  process.exitCode = 1;
} finally {
  for (const stop of cleanups.reverse()) { try { await stop(); } catch { /* best effort */ } }
  if (command === "specs-worker") process.disconnect?.();
}


/** One browser run at a time on this computer: the shared Kit's own lock, waited for as `kit pr` does, held until this run ends. */
async function holdBrowserLock() {
  const lib = process.env.KIT_LIB_MJS || join(run(join(import.meta.dirname, "kit"), ["--home"]).trim(), "kit-lib.mjs");
  const { kitMachineLock, kitStateDir } = await import(pathToFileURL(lib));
  // `kit pr` holds the lock around the suites it starts and only its pid in the lock file tells: never wait for a parent.
  let holder = "";
  try { holder = readFileSync(join(kitStateDir(), "browser-run.lock"), "utf8").split(" ")[0]; } catch { /* never taken yet */ }
  // Linux says it in /proc, also where ps is missing; elsewhere ps does. A process may have just ended: then "".
  const parent = (pid) => {
    try { return /^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]; } catch { /* no /proc here */ }
    try { return run("ps", ["-o", "ppid=", "-p", pid]).trim(); } catch { return ""; }
  };
  for (let pid = holder ? String(process.ppid) : ""; Number(pid) > 1; pid = parent(pid)) if (pid === holder) return;
  const lock = await kitMachineLock("browser-run", { onWait: (owner) => console.log(`${command}: waiting for ${owner}'s full browser run`) });
  if (lock.missing) console.log(`${command}: problem: flock is not installed, so browser runs are not kept one at a time (install util-linux)`);
  cleanups.push(lock.release);
}

async function startWorker({ dist, wantServer, mode, id }) {
  const self = join(root, "scripts/agents/prompter-kit.mjs");
  const own = async () => { for (;;) { const port = await freePort(); if (!takenPorts.has(port)) { takenPorts.add(port); return port; } } };
  const ports = { obs: await own(), camframe: await own() };
  const argv = [self, "specs-worker", JSON.stringify({ dist, out, wantServer, mode, id, ports })];
  const child = spawn(process.execPath, argv, { cwd: root, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let logs = "";
  child.stderr.on("data", (d) => { logs += d; });
  const gone = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  const ready = new Promise((ok, fail) => {
    child.once("message", (m) => (m.ready ? ok() : fail(Error("worker did not start"))));
    gone.then(({ code }) => fail(Error(`specs worker ${id} exited ${code} before it started: ${oneLine(logs).slice(-600)}`)));
  });
  ready.catch(() => {}); // a worker that fails before its first job is reported by run()
  let stopped = false;
  let next = 0;
  const waiting = new Map();
  child.on("message", (m) => { waiting.get(m.id)?.(m); waiting.delete(m.id); });
  return {
    async run(job) {
      await ready;
      return new Promise((ok) => {
        const jobId = next++;
        waiting.set(jobId, ok);
        gone.then(({ code, signal }) => ok({ error: { message: `specs worker ${id} exited (${code ?? signal}) during the job: ${oneLine(logs).slice(-600)}`, stack: logs } }));
        child.send({ id: jobId, ...job });
      });
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      if (child.exitCode === null && child.connected) child.send({ stop: true });
      const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
      await gone;
      clearTimeout(timer);
      if (logs.trim()) writeFileSync(join(out, `worker-${id}.log`), logs);
    },
  };
}

async function freePort() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

async function startWrangler(wrangler, dist, tag) {
  const temp = join(out, `wrangler-local-${tag}`);
  const logFile = `wrangler-local-${tag}.log`;
  mkdirSync(temp, { recursive: true });
  const config = JSON.parse(readFileSync(join(root, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  delete config.routes;
  delete config.build;
  Object.assign(config, { name: "techies-prompter-local", main: join(root, "src/worker.mjs"), assets: { ...config.assets, directory: dist } });
  writeFileSync(join(temp, "wrangler.json"), JSON.stringify(config, null, 2));
  const port = await freePort();
  let logs = "";
  const child = spawn(wrangler, ["dev", "--config", join(temp, "wrangler.json"), "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--persist-to", join(temp, "state"), "--show-interactive-dev-session", "false"],
    { cwd: temp, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } });
  child.stdout.on("data", (d) => { logs += d; });
  child.stderr.on("data", (d) => { logs += d; });
  const stop = async () => {
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* gone */ }
    await new Promise((ok) => { if (child.exitCode !== null) ok(); else { child.once("close", ok); setTimeout(ok, 5000); } });
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
    writeFileSync(join(out, logFile), logs);
  };
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) { await stop(); throw Error(`Wrangler exited ${child.exitCode}; see ${logFile}`); }
    try { if ((await fetch(`${base}/`)).ok) break; } catch { /* not ready */ }
    if (Date.now() > deadline) { await stop(); throw Error(`Wrangler did not start within 60 s; see ${logFile}`); }
    await new Promise((ok) => setTimeout(ok, 300));
  }
  return { base, mode: "wrangler", stop };
}

async function startStatic(dist) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    // The page's own headers (the "/*" block of _headers), as Cloudflare sends them.
    const block = readFileSync(join(dist, "_headers"), "utf8").split(/^\/\S*\n/m)[1];
    for (const [, name, value] of block.matchAll(/^ {2}([\w-]+): (.*)$/gm)) res.setHeader(name, value);
    const font = path.match(/^\/fonts\/([\w-]+\.woff2)$/);
    if (font && existsSync(join(dist, "fonts", font[1]))) {
      res.setHeader("Content-Type", "font/woff2");
      res.end(readFileSync(join(dist, "fonts", font[1])));
      return;
    }
    if (path === "/helper/prompter-helper.zip") { // the browser helper's download (docs/helper.md)
      res.setHeader("Content-Type", "application/zip");
      res.end(readFileSync(join(dist, "helper", "prompter-helper.zip")));
      return;
    }
    if (path !== "/" && path !== "/index.html") { res.statusCode = path === "/mcp" ? 405 : 404; res.end("Not found"); return; }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(readFileSync(join(dist, "index.html")));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { base: `http://127.0.0.1:${server.address().port}`, mode: "static", stop: () => new Promise((ok) => server.close(ok)) };
}
