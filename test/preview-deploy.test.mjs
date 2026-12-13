import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { waitForVersion } from "../scripts/check-version.mjs";

const read = (file) => readFileSync(resolve(import.meta.dirname, "..", file), "utf8");
const workflow = read(".github/workflows/checks.yml").replace(/^\s*#.*\n/gm, "");
const job = workflow.slice(workflow.indexOf("\n  preview:\n"));
const SHA = "0123456789abcdef0123456789abcdef01234567";

test("only a push to dev updates the test address, and only after its tests passed", () => {
  assert.ok(workflow.includes("\n  preview:\n"), "the job is there");
  assert.match(job, /\n {4}needs: unit\n/);
  assert.match(job, /\n {4}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/dev'\n/);
  assert.match(job, /ref: \$\{\{ github\.sha \}\}/, "the commit that was tested, not dev's newest");
  assert.doesNotMatch(workflow, /continue-on-error|always\(\)|pull_request_target/);
  assert.match(workflow, /\nconcurrency:\n {2}group: .*github\.ref == 'refs\/heads\/dev' && 'dev' \|\| github\.run_id.*\n {2}cancel-in-progress: false\n {2}queue: max\n/, "dev's runs go one at a time, and a re-run never cancels a newer commit's waiting run");
});

test("a re-run of an older commit leaves the newer version on the test address", (t) => {
  const steps = job.split(/\n {6}- /);
  const at = (part) => steps.findIndex((s) => s.includes(part));
  const newest = at("id: newest");
  assert.equal(at("npm run deploy:preview"), newest + 1, "asked right before the update");
  for (const part of ["npm run deploy:preview", "scripts/check-version.mjs"]) assert.match(steps[at(part)], /\n {8}if: steps\.newest\.outputs\.yes == 'true'\n/, part);

  // The step's own shell lines, on a repository where B lands on dev after A.
  const script = steps[newest].split("run: |\n")[1].replace(/^ {10}/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "prompter-newest-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Without the GIT_ variables a Git hook sets, which would point these commands at this repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const git = (...args) => {
    const done = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  const commit = (name) => {
    git("commit", "--quiet", "--no-verify", "--allow-empty", "-m", name);
    return git("rev-parse", "HEAD");
  };
  let runs = 0;
  const updates = (sha) => {
    const output = join(dir, `output-${runs++}`);
    const done = spawnSync("bash", ["-e", "-c", script], { cwd: dir, encoding: "utf8", env: { ...env, GITHUB_SHA: sha, GITHUB_OUTPUT: output } });
    const yes = existsSync(output) && readFileSync(output, "utf8") === "yes=true\n";
    return { status: done.status, yes, notice: /^::notice [^\n]*left alone/.test(done.stdout) };
  };
  git("init", "--quiet", "-b", "dev");
  git("remote", "add", "origin", dir);
  const a = commit("A");
  assert.deepEqual(updates(a), { status: 0, yes: true, notice: false }, "A is the newest");
  const b = commit("B");
  assert.deepEqual(updates(b), { status: 0, yes: true, notice: false }, "then B is");
  assert.deepEqual(updates(a), { status: 0, yes: false, notice: true }, "a retry of A updates nothing");
  git("remote", "set-url", "origin", join(dir, "gone"));
  const lost = updates(b);
  assert.ok(lost.status !== 0 && !lost.yes, "no answer from GitHub fails the run");
});

test("without the Cloudflare secrets the run fails and says the test version was not updated", () => {
  const [secrets, deploy, check] = ["::error", "npm run deploy:preview", "scripts/check-version.mjs"].map((s) => job.indexOf(s));
  assert.ok(secrets > 0 && secrets < deploy && deploy < check, "secrets, then the update, then the check that it answers");
  assert.match(job, /::error[^\n]*NOT updated[^\n]*CLOUDFLARE_API_TOKEN[^\n]*CLOUDFLARE_ACCOUNT_ID[^\n]*\n\s+exit 1\n/);
  assert.ok(job.includes("node scripts/check-version.mjs https://preview-prompter.techies.tools ${{ github.sha }}"));
});

test("nothing automatic reaches the live Worker", () => {
  const command = JSON.parse(read("package.json")).scripts["deploy:preview"];
  assert.match(command, /^npx --yes wrangler@\d+\.\d+\.\d+ deploy --env preview$/, "one pinned Wrangler, the preview only");
  assert.deepEqual(workflow.match(/\b(wrangler|deploy)\S*/g), ["deploy:preview"], "the workflow's only deploy");
});

test("the version check passes only once the address answers with that commit", async (t) => {
  let hits = 0;
  let answer = () => [200, `<p data-version="${SHA}">Preview 0123456</p>`];
  const server = createServer((_, res) => {
    hits++;
    const [status, body] = answer();
    res.writeHead(status).end(body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/`;
  const wait = (version = SHA) => waitForVersion(url, version, { tries: 3, waitMs: 1 });

  assert.equal(await wait(), true);
  assert.equal(hits, 1);

  hits = 0;
  answer = () => [200, hits < 3 ? '<p data-version="old">' : `<p data-version="${SHA}">`];
  assert.equal(await wait(), true, "the old version may answer for a moment");
  assert.equal(hits, 3);

  for (const wrong of [[200, '<p data-version="old">'], [200, `<p data-version="${SHA}+">`], [500, `<p data-version="${SHA}">`]]) {
    answer = () => wrong;
    assert.equal(await wait(), false, String(wrong));
  }
  await assert.rejects(wait("main"), /not a commit/);
  server.close();
  server.closeAllConnections();
  assert.equal(await wait(), false, "no answer at all");
});
