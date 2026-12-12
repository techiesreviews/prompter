import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
  assert.match(workflow, /\nconcurrency:\n {2}group: .*github\.ref == 'refs\/heads\/dev' && 'dev' \|\| github\.run_id.*\n {2}cancel-in-progress: false\n/, "dev's runs go one at a time, so an older commit never lands on a newer one");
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
