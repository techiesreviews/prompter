// The OBS link (src/obs.mjs) against a stand-in OBS WebSocket server (test/obs-standin.mjs, protocol v5,
// with and without a password), plus the plain helpers: scene and take names, the take memory and
// what the record light shows. Never a real OBS; the passwords here are made up for the test.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { createServer } from "node:net";
import {
  OBS_URL, OBS_PROTOCOL, obsAddress, obsReason, obsAccess, addTake, clockText, isTakeName, obsAfterMiss, obsAuth, obsLink, readTakes, sceneOf, starTake,
  takeName, takeView, takesFor, videoKey, nextTake, projectOf, folderKey,
  folderBest, bestUpdated, nameOf, TAKES_KEPT, takesPlace, titleCase, bestTakesMd, takeFile, sceneTakes, bestTakesText,
  FAVOURITES, FAVOURITES_KEPT, favouritesValue, BEST_TAKES, BEST_TAKES_KEPT, bestTakesValue, ADD_ON, addOnRunning, takeRuns,
} from "../src/obs.mjs";
import { startObsStandin } from "./obs-standin.mjs";

const FAST = { retry: [30, 60], again: 120, wait: 400, newer: 50, peers: 50, addOn: 60, first: 700 };
const until = async (what, ms = 3000) => {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((done) => { setTimeout(done, 5); });
  }
};
// Every link a test makes is turned off at the end, also when the test failed half way.
const links = new Set();
after(() => { for (const l of links) l.turn(false); });
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

function link(obs, { password = "", ...more } = {}) {
  const ended = [];
  const recorded = []; // per take that ended: whether OBS ever recorded it
  const changes = [];
  const l = obsLink({
    WebSocket, subtle: webcrypto.subtle, url: `ws://127.0.0.1:${obs.port}`, delays: FAST,
    changed: () => changes.push(l.state), ended: (name, took) => { ended.push(name); recorded.push(took); }, ...more,
  });
  links.add(l);
  l.turn(true, password);
  return { l, ended, recorded, changes };
}

// ---------- names ----------

test("the page talks to OBS's own WebSocket server on this computer unless another address is typed", () => {
  assert.equal(OBS_URL, "ws://127.0.0.1:4455");
  assert.equal(OBS_PROTOCOL, "obswebsocket.json");
});

test("TOOLS-541: the OBS address box reads an IP or host name, with or without a port; empty is this computer", () => {
  const at = (host, port) => ({ host, port, url: `ws://${host}:${port}` });
  for (const empty of ["", "   ", null, undefined]) assert.deepEqual(obsAddress(empty), { host: "127.0.0.1", port: 4455, url: OBS_URL }, String(empty));
  assert.deepEqual(obsAddress("192.168.1.20"), at("192.168.1.20", 4455), "no port: OBS's own 4455");
  assert.deepEqual(obsAddress(" 192.168.1.20:4456 "), at("192.168.1.20", 4456), "spaces around are dropped");
  assert.deepEqual(obsAddress("studio-pc.local:4455"), at("studio-pc.local", 4455));
  assert.deepEqual(obsAddress("LOCALHOST:4460"), at("localhost", 4460), "a host name in any case");
  assert.deepEqual(obsAddress("127.0.0.1:80"), at("127.0.0.1", 80), "a port the browser would leave out is kept");
  assert.deepEqual(obsAddress("ws://10.0.0.5:4455/"), at("10.0.0.5", 4455), "copied from OBS's connect info, ws:// and all");
  assert.deepEqual(obsAddress("wss://obs.example.com:443"), { host: "obs.example.com", port: 443, url: "wss://obs.example.com:443" }, "a secure address stays secure");
  assert.deepEqual(obsAddress("[::1]:4455"), at("[::1]", 4455), "an IPv6 address in brackets");
  assert.deepEqual(obsAddress("[::1]"), at("[::1]", 4455), "an IPv6 address with no port: OBS's own 4455");
  assert.deepEqual(obsAddress("WS://10.0.0.5:4455"), at("10.0.0.5", 4455), "ws:// in capitals");
  assert.deepEqual(obsAddress("wss://obs.example.com"), { host: "obs.example.com", port: 4455, url: "wss://obs.example.com:4455" }, "a secure address with no port: OBS's own 4455");
  for (const bad of ["http://192.168.1.20:4455", "192.168.1.20:99999", "192.168.1.20:0", "192.168.1.20:", "user:pw@192.168.1.20", "192.168.1.20/path", "192.168.1.20?x=1", "192.168.1.20#x", "a b", "::1", "ws://", "javascript:alert(1)"]) {
    assert.equal(obsAddress(bad), null, bad);
  }
});

test("TOOLS-541: why the link is not connected: the browser blocking it, else the link's own state", () => {
  assert.equal(obsReason({ state: "lost" }, "denied"), "blocked", "Chrome said no to reaching the local network");
  assert.equal(obsReason({ state: "lost", blocked: true }, "granted"), "blocked", "the browser refused to open the connection at all");
  assert.equal(obsReason({ state: "lost" }, "prompt"), "lost", "not asked yet: Chrome only asks once something answers, so nothing was found");
  assert.equal(obsReason({ state: "lost" }, "granted"), "lost");
  assert.equal(obsReason({ state: "lost" }, ""), "lost", "a browser that cannot say");
  for (const state of ["off", "connecting", "reconnecting", "on", "password", "wrong"]) assert.equal(obsReason({ state, blocked: true }, "denied"), state, state);
});

test("TOOLS-541: which of Chrome's local network permissions an address needs", () => {
  for (const host of ["127.0.0.1", "127.8.0.1", "localhost", "[::1]"]) assert.deepEqual(obsAccess(host), ["loopback-network", "local-network-access"], host);
  for (const host of ["192.168.1.20", "10.0.0.5", "studio-pc.local", "obs.example.com"]) assert.deepEqual(obsAccess(host), ["local-network", "local-network-access"], host);
});

test("a numbered section is a scene: its number and its title make the take's folder and file name", () => {
  const s = sceneOf("2 · What it really costs");
  assert.deepEqual([s.number, s.tag, s.base], [2, "S2", "02-what-it-really-costs"]);
  assert.equal(takeName(s, 3), "scenes/02-what-it-really-costs/scene-02-what-it-really-costs-take-03");
  assert.equal(takeName(sceneOf("12 · THE FIX"), 14), "scenes/12-the-fix/scene-12-the-fix-take-14");
  assert.equal(sceneOf("1 · ANSWER, DON'T RECITE").base, "01-answer-dont-recite", "apostrophes go, other marks are dashes");
  assert.equal(sceneOf("3 · Café crème & co.").base, "03-cafe-creme-co", "accents are dropped, never in a file name");
  assert.equal(sceneOf("4. Pace and pauses").base, "04-pace-and-pauses");
  const long = sceneOf("5 · A very long section title that goes on and on and on forever");
  assert.ok(long.base.length <= 43 && !long.base.endsWith("-"), long.base);
  assert.match(sceneOf("6 · ???").base, /^06-scene-[a-z0-9]{6}$/, "a title with no letters still names the scene");
  assert.ok(isTakeName(takeName(sceneOf("6 · ???"), 1)) && isTakeName(takeName(long, 1)), "still one of our names");
});

test("different titles never share a scene's takes, even when their file names would", () => {
  // Titles with no Latin letters, and long titles that start alike, each keep a folder of their own.
  const [a, b] = [sceneOf("开场介绍"), sceneOf("使用心得")];
  assert.notEqual(a.base, b.base);
  assert.match(a.base, /^00-scene-[a-z0-9]{6}$/);
  const start = "A very long unnumbered section title that starts the same way";
  const [c, d] = [sceneOf(`${start} and ends here`), sceneOf(`${start} but ends elsewhere`)];
  assert.notEqual(c.base, d.base);
  assert.ok(c.base.length <= 43 && d.base.length <= 43, `${c.base} ${d.base}`);
  // A title that mixes Latin words with others, or runs past 40 characters, never keeps the bare Latin part.
  const latin = "Opening and what this video covers";
  const [e, f] = [sceneOf(`${latin} 开场介绍`), sceneOf(`${latin} 使用心得`)];
  assert.ok(`${latin} 开场介绍`.length > 40 - 6, "titles close to the limit");
  assert.notEqual(e.base, f.base, `${e.base} ${f.base}`);
  assert.notEqual(sceneOf("Короткий INTRO").base, sceneOf("Другой INTRO").base, "short mixed titles too");
  const [g, h] = [sceneOf("A title that runs a little past forty chars!!"), sceneOf("A title that runs a little past forty chars??")];
  assert.notEqual(g.base, h.base, "a long title is marked even when its marks are what differ");
  assert.equal(sceneOf("开场介绍").base, a.base, "the same title is the same scene each time");
  assert.equal(sceneOf("INTRO").base, "00-intro", "a short Latin title keeps its plain name");
});

test("a section without a number is a scene too, shown by its name", () => {
  const s = sceneOf("INTRO");
  assert.deepEqual([s.number, s.tag, s.base], [0, "INTRO", "00-intro"]);
  assert.equal(sceneOf("A much longer unnumbered title").tag.length <= 14, true, "the tag stays short");
});

test("a take name is told apart from a name OBS or the person chose", () => {
  assert.equal(isTakeName("scenes/02-what-it-really-costs/scene-02-what-it-really-costs-take-03"), true);
  assert.equal(isTakeName("melapress-black-friday/02-what-it-really-costs/scene-02-what-it-really-costs-take-03"), true, "in a project's folder");
  assert.equal(isTakeName("scenes/02-x/0-scene-02-x-take-03"), true, "with the favourite's mark");
  assert.equal(isTakeName("My Videos/02-x/scene-02-x-take-03"), false, "a folder the page never names");
  assert.equal(isTakeName("%CCYY-%MM-%DD %hh-%mm-%ss"), false);
  assert.equal(isTakeName(""), false);
  assert.equal(isTakeName(null), false);
});

test("the takes go in a folder named after the project; with no name it is scenes, as before", () => {
  const s = sceneOf("2 · What it really costs");
  assert.equal(projectOf("Melapress Black Friday"), "melapress-black-friday");
  assert.equal(projectOf("  Draw on screen in LexTop "), "draw-on-screen-in-lextop");
  assert.equal(projectOf(""), "scenes");
  assert.equal(projectOf("   "), "scenes");
  assert.equal(projectOf(null), "scenes");
  assert.match(projectOf("Søren's café: the 5 grinders I'd buy again in 2026"), /^[a-z0-9-]{1,33}-[a-z0-9]{6}$/, "a long name gets the scene folders' mark");
  // A script named "Scenes" has a name: its own folder, never the one of the scripts with none.
  assert.match(projectOf("Scenes"), /^scenes-[a-z0-9]{6}$/);
  assert.match(projectOf(" SCENES! "), /^scenes-[a-z0-9]{6}$/);
  assert.notEqual(projectOf("Scenes"), projectOf("scenes!"), "two such names never share a folder either");
  assert.equal(takeName(s, 3, "melapress-black-friday"), "melapress-black-friday/02-what-it-really-costs/scene-02-what-it-really-costs-take-03");
  assert.equal(takeName(s, 3), "scenes/02-what-it-really-costs/scene-02-what-it-really-costs-take-03", "no project: today's folder");
  assert.ok(isTakeName(takeName(s, 3, projectOf("Melapress Black Friday"))), "a project's take name is still one of ours");
});

test("take numbers count per project and scene; the scenes folder keeps the numbers it had", () => {
  assert.equal(folderKey("scenes", "02-x"), "02-x", "today's book keys stay as they are");
  assert.equal(folderKey("melapress", "02-x"), "melapress/02-x");
  let book = addTake(readTakes(null), "v", folderKey("scenes", "02-x"), 1, 3);
  assert.equal(nextTake(book, folderKey("scenes", "02-x")), 4);
  assert.equal(nextTake(book, folderKey("melapress", "02-x")), 1, "a new project starts at take 1");
  book = addTake(book, "v", folderKey("melapress", "02-x"), 2, 1);
  assert.equal(nextTake(book, folderKey("melapress", "02-x")), 2);
  assert.equal(nextTake(book, folderKey("scenes", "02-x")), 4, "the scenes folder is its own");
});

test("the timer reads minutes and seconds", () => {
  assert.deepEqual([clockText(0), clockText(999), clockText(61_000), clockText(3_599_000), clockText(3_661_000)], ["00:00", "00:00", "01:01", "59:59", "1:01:01"]);
  assert.equal(clockText(-5), "00:00");
});

// ---------- takes and the best one ----------

test("takes are counted per scene of a script; the newest take is the best until another is starred", () => {
  const video = videoKey(["1 · Hook", "2 · What it really costs"]);
  let book = readTakes(null);
  assert.deepEqual(takesFor(book, video, "02-x"), { takes: [], best: 0 });
  book = addTake(book, video, "02-x", 1);
  book = addTake(book, video, "02-x", 2);
  assert.deepEqual(takesFor(book, video, "02-x"), { takes: [1, 2], best: 2 });
  book = starTake(book, video, "02-x", 1);
  assert.deepEqual(takesFor(book, video, "02-x"), { takes: [1, 2], best: 1 });
  book = addTake(book, video, "02-x", 3);
  assert.deepEqual(takesFor(book, video, "02-x"), { takes: [1, 2, 3], best: 3 }, "a new take carries the star again");
  assert.deepEqual(takesFor(book, video, "01-y"), { takes: [], best: 0 }, "other scenes are their own");
  assert.deepEqual(takesFor(book, videoKey(["1 · Other"]), "02-x"), { takes: [], best: 0 }, "another script has none of its own");
  assert.deepEqual(takesFor(readTakes(JSON.stringify(book)), video, "02-x"), { takes: [1, 2, 3], best: 3 }, "kept as text and read back");
  assert.deepEqual(starTake(book, video, "02-x", 9), book, "a take that does not exist cannot be starred");
  // Counting a given take: once, however often OBS's word about it arrives.
  assert.deepEqual(takesFor(addTake(book, video, "02-x", 4, 5), video, "02-x"), { takes: [1, 2, 3, 5], best: 5 }, "only the numbers this script recorded");
  assert.equal(addTake(book, video, "02-x", 4, 3), book, "a take already counted is not counted again");
});

test("damaged take memory reads as empty; only the latest scripts are kept", () => {
  for (const bad of ["", "{", "[]", "null", '{"videos":5}', '{"videos":{"a":{"scenes":{"b":{"takes":"x"}}}}}', '{"videos":{"a":{"scenes":{"b":{"takes":[0,-1,"2"]}}}}}']) {
    assert.deepEqual(takesFor(readTakes(bad), "a", "b"), { takes: [], best: 0 }, bad);
  }
  let book = readTakes(null);
  for (let i = 0; i < 30; i++) book = addTake(book, `v${i}`, "01-a", i);
  assert.ok(Object.keys(book.videos).length <= 20, "older scripts are let go");
  assert.deepEqual(takesFor(book, "v29", "01-a"), { takes: [1], best: 1 }, "the newest stays");
  assert.deepEqual(takesFor(book, "v0", "01-a"), { takes: [], best: 0 }, "the oldest went");
  // A scene folder's numbers never come back, even once every script that recorded them was let go.
  book = addTake(readTakes(null), "old", "05-kept", 1, 7);
  for (let i = 0; i < 25; i++) book = addTake(book, `w${i}`, "01-a", 2 + i);
  assert.ok(!Object.hasOwn(book.videos, "old"), "the old script was let go");
  assert.equal(nextTake(book, "05-kept"), 8, "the folder's take 7 is still above");
  assert.equal(nextTake(readTakes(JSON.stringify(book)), "05-kept"), 8, "also read back from the device");
  assert.equal(nextTake(readTakes('{"videos":{},"highest":{"05-kept":"7","06-x":-2}}'), "05-kept"), 1, "a damaged number is not one");
  assert.deepEqual(takesFor(readTakes('{"videos":{"a":{"at":1,"scenes":{"b":{"takes":[4,2,4],"best":9}}}}}'), "a", "b"), { takes: [2, 4], best: 4 }, "sorted, once each; a best not taken is the newest");
});

test("the light shows the take as the chosen mockup does", () => {
  // No take yet: take 1, no star.
  assert.deepEqual(takeView({ takes: [], best: 0 }, 0, false), { take: 1, star: "none" });
  // No take of this script yet, but the folder has takes from another: the take R records next.
  assert.deepEqual(takeView({ takes: [], best: 0 }, 0, false, 4), { take: 4, star: "none" });
  // While recording: the take being recorded, no star.
  assert.deepEqual(takeView({ takes: [1, 2], best: 2 }, 0, true), { take: 3, star: "none" });
  // After takes: the newest, starred when it is the best.
  assert.deepEqual(takeView({ takes: [1, 2], best: 2 }, 0, false), { take: 2, star: "on" });
  assert.deepEqual(takeView({ takes: [1, 2], best: 1 }, 0, false), { take: 2, star: "off" });
  assert.deepEqual(takeView({ takes: [4, 6], best: 6 }, 0, false, 7), { take: 6, star: "on" });
  // An older take picked on the rail; a number this script never recorded is not.
  assert.deepEqual(takeView({ takes: [1, 2, 3], best: 3 }, 1, false), { take: 1, star: "off" });
  assert.deepEqual(takeView({ takes: [1, 2, 3], best: 1 }, 1, false), { take: 1, star: "on" });
  assert.deepEqual(takeView({ takes: [4, 6], best: 6 }, 5, false, 7), { take: 6, star: "on" });
  assert.deepEqual(takeView({ takes: [1, 2, 3], best: 3 }, 1, true), { take: 4, star: "none" }, "recording shows the new take");
});

// ---------- the link's state ----------

test("one missed try is not 'not found'; several in a row are", () => {
  assert.deepEqual(obsAfterMiss("connecting", 0), { state: "connecting", misses: 1, retry: 0 });
  assert.deepEqual(obsAfterMiss("on", 0), { state: "reconnecting", misses: 1, retry: 0 });
  assert.deepEqual(obsAfterMiss("reconnecting", 1), { state: "reconnecting", misses: 2, retry: 1 });
  assert.deepEqual(obsAfterMiss("reconnecting", 2), { state: "lost", misses: 3, retry: -1 });
  assert.deepEqual(obsAfterMiss("lost", 3), { state: "lost", misses: 4, retry: -1 });
});

test("the password answer is OBS's own: base64 sha256 of the secret and salt, then with the challenge", async () => {
  const sha = (s) => createHash("sha256").update(s).digest("base64");
  const auth = { salt: "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=", challenge: "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=" };
  assert.equal(await obsAuth("made-up-test-secret", auth, webcrypto.subtle), sha(sha("made-up-test-secret" + auth.salt) + auth.challenge));
});

test("OBS without a password: a take sets the name, records, gives OBS its own name back, and stops", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  assert.equal(l.state, "connecting");
  await until(() => l.state === "on" && !l.asking && obs.requests("GetProfileParameter").length === 1);
  assert.equal(l.recording, false);
  const name = takeName(sceneOf("2 · What it really costs"), 3);
  assert.equal(await l.start(name), true);
  assert.deepEqual([l.recording, l.pending], [false, name], "OBS took the start: recording only once OBS says so");
  await until(() => l.recording);
  assert.deepEqual([l.take, l.pending, obs.record.active], [name, "", true]);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\02-what-it-really-costs\\scene-02-what-it-really-costs-take-03.mkv", "OBS records under the scene and take name");
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.ok(l.since > 0, "the timer has a start");
  // The order OBS was told: its name read once on connecting (none of ours left there), then read again,
  // the take's set, record, its own put back (still in the take's turn, so no other tab's name can be there).
  const sets = obs.requests("SetProfileParameter").map((d) => d.requestData.parameterValue);
  assert.deepEqual(sets, [name, "%CCYY-%MM-%DD %hh-%mm-%ss"]);
  assert.deepEqual(obs.requests().map((d) => d.requestType).filter((x) => x !== "GetRecordStatus"), ["GetProfileParameter", "GetProfileParameter", "SetProfileParameter", "StartRecord", "SetProfileParameter"]);
  assert.equal(obs.seen.find((m) => m.op === 1).d.eventSubscriptions & 64, 64, "it hears OBS's recording events");
  assert.equal(await l.start(name), false, "a second start while recording does nothing");
  obs.stopLag = 200;
  assert.equal(await l.stop(), true);
  // OBS took the stop but is still finishing the file: the take goes on until OBS says it stopped.
  assert.deepEqual([l.recording, l.stopping, l.take], [true, true, name]);
  assert.deepEqual(ended, [], "not stopped before OBS says so");
  assert.equal(await l.stop(), true, "a second stop while stopping is taken, and sends nothing");
  assert.equal(obs.requests("StopRecord").length, 1);
  await until(() => !obs.record.active);
  await until(() => ended.length === 1);
  assert.deepEqual([l.recording, l.stopping, l.take], [false, false, null]);
  assert.deepEqual(ended, [name], "the take counts once");
  await sleep(50);
  assert.deepEqual(ended, [name], "OBS's stopped event does not count it again");
  l.turn(false);
  assert.equal(l.state, "off");
  await until(() => obs.clients() === 0);
});

test("OBS with a password: the right one connects and is never sent itself", async (t) => {
  const secret = "made-up-test-secret";
  const obs = await startObsStandin({ password: secret });
  t.after(() => obs.stop());
  const { l } = link(obs, { password: secret });
  await until(() => l.state === "on");
  assert.equal(JSON.stringify(obs.seen).includes(secret), false, "the password itself never goes over the wire");
  l.turn(false);
});

test("OBS with a password: a wrong one says so and does not keep trying", async (t) => {
  const obs = await startObsStandin({ password: "made-up-test-secret" });
  t.after(() => obs.stop());
  const { l } = link(obs, { password: "not-it" });
  await until(() => l.state === "wrong");
  await sleep(300);
  assert.equal(l.state, "wrong");
  assert.equal(obs.connections, 1, "a refused password is not tried again by itself");
  assert.equal(await l.start("scenes/01-a/scene-01-a-take-01"), false, "no take without a connection");
  // A new password tries again.
  l.turn(true, "made-up-test-secret");
  await until(() => l.state === "on");
  l.turn(false);
});

test("OBS with a password and none typed: asks for the password", async (t) => {
  const obs = await startObsStandin({ password: "made-up-test-secret" });
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "password");
  await sleep(300);
  assert.equal(l.state, "password");
  assert.equal(obs.connections, 1);
  assert.equal(obs.seen.some((m) => m.op === 1), false, "nothing is sent without a password");
  l.turn(false);
});

test("no OBS: tries again, then says not found, and keeps looking without stopping anything", async (t) => {
  const free = createServer();
  await new Promise((ok) => { free.listen(0, "127.0.0.1", ok); });
  const port = free.address().port;
  await new Promise((ok) => { free.close(ok); });
  const changes = [];
  const l = obsLink({ WebSocket, subtle: webcrypto.subtle, url: `ws://127.0.0.1:${port}`, delays: FAST, changed: () => changes.push(l.state) });
  links.add(l);
  l.turn(true, "");
  await until(() => l.state === "lost");
  assert.deepEqual([...new Set(changes)], ["connecting", "lost"], "one miss keeps connecting; three say not found");
  assert.equal(await l.start("scenes/01-a/scene-01-a-take-01"), false);
  assert.equal(await l.stop(), false);
  // OBS opens on that port: the usual look finds it.
  const obs = await startObsStandin({ port });
  t.after(() => obs.stop());
  await until(() => l.state === "on");
  l.turn(false);
});

test("TOOLS-541: a new address connects afresh there, and the old OBS is let go", async (t) => {
  const first = await startObsStandin();
  const other = await startObsStandin();
  t.after(() => { first.stop(); other.stop(); });
  const { l, changes } = link(first);
  await until(() => l.state === "on");
  assert.equal(first.clients(), 1);
  l.turn(true, "", `ws://127.0.0.1:${other.port}`);
  assert.equal(changes.at(-1), "connecting", "a fresh connect, said at once");
  await until(() => l.state === "on" && other.connections === 1);
  await until(() => first.clients() === 0);
  assert.equal(first.connections, 1, "the old address is not tried again");
  // A drop at the new address reconnects there, not at the first one.
  other.drop();
  await until(() => other.connections === 2 && l.state === "on");
  assert.equal(first.connections, 1);
  // Turned off and on again without an address: it stays where it was told last.
  l.turn(false);
  l.turn(true, "");
  await until(() => other.connections === 3 && l.state === "on");
  assert.equal(first.connections, 1);
  l.turn(false);
});

test("TOOLS-541: a browser that refuses to open the connection says it blocked it", async () => {
  // Refuses the LAN address as insecure; anything else fails the ordinary way (nothing there).
  class Refused { constructor(url) { throw url.includes("192.168.") ? Object.assign(new Error("insecure"), { name: "SecurityError" }) : new Error("no"); } }
  const l = obsLink({ WebSocket: Refused, url: "ws://192.168.1.20:4455", delays: FAST });
  links.add(l);
  l.turn(true, "");
  await until(() => l.state === "lost");
  assert.equal(l.blocked, true);
  assert.equal(obsReason(l, "granted"), "blocked");
  l.turn(true, "", "ws://127.0.0.1:1");
  assert.equal(l.blocked, false, "a fresh connect forgets it");
  l.turn(false);
});

test("a take OBS stopped while the connection was down never shows as recording while OBS's first answer after the reconnect is on its way", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const shown = []; // what the page could draw at each change after the drop: state and recording
  let dropped = false;
  let made = null;
  const { l, ended } = made = link(obs, { changed: () => { if (dropped) shown.push([made.l.state, made.l.recording]); } });
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 4);
  await l.start(name);
  await until(() => l.recording);
  obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 300 } : null); // within the usual wait
  const asked = obs.requests("GetRecordStatus").length;
  dropped = true;
  obs.drop();
  obs.press(false); // nobody hears it: the connection is down
  await until(() => l.state === "reconnecting");
  await until(() => obs.requests("GetRecordStatus").length > asked && obs.clients() === 1); // connected again; OBS's answer is on its way
  await sleep(150);
  assert.notEqual(l.state, "on", "not shown as connected before OBS said whether it records");
  await until(() => l.state === "on" && !l.recording);
  assert.deepEqual(shown.filter(([state, recording]) => state === "on" && recording), [], "never on and recording after the drop");
  assert.deepEqual(ended, [name]);
  // A take recording on when OBS answers: shown as recording again, with its time from OBS's start.
  obs.answer = null;
  const two = takeName(sceneOf("3 · The fix"), 5);
  await l.start(two);
  await until(() => l.recording);
  const since = l.since;
  obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 300 } : null);
  obs.drop();
  await until(() => l.state === "reconnecting");
  await until(() => l.state === "on");
  assert.deepEqual([l.recording, l.take], [true, two]);
  assert.ok(Math.abs(l.since - since) < 100, "the time still counts from when OBS began");
  l.turn(false);
});

test("OBS's first answer after a reconnect never comes: the link keeps reconnecting, asks again after the usual wait, and is on once OBS answers", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const shown = [];
  let dropped = false;
  let made = null;
  const { l, ended } = made = link(obs, { changed: () => { if (dropped) shown.push([made.l.state, made.l.recording]); } });
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 6);
  await l.start(name);
  await until(() => l.recording);
  const asked = obs.requests("GetRecordStatus").length;
  let silent = 1; // the first ask after the reconnect is never answered
  obs.answer = (type) => (type === "GetRecordStatus" && silent-- > 0 ? { silent: true } : null);
  dropped = true;
  obs.drop();
  obs.press(false);
  await until(() => obs.requests("GetRecordStatus").length === asked + 1);
  await sleep(FAST.wait / 2);
  assert.equal(l.state, "reconnecting", "still reconnecting while OBS has not answered");
  await until(() => obs.requests("GetRecordStatus").length >= asked + 2, 3 * FAST.wait); // asked again after the usual wait
  await until(() => l.state === "on" && !l.recording);
  assert.deepEqual(shown.filter(([state, recording]) => state === "on" && recording), [], "never on and recording after the drop");
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("R while OBS's first answer after a reconnect is on its way: the stop goes to OBS at once, and the take ends as recorded", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs, { delays: { ...FAST, wait: 2000 } }); // room for a slow first answer
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 7);
  await l.start(name);
  await until(() => l.recording);
  const asked = obs.requests("GetRecordStatus").length;
  const stops = obs.requests("StopRecord").length;
  obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 1000 } : null);
  obs.drop();
  await until(() => obs.requests("GetRecordStatus").length > asked && obs.clients() === 1);
  assert.notEqual(l.state, "on");
  assert.equal(await l.stop(), true, "a take of ours is stopped");
  await until(() => obs.requests("StopRecord").length === stops + 1, 500); // well before OBS's first answer
  await until(() => ended.length === 1);
  assert.deepEqual([ended, recorded, obs.record.active], [[name], [true], false]);
  await until(() => l.state === "on" && !l.recording);
  // And the same while OBS stopped the take during the drop: the take ends, nothing records.
  obs.answer = null;
  const two = takeName(sceneOf("3 · The fix"), 8);
  await l.start(two);
  await until(() => l.recording);
  const asked2 = obs.requests("GetRecordStatus").length;
  obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 300 } : null);
  obs.drop();
  obs.press(false);
  await until(() => obs.requests("GetRecordStatus").length > asked2 && obs.clients() === 1);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 2);
  assert.deepEqual([ended[1], obs.record.active], [two, false]);
  await until(() => l.state === "on" && !l.recording && !l.stopping);
  l.turn(false);
});

test("a password typed again while OBS records: the link stays connecting (never reconnecting, never shown as recording) until OBS's first answer", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const shown = [];
  let watching = false;
  let made = null;
  const { l } = made = link(obs, { changed: () => { if (watching) shown.push([made.l.state, made.l.recording]); } });
  await until(() => l.state === "on");
  await l.start(takeName(sceneOf("3 · The fix"), 9));
  await until(() => l.recording);
  const asked = obs.requests("GetRecordStatus").length;
  obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 300 } : null);
  watching = true;
  l.turn(true, "made-up-test-secret");
  await until(() => obs.requests("GetRecordStatus").length > asked);
  await sleep(150);
  assert.equal(l.state, "connecting", "still connecting while OBS's first answer is on its way");
  await until(() => l.state === "on");
  assert.equal(l.recording, true, "OBS still records the take");
  assert.deepEqual([...new Set(shown.map(([state]) => state))], ["connecting", "on"], "never reconnecting");
  assert.equal(shown.findIndex(([state, recording]) => state === "on" && recording), shown.findIndex(([state]) => state === "on"), "on and recording together, once OBS answered");
  l.turn(false);
});

test("a dropped connection mid-take reconnects by itself and the take goes on", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, changes } = link(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 1);
  await l.start(name);
  await until(() => obs.record.active);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(l.take, name, "the take is kept while it reconnects");
  await until(() => l.state === "on");
  assert.equal(l.recording, true, "still recording after the reconnect");
  assert.ok(changes.includes("reconnecting"));
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("a take OBS stopped while the connection was down counts once it is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 2);
  await l.start(name);
  await until(() => l.recording); // OBS said it records the take
  obs.drop();
  obs.press(false);
  await until(() => l.state === "on" && !l.recording);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("a recording started or stopped in OBS itself shows, but is no take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.press(true);
  await until(() => l.recording);
  assert.equal(l.take, null);
  obs.press(false);
  await until(() => !l.recording);
  assert.deepEqual(ended, []);
  // Our take stopped in OBS itself still counts.
  const name = takeName(sceneOf("1 · Hook"), 1);
  await l.start(name);
  await until(() => obs.record.active);
  obs.press(false);
  await until(() => ended.length === 1 && !l.recording);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("OBS refusing to record says so on the light and leaves OBS's own name as it was", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { ok: false, code: 500, comment: "No output." } : null);
  assert.equal(await l.start(takeName(sceneOf("1 · Hook"), 1)), false);
  assert.equal(l.recording, false);
  assert.equal(l.problem, "start");
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss"); // going back, not waited for by the start
  assert.deepEqual(ended, []);
  obs.answer = null;
  assert.equal(await l.start(takeName(sceneOf("1 · Hook"), 1)), true);
  assert.equal(l.problem, "", "a take that starts clears it");
  await l.stop();
  l.turn(false);
});

test("an OBS name left from a take that never finished is not kept as OBS's own", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.record.format = "scenes/01-hook/scene-01-hook-take-04";
  const { l } = link(obs);
  await until(() => l.state === "on");
  await l.start(takeName(sceneOf("1 · Hook"), 5));
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  await l.stop();
  l.turn(false);
});

test("a take's name left in OBS by a tab closed while the take waited goes back once the link connects with nothing of ours waiting", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.record.format = takeName(sceneOf("3 · Left behind"), 2); // the tab before was closed before OBS began that take
  const { l } = link(obs);
  await until(() => l.state === "on");
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  // A person's own format is left alone.
  obs.record.format = "my own %CCYY";
  l.turn(false);
  l.turn(true);
  await until(() => l.state === "on");
  await sleep(100);
  assert.equal(obs.record.format, "my own %CCYY");
  l.turn(false);
});

test("a name the person sets in OBS stays when the answer to a put-back got lost with the connection", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.record.format = takeName(sceneOf("3 · Left behind"), 2);
  let done = false;
  obs.answer = (type) => {
    if (type !== "SetProfileParameter") return null;
    obs.record.format = "%CCYY-%MM-%DD %hh-%mm-%ss";
    done = true;
    return { silent: true };
  };
  const { l } = link(obs);
  await until(() => done);
  l.turn(false);
  obs.answer = null;
  obs.record.format = "my own %CCYY";
  l.turn(true);
  await until(() => l.state === "on");
  await sleep(100);
  assert.equal(obs.record.format, "my own %CCYY");
  l.turn(false);
});

test("a start OBS never answers fails in time; the take's name stays while OBS may still begin, and a stop calls the take off", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  const name = takeName(sceneOf("1 · Hook"), 1);
  assert.equal(await l.start(name), false);
  assert.equal(l.problem, "start");
  await sleep(FAST.wait * 2 + 100);
  assert.deepEqual([l.maybe, l.recording, obs.record.format], [name, false, name], "OBS may still begin it: the take's name stays in OBS");
  assert.ok(obs.requests("GetRecordStatus").length >= 3, "OBS is asked again whether it records");
  assert.equal(await l.stop(), true, "a stop calls the take off");
  await until(() => ended.length === 1 && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.deepEqual([ended, l.maybe, l.recording, l.stopping, l.problem], [[name], "", false, false, ""], "the take is over, and OBS's own name is back");
  assert.deepEqual(recorded, [false], "OBS recorded nothing: the take is called off, never read out as stopped");
  l.turn(false);
});

test("turning the link off gives up a take whose start got no answer: OBS's own name goes back once the link is on again", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  const name = takeName(sceneOf("1 · Hook"), 2);
  assert.equal(await l.start(name), false);
  assert.equal(l.maybe, name);
  l.turn(false);
  assert.equal(l.maybe, "", "the page is no longer told OBS may be recording it");
  obs.answer = null;
  l.turn(true, "");
  await until(() => l.state === "on" && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.deepEqual([l.recording, l.maybe], [false, ""]);
  l.turn(false);
});

// ---------- counting takes: every name OBS may have used is counted, once ----------

function counting(obs) {
  const began = [];
  return { began, ...link(obs, { began: (name) => began.push(name) }) };
}

test("a take counts once, as soon as OBS takes the start", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began } = counting(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("1 · Hook"), 1);
  assert.equal(await l.start(name), true);
  assert.deepEqual(began, [name]);
  await until(() => obs.record.active);
  await sleep(50);
  assert.deepEqual(began, [name], "OBS's started event does not count it again");
  await l.stop();
  obs.answer = (type) => (type === "StartRecord" ? { ok: false, code: 500, comment: "No output." } : null);
  assert.equal(await l.start(takeName(sceneOf("1 · Hook"), 2)), false);
  assert.deepEqual(began, [name], "a start OBS refused made no file: not counted");
  l.turn(false);
});

test("a take whose start OBS confirmed by its event counts, even when the answer is lost to a drop", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  // OBS starts recording and says so, then the connection drops before it answers the request.
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    obs.press(true);
    setTimeout(() => obs.drop(), 10);
    return { silent: true };
  };
  const name = takeName(sceneOf("2 · Middle"), 1);
  assert.equal(await l.start(name), true, "OBS said it started: the take is on");
  assert.deepEqual(began, [name]);
  obs.answer = null;
  await until(() => l.state === "on" && l.recording);
  assert.equal(l.take, name, "back on, it is still our take");
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("a start whose answer never comes is counted, so its name is never used twice; back on, a running one is the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  // OBS starts recording, but neither its event nor its answer gets through before the drop.
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    obs.record.active = true;
    obs.record.startedAt = Date.now();
    setTimeout(() => obs.drop(), 10);
    return { silent: true };
  };
  const name = takeName(sceneOf("2 · Middle"), 2);
  assert.equal(await l.start(name), false);
  assert.deepEqual(began, [name], "OBS may have started it: counted");
  obs.answer = null;
  await until(() => l.state === "on" && l.recording);
  assert.equal(l.take, name, "OBS was recording it after all");
  assert.equal(l.problem, "", "and the light no longer says it didn't start");
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("a stop asked while a start gets no answer before a drop still stops the take once OBS is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  // OBS starts recording, but neither its event nor its answer gets through; the stop comes meanwhile.
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    obs.record.active = true;
    obs.record.startedAt = Date.now();
    setTimeout(() => obs.drop(), 60);
    return { silent: true };
  };
  const name = takeName(sceneOf("2 · Middle"), 3);
  const started = l.start(name);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(await l.stop(), true, "the stop is taken while the take is starting");
  assert.equal(await started, false);
  assert.deepEqual(began, [name]);
  obs.answer = null;
  await until(() => obs.requests("StopRecord").length === 1);
  await until(() => !obs.record.active && ended.length === 1);
  assert.deepEqual(ended, [name], "the take stopped once OBS was back");
  assert.equal(l.recording, false);
  l.turn(false);
});

test("a stop asked while a take is still starting stops it as soon as it has started", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { delay: 150 } : null);
  const name = takeName(sceneOf("3 · End"), 1);
  const started = l.start(name);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(l.starting, name, "the take is starting");
  assert.equal(await l.stop(), true, "the stop is taken");
  assert.equal(await started, true);
  assert.deepEqual(began, [name], "OBS took it, so it counts");
  await until(() => ended.length === 1 && !obs.record.active);
  assert.equal(l.recording, false);
  assert.equal(obs.requests("StopRecord").length, 1, "OBS was told to stop");
  assert.deepEqual(ended, [name]);
  assert.equal(l.starting, "");
  // Asked before OBS was told to record: it never records.
  obs.answer = (type) => (type === "GetProfileParameter" ? { delay: 100 } : null);
  const second = l.start(takeName(sceneOf("3 · End"), 2));
  await until(() => l.starting);
  await l.stop();
  assert.equal(await second, false);
  assert.equal(obs.requests("StartRecord").length, 1, "no second StartRecord");
  assert.equal(l.problem, "", "not a trouble: it was called off");
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.deepEqual(began, [name]);
  l.turn(false);
});

test("the next take number stays above every take of that scene folder, also under an older version of the script", () => {
  let book = readTakes(null);
  assert.equal(nextTake(book, "02-x"), 1);
  book = addTake(book, "old-script", "02-x", 1);
  book = addTake(book, "old-script", "02-x", 2);
  book = addTake(book, "other", "03-y", 3);
  // A title fixed in another section: a new video key, the same folder on disk.
  assert.deepEqual(takesFor(book, "new-script", "02-x").takes, []);
  assert.equal(nextTake(book, "02-x"), 3, "never take-01 again: that file is there");
  assert.equal(nextTake(book, "03-y"), 2);
  book = addTake(book, "new-script", "02-x", 4, nextTake(book, "02-x"));
  assert.deepEqual(takesFor(book, "new-script", "02-x"), { takes: [3], best: 3 }, "the rail shows only this script's take, not the old version's");
  assert.equal(nextTake(book, "02-x"), 4);
  // Back to the old version: its next take is still above the new one's.
  book = addTake(book, "old-script", "02-x", 5, nextTake(book, "02-x"));
  assert.deepEqual(takesFor(book, "old-script", "02-x"), { takes: [1, 2, 4], best: 4 });
  assert.deepEqual(starTake(book, "old-script", "02-x", 3), book, "another script's take cannot be starred here");
});

test("TOOLS-500: best-takes.md's Updated time is the script's last take or star, the same each time it is read", () => {
  let book = readTakes(null);
  assert.equal(bestUpdated(book, "a"), 0, "a script with no takes has no time");
  book = addTake(addTake(book, "a", "02-x", 10, 1), "a", "03-y", 20, 1);
  assert.equal(bestUpdated(book, "a"), 20, "the last take");
  book = addTake(book, "a", "02-x", 30, 2);
  book = starTake(book, "a", "02-x", 1, 50);
  assert.equal(bestUpdated(book, "a"), 50, "a star given after the last take moves it");
  assert.equal(bestUpdated(readTakes(JSON.stringify(book)), "a"), 50, "kept on the device, so opening the script again gives the same time");
  assert.equal(bestUpdated(book, "b"), 0, "another script's takes do not count");
});

test("a scene folder shared by two scripts has one favourite on disk: the take starred or recorded last, whichever script is open", () => {
  let book = readTakes(null);
  assert.equal(folderBest(book, "02-x"), 0, "no takes, no favourite");
  book = addTake(book, "a", "02-x", 10, 1);
  book = addTake(book, "b", "02-x", 20, 2);
  assert.equal(folderBest(book, "02-x"), 2, "the newest take of the folder");
  book = starTake(book, "a", "02-x", 1, 30);
  assert.equal(folderBest(book, "02-x"), 1, "starred later under the other script");
  assert.deepEqual(takesFor(book, "b", "02-x"), { takes: [2], best: 2 }, "each script keeps its own star on the rail");
  assert.equal(folderBest(readTakes(JSON.stringify(book)), "02-x"), 1, "kept on the device");
  book = addTake(book, "b", "02-x", 40, 3);
  assert.equal(folderBest(book, "02-x"), 3, "a newer take carries it again");
  assert.equal(folderBest(book, "03-y"), 0);
  // A book from before: no times, the favourite does not depend on the script open.
  const old = readTakes('{"videos":{"a":{"at":5,"scenes":{"02-x":{"takes":[1],"best":1}}},"b":{"at":9,"scenes":{"02-x":{"takes":[2],"best":2}}}}}');
  assert.equal(folderBest(old, "02-x"), 2, "the script recorded last");
  // The script holding the favourite is let go (more scripts than TAKES_KEPT record elsewhere): it stays.
  let many = starTake(addTake(addTake(readTakes(null), "a", "02-x", 1, 1), "b", "02-x", 2, 2), "a", "02-x", 1, 3);
  for (let i = 0; i < TAKES_KEPT; i++) many = addTake(many, `other${i}`, "05-z", 10 + i, i + 1);
  assert.equal(Object.hasOwn(many.videos, "a"), false, "the script that starred it was let go");
  assert.equal(folderBest(many, "02-x"), 1, "the folder's favourite does not move to the other script's take");
  assert.equal(folderBest(readTakes(JSON.stringify(many)), "02-x"), 1, "kept on the device");
});

test("a script's file name is kept with its takes, so the same script opened again with no name finds its folder", () => {
  let book = addTake(readTakes(null), "v", "melapress/02-x", 1, 1, "Melapress Black Friday");
  assert.equal(nameOf(book, "v"), "Melapress Black Friday");
  book = starTake(book, "v", "melapress/02-x", 1, 2);
  book = addTake(book, "v", "melapress/03-y", 3, 2);
  assert.equal(nameOf(readTakes(JSON.stringify(book)), "v"), "Melapress Black Friday", "kept through a star, a take with no name given, and the device");
  assert.equal(nameOf(book, "other"), "");
  assert.equal(nameOf(addTake(readTakes(null), "w", "02-x", 1), "w"), "", "no name, none kept");
  assert.equal(nameOf(readTakes('{"videos":{"v":{"at":1,"name":5,"scenes":{"b":{"takes":[1]}}}}}'), "v"), "", "a damaged name is none");
});

test("a take started straight after a stop waits until OBS has really stopped, then records", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.stopLag = 300; // OBS answers StopRecord before the recording has finished stopping
  const { l, began } = counting(obs);
  await until(() => l.state === "on");
  const first = takeName(sceneOf("2 · Middle"), 1);
  assert.equal(await l.start(first), true);
  // OBS said it started (its own file name is back): a stop now goes to OBS at once.
  await until(() => obs.record.active && l.recording && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.equal(await l.stop(), true);
  assert.equal(obs.requests("StopRecord").length, 1);
  const second = takeName(sceneOf("2 · Middle"), 2);
  assert.equal(await l.start(second), true, "the redo records");
  assert.equal(l.problem, "");
  await until(() => obs.record.active);
  assert.match(obs.record.path, /take-02\.mkv$/);
  assert.equal(obs.requests("StartRecord").length, 2, "never refused as still running");
  assert.deepEqual(began, [first, second]);
  // OBS's own file name is back after the redo too, and stays (the stop's put-back never undoes the redo's).
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(obs.record.format, "%CCYY-%MM-%DD %hh-%mm-%ss");
  l.turn(false);
});

test("a stop asked while the connection is down goes to OBS once it is back, if OBS still records the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("3 · The fix"), 4);
  await l.start(name);
  await until(() => obs.record.active && l.recording);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true, "taken while the connection is down (the reader moved to another scene)");
  assert.deepEqual([l.recording, l.stopping, l.take], [true, true, name], "Stopping shows while the stop waits for OBS");
  await until(() => obs.requests("StopRecord").length === 1);
  await until(() => !obs.record.active && ended.length === 1);
  assert.deepEqual(ended, [name]);
  assert.equal(l.recording, false);
  l.turn(false);
});

test("a stop slower than the usual wait: OBS is asked, and the take ends only once OBS no longer records", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.stopLag = 1000; // FAST.wait is 400
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const first = takeName(sceneOf("2 · Middle"), 1);
  await l.start(first);
  await until(() => obs.record.active && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  const asked = obs.requests("GetRecordStatus").length;
  assert.equal(await l.stop(), true);
  const second = l.start(takeName(sceneOf("2 · Middle"), 2));
  await sleep(600);
  assert.ok(obs.requests("GetRecordStatus").length > asked, "OBS was asked after the usual wait");
  assert.deepEqual([l.recording, l.stopping, ended], [true, true, []], "still stopping while OBS records");
  assert.equal(obs.requests("StartRecord").length, 1, "the next take still waits");
  await until(() => ended.length === 1);
  assert.deepEqual(ended, [first]);
  assert.equal(await second, true, "the next take records once OBS has stopped");
  await until(() => obs.record.active);
  assert.match(obs.record.path, /take-02\.mkv$/);
  l.turn(false);
});

test("a start not answered on a connection still up is settled at once: OBS's own later recording is never taken for it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  const name = takeName(sceneOf("4 · Late"), 1);
  const started = l.start(name);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(await l.stop(), true, "a stop asked while it starts");
  assert.equal(await started, false);
  assert.deepEqual(began, [name], "OBS may have used the name: counted");
  await until(() => obs.requests("GetRecordStatus").length >= 2); // once at connect, once to settle
  await sleep(50);
  obs.answer = null;
  obs.press(true); // recorded later in OBS itself
  await until(() => l.recording);
  await sleep(50);
  assert.equal(l.take, null, "not taken for the take that never started");
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.equal(obs.record.active, true);
  obs.press(false);
  await until(() => !l.recording);
  assert.deepEqual(ended, []);
  // The same, but OBS did record the take: it is the take, and the stop asked goes to OBS.
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    obs.record.active = true;
    obs.record.startedAt = Date.now();
    return { silent: true };
  };
  const other = takeName(sceneOf("4 · Late"), 2);
  const again = l.start(other);
  await until(() => obs.requests("StartRecord").length === 2);
  await l.stop();
  assert.equal(await again, false);
  obs.answer = null;
  await until(() => obs.requests("StopRecord").length === 1 && !obs.record.active && ended.length === 1);
  assert.deepEqual(ended, [other]);
  assert.equal(l.problem, "", "no trouble shown for a take that did record");
  l.turn(false);
});

test("turning the link off mid-take leaves OBS recording", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  await l.start(takeName(sceneOf("1 · Hook"), 1));
  await until(() => obs.record.active && l.recording);
  l.turn(false);
  await until(() => obs.clients() === 0);
  assert.equal(obs.requests("StopRecord").length, 0, "OBS was not told to stop");
  assert.equal(obs.record.active, true, "OBS goes on recording");
  assert.deepEqual([l.state, l.recording], ["off", false]);
});

test("TOOLS-659: a take left recording when the link was turned off ends once, when OBS says it has stopped", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const name = takeName(sceneOf("1 · Hook"), 1);
  const leave = async (l) => {
    await until(() => l.state === "on");
    await l.start(name);
    await until(() => l.recording);
    l.turn(false);
    await until(() => obs.clients() === 0);
  };

  // Stopped in OBS while the link was off: known at the reconnect.
  const one = link(obs);
  await leave(one.l);
  obs.press(false);
  await sleep(50);
  assert.deepEqual(one.ended, [], "with the link off nobody knows that OBS stopped");
  one.l.turn(true, "");
  await until(() => one.l.state === "on");
  assert.deepEqual([one.ended, one.recorded], [[name], [true]]);
  one.l.turn(false);

  // Still recording at the reconnect: over only once OBS says it stopped.
  const two = link(obs);
  await leave(two.l);
  two.l.turn(true, "");
  await until(() => two.l.state === "on" && two.l.recording);
  await sleep(50);
  assert.deepEqual(two.ended, [], "OBS still records it");
  obs.press(false);
  await until(() => !two.l.recording);
  assert.deepEqual([two.ended, two.recorded], [[name], [true]]);
  two.l.turn(false);

  // Another recording begun in OBS itself meanwhile looks the same from here: told once that one stops.
  const three = link(obs);
  await leave(three.l);
  obs.press(false);
  obs.press(true);
  three.l.turn(true, "");
  await until(() => three.l.state === "on" && three.l.recording);
  assert.deepEqual(three.ended, []);
  obs.press(false);
  await until(() => !three.l.recording);
  assert.deepEqual(three.ended, [name], "told once");
  three.l.turn(false);
});

test("TOOLS-658: a link just turned on does not know whether OBS records until OBS says so, a try fails, or a short wait is over", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.answer = (type) => (type === "GetRecordStatus" ? { late: 150 } : null);
  const { l } = link(obs);
  assert.equal(l.asking, true);
  await sleep(100);
  assert.equal(l.asking, true, "connected is not yet an answer");
  await until(() => !l.asking, 400);
  l.turn(false);
  assert.equal(l.asking, false);

  obs.answer = (type) => (type === "GetRecordStatus" ? { silent: true } : null);
  l.turn(true, "");
  await sleep(500);
  assert.equal(l.asking, true);
  await until(() => !l.asking, 400); // `first`
  l.turn(false);

  const server = createServer();
  await new Promise((done) => { server.listen(0, "127.0.0.1", done); });
  const { port } = server.address();
  await new Promise((done) => { server.close(done); });
  const gone = link({ port });
  await until(() => !gone.l.asking, 400); // OBS not running: the first try fails at once
  assert.equal(gone.l.state, "connecting", "it goes on looking for OBS");
  gone.l.turn(false);

  const locked = await startObsStandin({ password: "made-up" });
  t.after(() => locked.stop());
  const shut = link(locked);
  await until(() => shut.l.state === "password");
  assert.equal(shut.l.asking, false, "without the password OBS never answers");
  shut.l.turn(true, "wrong");
  await until(() => shut.l.state === "wrong");
  assert.equal(shut.l.asking, false);
  shut.l.turn(false);
});

test("TOOLS-658: OBS, back after a drop while nothing recorded, may record by now: not known until it answers, or for the same short wait", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs, { delays: { ...FAST, first: 500 } });
  await until(() => l.state === "on" && !l.asking);
  const back = async (answer) => {
    obs.answer = (type) => (type === "GetRecordStatus" ? answer : null);
    const { connections } = obs;
    obs.drop();
    await until(() => l.state === "reconnecting");
    assert.equal(l.asking, false, "free while OBS is not there");
    obs.press(answer.late > 0);
    await until(() => obs.connections > connections && l.asking);
  };

  await back({ late: 300 });
  await sleep(150);
  assert.deepEqual([l.asking, l.recording], [true, false], "OBS records, and has not said so yet");
  await until(() => !l.asking);
  assert.equal(l.recording, true, "known together with its answer");
  obs.press(false);
  await until(() => !takeRuns(l));

  await back({ silent: true });
  await sleep(300);
  assert.equal(l.asking, true);
  await until(() => !l.asking, 400); // `first`, from this reconnect on

  await back({ silent: true });
  obs.drop();
  await until(() => !l.asking, 300); // gone again

  obs.answer = null;
  await until(() => l.state === "on" && !l.asking);
  l.turn(false);
  assert.equal(l.asking, false);
});

test("TOOLS-658: a recording OBS begins by itself counts from its first word until it records, gives up, or neither comes", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on" && !l.asking);
  assert.equal(takeRuns(l), false);
  obs.sayStarting();
  await until(() => takeRuns(l), 300);
  obs.press(true);
  await until(() => l.recording);
  obs.press(false);
  await until(() => !takeRuns(l));

  obs.giveUp();
  await sleep(50);
  assert.equal(takeRuns(l), false, "OBS gave up");

  obs.sayStarting();
  await until(() => takeRuns(l), 300);
  await until(() => !takeRuns(l), 2 * FAST.wait); // neither came: OBS, asked, does not record
  obs.answer = (type) => (type === "GetRecordStatus" ? { silent: true } : null);
  obs.sayStarting();
  await until(() => takeRuns(l), 300);
  await until(() => !takeRuns(l), 3 * FAST.wait); // nor an answer

  l.turn(false);
  obs.answer = null;

  // The connection lost in between: not known until OBS, back again, says so, or counts as not found.
  const slow = link(obs, { delays: { ...FAST, wait: 150, retry: [300, 300] } }).l;
  await until(() => slow.state === "on" && !slow.asking);
  obs.sayStarting();
  await until(() => takeRuns(slow), 300);
  obs.drop();
  await sleep(220);
  assert.deepEqual([slow.state, takeRuns(slow)], ["reconnecting", true], "OBS may record while the link reconnects");
  await until(() => !takeRuns(slow), 1000);
  assert.equal(slow.state, "on");
  obs.sayStarting();
  await until(() => takeRuns(slow), 300);
  await obs.stop();
  await until(() => !takeRuns(slow));
  assert.equal(slow.state, "lost", "OBS quit");
  slow.turn(false);
});

test("TOOLS-659: only the OBS a take was left at can say it has stopped", async (t) => {
  const [a, b] = [await startObsStandin(), await startObsStandin()];
  t.after(() => Promise.all([a.stop(), b.stop()]));
  const at = (obs) => `ws://127.0.0.1:${obs.port}`;
  for (const off of [true, false]) { // turned off in between, or the address changed at once
    const name = takeName(sceneOf("1 · Hook"), off ? 1 : 2);
    const { l, ended } = link(a);
    await until(() => l.state === "on");
    await l.start(name);
    await until(() => l.recording);
    if (off) l.turn(false);
    l.turn(true, "", at(b));
    await until(() => l.state === "on");
    await sleep(50);
    assert.deepEqual([a.record.active, ended], [true, []], "the other OBS says nothing about it");
    assert.deepEqual([takeRuns(l), l.recording, l.elsewhere(name)], [false, false, true]);
    l.turn(true, "", at(a));
    await until(() => l.state === "on");
    assert.deepEqual([ended, l.recording, l.elsewhere(name)], [[], true, false]);
    a.press(false);
    await until(() => ended.length);
    assert.deepEqual([ended, l.elsewhere(name)], [[name], false]);
    l.turn(false);
  }
});

test("TOOLS-658: a recording OBS began by itself is no longer waited for once OBS, back again, wants a password or refuses the one it had", async (t) => {
  for (const [password, state] of [[null, "password"], ["old", "wrong"]]) {
    const obs = await startObsStandin({ password });
    t.after(() => obs.stop());
    const { l } = link(obs, { password: password ?? "" });
    await until(() => l.state === "on" && !l.asking);
    obs.sayStarting();
    await until(() => takeRuns(l), 300);
    obs.password = "made-up";
    obs.drop();
    await until(() => l.state === state);
    await until(() => !takeRuns(l), 3 * FAST.wait);
    l.turn(false);
  }
});

test("TOOLS-659: a take OBS never answered ends once, also when the next take took its place or the password was typed again", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const [one, two] = [1, 2].map((n) => takeName(sceneOf("1 · Hook"), n));
  const unanswered = async (l) => {
    await until(() => l.state === "on");
    obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
    await l.start(one);
    obs.answer = null;
    assert.equal(l.maybe, one);
  };

  const next = link(obs);
  await unanswered(next.l);
  await next.l.start(two);
  await until(() => next.l.recording);
  next.l.stop();
  await until(() => !next.l.recording && next.ended.length === 2);
  assert.deepEqual(next.ended, [one, two]);
  next.l.turn(false);

  let again = null;
  const onWith = []; // the takes told as ended, each time the page hears that the link is on
  again = link(obs, { changed: () => { if (again?.l.state === "on") onWith.push(again.ended.length); } });
  await unanswered(again.l);
  onWith.length = 0;
  again.l.turn(true, "");
  assert.deepEqual([again.ended, takeRuns(again.l)], [[], true], "not known until OBS answers");
  await until(() => again.l.state === "on");
  assert.ok(onWith.length && onWith.every((n) => n === 1), `never on before the take is told as ended: ${onWith}`);
  assert.deepEqual([again.ended, again.recorded, takeRuns(again.l)], [[one], [false], false]);
  again.l.turn(false);

  obs.startLag = null; // OBS takes the start and does not begin
  const taken = link(obs);
  await until(() => taken.l.state === "on");
  await taken.l.start(one);
  taken.l.turn(true, "");
  assert.equal(takeRuns(taken.l), true, "OBS may still begin it");
  await until(() => taken.l.state === "on");
  assert.deepEqual([taken.ended, takeRuns(taken.l)], [[one], false], "told once");
  taken.l.turn(false);
});

test("TOOLS-659: a take OBS had not begun, or never answered, when the link was turned off ends at the reconnect or the stop", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const name = takeName(sceneOf("1 · Hook"), 1);

  // OBS took the start and never began it.
  obs.startLag = null;
  const one = link(obs);
  await until(() => one.l.state === "on");
  await one.l.start(name);
  assert.equal(one.l.pending, name);
  one.l.turn(false);
  assert.deepEqual(one.ended, [], "OBS may still begin it");
  one.l.turn(true, "");
  await until(() => one.l.state === "on");
  assert.deepEqual([one.ended, one.recorded], [[name], [false]], "OBS says it does not record");
  one.l.turn(false);

  // The start got no answer, and OBS records at the reconnect: that may be the take.
  const two = link(obs);
  await until(() => two.l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  await two.l.start(name);
  obs.answer = null;
  assert.equal(two.l.maybe, name);
  two.l.turn(false);
  obs.press(true);
  two.l.turn(true, "");
  await until(() => two.l.state === "on" && two.l.recording);
  assert.deepEqual(two.ended, []);
  obs.press(false);
  await until(() => !two.l.recording);
  assert.deepEqual([two.ended, two.recorded], [[name], [true]]);
  two.l.turn(false);
});

test("a connection lost before OBS answered the start: the take's name stays after the reconnect, and OBS beginning then records the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => { if (type !== "StartRecord") return null; obs.answer = null; setTimeout(() => obs.drop(), 0); return { silent: true }; };
  const name = takeName(sceneOf("1 · Hook"), 1);
  assert.equal(await l.start(name), false);
  assert.deepEqual(began, [name], "OBS was asked to record: the name is used");
  await until(() => l.state === "on" && obs.clients() === 1);
  await sleep(FAST.wait + 150); // OBS was asked how things are, and asked again: it does not record yet
  assert.deepEqual([obs.record.active, obs.record.format, l.maybe], [false, name, name], "OBS may still begin the take: its name stays in OBS");
  obs.press(true); // OBS begins the recording it was asked for
  await until(() => l.recording);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\01-hook\\scene-01-hook-take-01.mkv", "the recording has the take's name");
  await until(() => obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss");
  assert.deepEqual([l.take, l.maybe, l.problem], [name, "", ""], "it is the take, and no trouble shows");
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1 && !obs.record.active);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

// ---------- a stop is held until OBS says it has stopped, also through a dropped connection ----------

const OWN_FORMAT = "%CCYY-%MM-%DD %hh-%mm-%ss";
// A take recording, OBS's own file name back in place: a stop now goes straight to OBS.
async function recordingTake(obs, l, title, take) {
  const name = takeName(sceneOf(title), take);
  assert.equal(await l.start(name), true);
  await until(() => obs.record.active && l.recording && obs.record.format === OWN_FORMAT);
  return name;
}

test("a stop lost to a dropped connection is kept: Stopping shows meanwhile, and OBS is told again once it is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "3 · The fix", 5);
  // The connection drops while OBS handles StopRecord: no answer, and OBS goes on recording.
  obs.answer = (type) => {
    if (type !== "StopRecord") return null;
    obs.answer = null;
    setTimeout(() => obs.drop(), 10);
    return { silent: true };
  };
  assert.equal(await l.stop(), true, "the stop is kept, not given up");
  assert.notEqual(l.state, "on");
  assert.deepEqual([l.recording, l.stopping, l.take, l.problem], [true, true, name, ""], "Stopping, with no trouble shown for the stop");
  await until(() => obs.requests("StopRecord").length === 2);
  await until(() => !obs.record.active && ended.length === 1);
  assert.deepEqual(ended, [name]);
  assert.deepEqual([l.state, l.recording, l.stopping, l.take], ["on", false, false, null]);
  l.turn(false);
});

test("a stop OBS took just before the connection dropped still shows Stopping, and the take ends once OBS is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.stopLag = 250; // OBS is still finishing the file when the connection drops
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "3 · The fix", 6);
  assert.equal(await l.stop(), true);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.deepEqual([l.recording, l.stopping, l.take], [true, true, name], "still Stopping through the drop");
  assert.deepEqual(ended, []);
  await until(() => ended.length === 1);
  await until(() => l.state === "on" && !obs.record.active);
  assert.deepEqual([l.recording, l.stopping, l.take], [false, false, null]);
  await sleep(350);
  assert.deepEqual(ended, [name], "counted once");
  l.turn(false);
});

test("a stop asked while OBS is not found is kept, shows Stopping, and stops the take once OBS is found again", async (t) => {
  let obs = await startObsStandin();
  t.after(() => obs.stop());
  const port = obs.port;
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "2 · Middle", 7);
  const since = obs.record.startedAt;
  await obs.stop();
  await until(() => l.state === "lost");
  assert.equal(await l.stop(), true, "taken while OBS is not found");
  assert.deepEqual([l.recording, l.stopping, l.take], [true, true, name]);
  assert.equal(await l.stop(), true, "a second press changes nothing");
  // OBS answers again, still recording that take.
  obs = await startObsStandin({ port });
  obs.record.active = true;
  obs.record.startedAt = since;
  l.retry();
  await until(() => obs.requests("StopRecord").length === 1 && !obs.record.active && ended.length === 1);
  assert.deepEqual(ended, [name]);
  await until(() => !l.recording);
  assert.deepEqual([l.state, l.stopping, l.take], ["on", false, null]);
  l.turn(false);
});

test("a status check OBS is slow to answer never ends Stopping early", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.stopLag = 1500; // FAST.wait is 400: OBS is asked at 400 and has not answered by 800
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "2 · Middle", 8);
  assert.equal(await l.stop(), true);
  obs.answer = (type) => (type === "GetRecordStatus" ? { silent: true } : null);
  await sleep(1000);
  assert.ok(obs.requests("GetRecordStatus").length >= 2, "OBS was asked");
  assert.deepEqual([l.recording, l.stopping, ended], [true, true, []], "still Stopping while OBS records");
  obs.answer = null;
  await until(() => ended.length === 1);
  assert.deepEqual(ended, [name]);
  assert.deepEqual([l.recording, l.stopping], [false, false]);
  l.turn(false);
});

test("a kept stop never stops another recording: one begun in OBS after the stop was asked is left alone", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [300, 600] } });
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "1 · Hook", 9);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true);
  // OBS had crashed. It is back, and the person records in OBS itself before the page has reconnected.
  await sleep(120);
  obs.record.active = false;
  obs.press(true);
  await until(() => l.state === "on" && ended.length === 1);
  await sleep(100);
  assert.deepEqual(ended, [name], "the take ended with the crash");
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.deepEqual([obs.record.active, l.recording, l.stopping, l.take], [true, true, false, null], "it shows as OBS's own recording");
  l.turn(false);
});

test("a stop asked for a start OBS never answered stops no other recording: one begun in OBS later is left alone", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const began = [];
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [300, 600] }, began: (name) => began.push(name) });
  await until(() => l.state === "on");
  // OBS never takes the start (it hangs, then goes away); the stop comes while the page still waits.
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    setTimeout(() => obs.drop(), 60);
    return { silent: true };
  };
  const name = takeName(sceneOf("2 · Middle"), 5);
  const started = l.start(name);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(await l.stop(), true, "the stop is taken while the take is starting");
  assert.equal(await started, false);
  obs.answer = null;
  // OBS is back, and the person records in OBS itself before the page has reconnected.
  await sleep(120);
  obs.press(true);
  await until(() => l.state === "on" && l.recording);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.deepEqual([obs.record.active, l.recording, l.stopping, l.take], [true, true, false, null], "it shows as OBS's own recording, not as the take");
  assert.deepEqual([began, ended], [[name], []], "the name stays counted, and no take ended");
  // The old stop is gone: a stop now is the person's own and stops that recording.
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording);
  l.turn(false);
});

// A start OBS never answered, then the connection dropped: `recording` says what OBS does for the stop
// asked only after that drop.
async function unansweredStart(t, title, take, recording) {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const began = [];
  const { l, ended, recorded } = link(obs, { delays: { ...FAST, retry: [300, 600] }, began: (name) => began.push(name) });
  await until(() => l.state === "on");
  obs.answer = (type) => {
    if (type !== "StartRecord") return null;
    if (recording) { obs.record.active = true; obs.record.startedAt = Date.now(); }
    setTimeout(() => obs.drop(), 10);
    return { silent: true };
  };
  const name = takeName(sceneOf(title), take);
  assert.equal(await l.start(name), false);
  obs.answer = null;
  assert.deepEqual([l.state, l.recording, l.maybe], ["reconnecting", false, name], "OBS may be recording it: the page is told which take");
  return { obs, l, ended, recorded, began, name };
}

test("a stop asked after an unanswered start dropped the connection is kept, and stops the take once OBS is back", async (t) => {
  const { obs, l, ended, recorded, began, name } = await unansweredStart(t, "2 · Middle", 6, true);
  assert.equal(await l.stop(), true, "the stop is kept while OBS is out of reach");
  assert.equal(l.stopping, true, "and Stopping shows meanwhile");
  assert.equal(await l.stop(), true, "a second stop sends nothing more");
  await until(() => obs.requests("StopRecord").length === 1);
  await until(() => !obs.record.active && ended.length === 1);
  assert.deepEqual([ended, began], [[name], [name]], "the take stopped once OBS was back, and counts once");
  assert.deepEqual(recorded, [true], "OBS took the stop: it recorded the take");
  assert.deepEqual([l.recording, l.stopping, l.take, l.maybe], [false, false, null, ""]);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 1, "OBS is told once");
  l.turn(false);
});

test("a stop kept for an unanswered start that OBS never recorded ends without a word to OBS", async (t) => {
  const { obs, l, ended, recorded, name } = await unansweredStart(t, "2 · Middle", 7, false);
  assert.equal(await l.stop(), true);
  assert.equal(l.stopping, true);
  await until(() => l.state === "on" && !l.stopping);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 0, "nothing to stop");
  assert.deepEqual([l.recording, l.take, l.maybe, l.problem], [false, null, "", ""]);
  assert.deepEqual(ended, [name], "the page hears that the take is over");
  assert.deepEqual(recorded, [false], "and that OBS never recorded it");
  l.turn(false);
});

test("a stop kept for an unanswered start stops no other recording: one begun in OBS later is left alone", async (t) => {
  const { obs, l, ended, name } = await unansweredStart(t, "2 · Middle", 8, false);
  assert.equal(await l.stop(), true);
  // OBS is back, and the person records in OBS itself before the page has reconnected.
  await sleep(120);
  obs.press(true);
  await until(() => l.state === "on" && l.recording);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.deepEqual([obs.record.active, l.recording, l.stopping, l.take, l.maybe], [true, true, false, null, ""], "it shows as OBS's own recording, not as the take");
  assert.deepEqual(ended, [name], "the take the stop was asked for is over");
  obs.press(false);
  await until(() => !l.recording);
  l.turn(false);
});

test("OBS's own name still on its way back never lands on the next take's name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  // OBS is slow to put its own name back after take 1, and slow to begin take 2: without waiting for
  // the first, it would land between naming take 2 and the start of its recording.
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === OWN_FORMAT ? { delay: 250 } : null);
  const one = takeName(sceneOf("3 · Twice"), 1);
  assert.equal(await l.start(one), true);
  await until(() => obs.record.active);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping);
  obs.startLag = 400;
  const two = takeName(sceneOf("3 · Twice"), 2);
  assert.equal(await l.start(two), true);
  await until(() => obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\03-twice\\scene-03-twice-take-02.mkv", "take 2 records under its own name");
  await until(() => obs.record.format === OWN_FORMAT);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping);
  l.turn(false);
});

test("OBS's own name put back slower than the usual wait still never lands on the next take's name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  // OBS answers the put-back after take 1 only after the usual wait (FAST.wait is 400), and still does it:
  // the next take's name must not be set until that write has been answered.
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === OWN_FORMAT ? { delay: 650 } : null);
  const one = takeName(sceneOf("3 · Slow back"), 1);
  assert.equal(await l.start(one), true);
  await until(() => obs.record.active);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping);
  obs.startLag = 300;
  const two = takeName(sceneOf("3 · Slow back"), 2);
  assert.equal(await l.start(two), true);
  await until(() => obs.record.active, 4000);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\03-slow-back\\scene-03-slow-back-take-02.mkv", "take 2 records under its own name");
  await until(() => obs.record.format === OWN_FORMAT, 4000);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping);
  l.turn(false);
});

test("R calls off a take waiting for OBS's own name to go back, however slow OBS is to answer it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === OWN_FORMAT ? { delay: 3000 } : null);
  const one = takeName(sceneOf("6 · Held"), 1);
  assert.equal(await l.start(one), true);
  await until(() => obs.record.active);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping);
  const two = takeName(sceneOf("6 · Held"), 2);
  const began = Date.now();
  const started = l.start(two);
  await sleep(100);
  assert.equal(l.starting, two, "take 2 waits for the put-back");
  assert.equal(await l.stop(), true);
  assert.equal(await started, false, "called off");
  assert.ok(Date.now() - began < 1000, `well before OBS answers (${Date.now() - began} ms)`);
  assert.equal(obs.requests("StartRecord").length, 1, "OBS was never asked to record take 2");
  assert.ok(!obs.requests("SetProfileParameter").some((d) => d.requestData.parameterValue === two), "take 2's name was never set");
  l.turn(false);
});

test("a start whose take name OBS answers only late ends in time, and OBS's own name goes back after that answer", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("7 · Stuck"), 1);
  obs.answer = (type, data) => (type === "SetProfileParameter" ? (data.parameterValue === name ? { late: 4 * FAST.wait } : { delay: 2 * FAST.wait }) : null);
  const began = Date.now();
  const started = l.start(name);
  await until(() => l.starting === "", 4 * FAST.wait);
  assert.ok(Date.now() - began < FAST.wait + 300, `Starting ends soon after the usual wait (${Date.now() - began} ms)`);
  assert.equal(await started, false);
  assert.equal(obs.record.format, name, "OBS did set the take's name, only had not answered");
  await sleep(2 * FAST.wait);
  assert.equal(obs.record.format, name, "the put-back waits for that answer");
  await until(() => obs.record.format === OWN_FORMAT, 4000); // then it landed
  l.turn(false);
});

test("a password typed again while OBS has not answered a start gives that take up: it never comes back after the reconnect", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  const one = takeName(sceneOf("3 · Retyped"), 1);
  const started = l.start(one);
  await until(() => obs.requests("StartRecord").length === 1);
  l.turn(true, ""); // the password changed by the OBS dot: the link starts over
  assert.equal(await started, false);
  await until(() => l.state === "on");
  await sleep(2 * FAST.wait);
  assert.deepEqual([l.maybe, l.pending, l.problem, l.recording, l.take], ["", "", "", false, null], "the take is given up");
  await until(() => obs.record.format === OWN_FORMAT, 4000); // and OBS's own name goes back
  l.turn(false);
});

test("a password typed again after OBS took a start and before it began the take gives that take up: a recording after the reconnect is never taken for it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // OBS takes the start and has not begun the take
  const one = takeName(sceneOf("3 · Retyped late"), 1);
  assert.equal(await l.start(one), true);
  assert.equal(l.pending, one);
  l.turn(true, ""); // the password changed by the OBS dot: the link starts over
  assert.equal(l.pending, "", "the take OBS had not begun is given up at once");
  assert.deepEqual([ended, recorded], [[one], [false]], "and told once as called off, so the page lets it go");
  obs.press(true); // OBS records after all (or someone pressed Start in OBS) while the link reconnects
  await until(() => l.state === "on" && l.recording);
  await sleep(2 * FAST.wait);
  assert.deepEqual([l.pending, l.take, l.maybe], ["", null, ""], "the recording is OBS's own: the take given up never comes back");
  assert.deepEqual([ended, recorded], [[one], [false]], "and it is never told again as a take of this tab's that ended");
  l.turn(false);
});

test("a password typed again while a stop is held for a take OBS took and had not begun: that take is called off, told once, and the stop is let go", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // OBS takes the start and has not begun the take
  const one = takeName(sceneOf("3 · Retyped stop"), 1);
  assert.equal(await l.start(one), true);
  const stopped = l.stop(); // held until OBS has begun the take
  assert.equal(l.stopping, true);
  l.turn(true, ""); // the password changed by the OBS dot: the link starts over
  assert.deepEqual([ended, recorded], [[one], [false]], "the take is told once as called off");
  await until(() => l.state === "on" && !l.stopping);
  await stopped;
  await sleep(2 * FAST.wait);
  assert.deepEqual([l.recording, l.pending, l.take, l.stopping], [false, "", null, false]);
  assert.deepEqual([ended, recorded], [[one], [false]], "and never again");
  assert.equal(obs.requests("StopRecord").length, 0, "OBS never recorded, so no stop was sent");
  l.turn(false);
});

test("a password typed again while a stop is held for a take OBS had not begun, and OBS begins it during the reconnect: the held stop stops it, and the take is told only once", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // OBS takes the start and has not begun the take
  const one = takeName(sceneOf("3 · Retyped begun"), 1);
  assert.equal(await l.start(one), true);
  const stopped = l.stop(); // held until OBS has begun the take
  l.turn(true, ""); // the password changed by the OBS dot: the link starts over
  obs.press(true); // OBS begins it right after the stop was asked
  await until(() => l.state === "on");
  await stopped;
  await until(() => !obs.record.active && !l.stopping);
  await sleep(2 * FAST.wait);
  assert.equal(obs.requests("StopRecord").length, 1, "the stop asked goes to OBS once it records");
  assert.deepEqual([l.recording, l.take, l.stopping], [false, null, false]);
  assert.deepEqual([ended, recorded], [[one], [false]], "the take was told once, as called off");
  l.turn(false);
});

test("without Web Locks the take's name is still asked for again before it goes to OBS, and the name given is the one recorded", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs, { Channel: null, locks: null });
  await until(() => l.state === "on");
  const scene = sceneOf("2 · No locks");
  const asked = [];
  assert.equal(await l.start(takeName(scene, 1), () => { asked.push(true); return takeName(scene, 2); }), true);
  await until(() => obs.record.active);
  assert.equal(asked.length, 1, "asked once");
  const names = obs.requests("SetProfileParameter").map((r) => r.requestData.parameterValue).filter((v) => /take-/.test(v));
  assert.deepEqual(names, [takeName(scene, 2)], "only the name given goes to OBS");
  assert.match(obs.record.path, /scene-02-no-locks-take-02\.mkv$/);
  await l.stop();
  l.turn(false);
});

test("two tabs on the same scene pick take 1 together: when OBS took the first and it is called off, the second records a higher take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  // One take book for both tabs, as the page's device storage is, counted when OBS may have recorded a take.
  let book = readTakes(null);
  const scene = sceneOf("2 · Same scene");
  const video = "same-video";
  const begun = (name) => { book = addTake(book, video, scene.base, Date.now(), Number(name.match(/take-(\d+)$/)[1])); };
  const first = link(obs, { began: begun }).l;
  const second = link(obs, { began: begun }).l;
  await until(() => first.state === "on" && second.state === "on");
  await sleep(150);
  obs.startLag = null; // OBS takes the first start and does not begin it
  const pick = () => takeName(scene, nextTake(book, scene.base));
  const one = pick();
  const two = pick();
  assert.equal(one, two, "neither tab has counted a take yet: both pick take 1");
  assert.equal(await first.start(one, pick), true, "OBS took the first start");
  assert.equal(first.pending, one);
  const waits = second.start(two, pick); // waits for its turn while OBS may still begin the first take
  await sleep(100);
  obs.startLag = 20;
  assert.equal(await first.stop(), true, "R calls the first take off");
  assert.equal(await waits, true);
  await until(() => second.recording);
  assert.match(obs.record.path, /scene-02-same-scene-take-02/, "the second tab records take 2: take 1 was counted once OBS took its start");
  assert.equal(second.take, takeName(scene, 2));
  assert.ok(!obs.requests("SetProfileParameter").some((d, i, all) => d.requestData.parameterValue === one && all.slice(0, i).some((e) => e.requestData.parameterValue === one)), "take 1's name went to OBS only once");
  await second.stop();
  await until(() => !obs.record.active && !second.recording);
  first.turn(false);
  second.turn(false);
});

test("a second tab connecting never puts OBS's own name back over a take the first tab is still starting", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  await until(() => first.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  const one = takeName(sceneOf("4 · Two tabs"), 1);
  assert.equal(await first.start(one), false, "no answer yet: OBS may begin it");
  assert.equal(first.maybe, one);
  const second = link(obs).l;
  await until(() => second.state === "on");
  await sleep(2 * FAST.wait);
  assert.equal(obs.record.format, one, "the first tab's take keeps its name in OBS");
  assert.ok(!obs.requests("SetProfileParameter").some((d) => d.requestData.parameterValue !== one), "nothing put back over it");
  first.turn(false);
  second.turn(false);
});

test("a tab that connects over a name left behind never puts OBS's own name back once another tab's take has set its own meanwhile", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  await until(() => first.state === "on");
  await sleep(100);
  obs.record.format = takeName(sceneOf("3 · Left behind"), 2); // a tab closed mid-take left it
  obs.startLag = 800; // OBS reads the name as the recording begins
  const second = link(obs, { delays: { ...FAST, peers: 600 } }).l; // asks the other tabs, then waits
  await until(() => second.state === "on");
  await sleep(100);
  const two = takeName(sceneOf("4 · Meanwhile"), 1);
  first.start(two); // the idle first tab starts a take while the second one waits
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-04-meanwhile-take-01/, "the take records under its own name");
  first.turn(false);
  second.turn(false);
});

test("without BroadcastChannel or Web Locks (a file:// copy) a take's name left behind still goes back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.record.format = takeName(sceneOf("3 · Left behind"), 2);
  const { l } = link(obs, { Channel: null, locks: null });
  await until(() => l.state === "on");
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

test("a browser that refuses Web Locks (site data blocked) still records takes", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const refused = { request: () => Promise.reject(Object.assign(new Error("Access to the Locks API is denied in this context."), { name: "SecurityError" })) };
  const { l } = link(obs, { locks: refused });
  await until(() => l.state === "on");
  obs.record.format = "my own %CCYY"; // the person's own file name format
  const one = takeName(sceneOf("1 · Blocked"), 1);
  assert.equal(await l.start(one), true, "the take starts");
  await until(() => obs.record.active);
  assert.match(obs.record.path, /scene-01-blocked-take-01/);
  await until(() => obs.record.format === "my own %CCYY");
  const told = obs.requests().map((d) => d.requestType).filter((x) => x !== "GetRecordStatus");
  assert.deepEqual(told.slice(-2), ["GetProfileParameter", "SetProfileParameter"], "with no turns, the put-back looks first for another tab's take name");
  l.turn(false);
});

test("without Web Locks (a file:// copy) a take records under its own name, and the person's own format goes back after a look", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs, { Channel: null, locks: null });
  await until(() => l.state === "on");
  obs.record.format = "my own %CCYY"; // the person's own file name format
  const one = takeName(sceneOf("1 · No locks"), 1);
  assert.equal(await l.start(one), true, "the take starts");
  await until(() => obs.record.active);
  assert.match(obs.record.path, /scene-01-no-locks-take-01/);
  await until(() => obs.record.format === "my own %CCYY");
  const told = obs.requests().map((d) => d.requestType).filter((x) => x !== "GetRecordStatus");
  assert.deepEqual(told.slice(-2), ["GetProfileParameter", "SetProfileParameter"], "with no turns, the put-back looks first for another tab's take name");
  l.turn(false);
});

// The turn's name is the same whatever the OBS address (TOOLS-541): a tab that reaches OBS as localhost and one
// that reaches it as 127.0.0.1, or one still on the address from before it was changed, take turns all the same.
for (const host of ["127.0.0.1", "localhost"]) test(`R while another tab has its turn at OBS's name calls the take off at once, and its name never goes to OBS (OBS at ${host})`, async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs, { url: `ws://${host}:${obs.port}` });
  await until(() => l.state === "on");
  let free;
  const held = new Promise((done) => { free = done; });
  navigator.locks.request(`prompter-obs-name ${OBS_URL}`, () => held); // another tab's turn, by its one fixed name
  await sleep(20);
  const one = takeName(sceneOf("2 · Waiting turn"), 1);
  const started = l.start(one);
  await sleep(100);
  const at = Date.now();
  l.stop();
  assert.equal(await started, false, "called off");
  assert.ok(Date.now() - at < FAST.wait, "at once, not when the other tab's turn ends");
  free();
  await sleep(100);
  assert.ok(!obs.requests("SetProfileParameter").some((d) => d.requestData.parameterValue === one), "the take's name never went to OBS");
  l.turn(false);
});

test("R on a take waiting for its turn while another tab's take name waits for OBS's answer never puts OBS's own name over that take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  const second = link(obs).l;
  await until(() => first.state === "on" && second.state === "on");
  await sleep(150);
  const one = takeName(sceneOf("1 · First tab"), 1);
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === one ? { late: 300 } : null);
  const started = first.start(one); // its name is in OBS, OBS's answer comes later
  await until(() => obs.record.format === one);
  const before = obs.requests("SetProfileParameter").length;
  const other = second.start(takeName(sceneOf("2 · Second tab"), 1)); // waits for its turn
  await sleep(50);
  second.stop();
  assert.equal(await other, false, "called off");
  assert.equal(await started, true);
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-01-first-tab-take-01/, "the first tab's take records under its own name");
  await until(() => obs.record.format === OWN_FORMAT, 4000);
  await sleep(100);
  assert.deepEqual(obs.requests("SetProfileParameter").slice(before).map((d) => d.requestData.parameterValue), [OWN_FORMAT], "only the first tab's own put-back once its take records: the called-off tab sent nothing");
  first.turn(false);
  second.turn(false);
});

test("a take name OBS sets only after the usual wait keeps its turn until then: another tab's take waits and records under its own name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  const second = link(obs).l;
  await until(() => first.state === "on" && second.state === "on");
  await sleep(150);
  const one = takeName(sceneOf("1 · Slow name"), 1);
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === one ? { delay: 1.5 * FAST.wait } : null);
  obs.startLag = FAST.wait; // OBS reads the name as the recording begins
  const failed = first.start(one);
  await sleep(50);
  const two = takeName(sceneOf("2 · Other tab"), 1);
  assert.equal(await second.start(two), true);
  assert.equal(await failed, false, "no answer in time");
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-02-other-tab-take-01/, "the other tab's take records under its own name");
  first.turn(false);
  second.turn(false);
});

test("a tab putting OBS's own name back and another tab setting its take's name take turns: the put-back never lands on the take's name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  await until(() => first.state === "on");
  await sleep(100);
  obs.record.format = takeName(sceneOf("3 · Left behind"), 2); // a tab closed mid-take left it
  obs.startLag = 800; // OBS reads the name as the recording begins
  const two = takeName(sceneOf("4 · Between"), 1);
  let reads = 0;
  // The second tab's second look at the name is answered as things are, but only after a while; the
  // idle first tab starts its take the moment that look reaches OBS.
  obs.answer = (type) => {
    if (type !== "GetProfileParameter" || ++reads !== 2) return null;
    setTimeout(() => { first.start(two); }, 0);
    return { late: 300 };
  };
  const second = link(obs).l;
  await until(() => second.state === "on");
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-04-between-take-01/, "the take records under its own name");
  first.turn(false);
  second.turn(false);
});

test("a look at the name before OBS's own goes back, answered only after the usual wait, still puts OBS's own name back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  await sleep(100);
  let slow = false;
  obs.answer = (type) => (type === "GetProfileParameter" && slow ? { delay: 1.5 * FAST.wait } : null);
  obs.startLag = 50;
  const one = takeName(sceneOf("1 · Slow look"), 1);
  const started = l.start(one);
  await until(() => obs.record.format === one);
  slow = true; // the look before the put-back
  assert.equal(await started, true);
  await until(() => obs.record.active);
  await sleep(100);
  assert.equal(await l.stop(), true);
  await until(() => !obs.record.active);
  await until(() => obs.record.format === OWN_FORMAT, 4000);
  l.turn(false);
});

test("a take name OBS is slow to set never lands on the next take: that one waits for it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const one = takeName(sceneOf("1 · Slow name"), 1);
  obs.answer = (type, data) => (type === "SetProfileParameter" && data.parameterValue === one ? { delay: 1.5 * FAST.wait } : null);
  assert.equal(await l.start(one), false, "no answer in time");
  obs.startLag = FAST.wait;
  const two = takeName(sceneOf("2 · Next scene"), 1);
  assert.equal(await l.start(two), true);
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-02-next-scene-take-01\.mkv$/, "take 2 records under its own name");
  await until(() => obs.record.format === OWN_FORMAT, 4000);
  l.turn(false);
});

test("a take OBS began and stopped before its start went unanswered is over: OBS's own next recording is not taken for it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { late: 3 * FAST.wait } : null);
  const one = takeName(sceneOf("5 · Brief"), 1);
  const started = l.start(one);
  await until(() => obs.record.active);
  obs.press(false); // stopped in OBS itself; OBS's answer to the start comes only after the usual wait
  await until(() => ended.length === 1);
  assert.equal(await started, true, "OBS recorded it");
  assert.deepEqual([ended, recorded, l.maybe, l.problem], [[one], [true], "", ""], "over, not waiting on OBS");
  obs.press(true); // the person records in OBS itself
  await until(() => l.recording);
  assert.equal(l.take, null, "OBS's own recording is not the take");
  assert.deepEqual(ended, [one]);
  l.turn(false);
});

test("a take OBS gives up before it answers the start ends at once, and the next take starts", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const order = [];
  const ended = [];
  const recorded = [];
  const { l } = link(obs, {
    began: (name) => order.push(`began ${name}`),
    ended: (name, took) => { order.push(`ended ${name}`); ended.push(name); recorded.push(took); },
  });
  await until(() => l.state === "on");
  obs.startLag = null;
  obs.answer = (type) => (type === "StartRecord" ? { late: 200 } : null);
  const one = takeName(sceneOf("8 · Gave up"), 1);
  const started = l.start(one);
  await until(() => obs.requests("StartRecord").length === 1);
  obs.giveUp(); // starting, then stopped, before OBS's answer to the start arrives
  await started;
  assert.deepEqual([ended, recorded, l.pending, l.problem], [[one], [false], "", "start"]);
  assert.deepEqual(order, [`began ${one}`, `ended ${one}`], "counted before it ended (OBS may have made its file), so the page still has the take to count");
  await until(() => obs.record.format === OWN_FORMAT);
  obs.startLag = 20;
  obs.answer = null;
  const two = takeName(sceneOf("8 · Gave up"), 2);
  assert.equal(await l.start(two), true, "the next take starts at once");
  await until(() => l.recording);
  assert.deepEqual([l.take, l.problem], [two, ""]);
  l.turn(false);
});

test("a take whose start got no answer, then OBS begins it and gives it up: the take is over, and a recording begun in OBS later is not taken for it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  obs.startLag = null;
  const one = takeName(sceneOf("9 · Never answered"), 1);
  assert.equal(await l.start(one), false, "no answer in time");
  assert.equal(l.maybe, one, "OBS may still begin it");
  obs.giveUp(); // starting, then stopped: OBS began the take and gave it up
  await until(() => ended.length === 1);
  assert.deepEqual([ended, recorded, l.maybe, l.recording, l.problem], [[one], [false], "", false, "start"], "the take is over, never recorded");
  await until(() => obs.record.format === OWN_FORMAT);
  obs.answer = null;
  obs.press(true); // the person records in OBS itself
  await until(() => l.recording);
  await sleep(50);
  assert.equal(l.take, null, "OBS's own recording is not the take");
  assert.equal(obs.requests("StopRecord").length, 0);
  assert.deepEqual(ended, [one]);
  l.turn(false);
});

test("two tabs starting takes together: the second waits until OBS has begun the first, so the first records under its own name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs);
  const second = link(obs);
  await until(() => first.l.state === "on" && second.l.state === "on");
  await sleep(150);
  obs.record.format = "my own %CCYY"; // the person's own file name format
  obs.startLag = 250; // OBS takes the start at once and reads the name only as it begins, later
  const one = takeName(sceneOf("1 · First tab"), 1);
  const two = takeName(sceneOf("2 · Second tab"), 1);
  const started = first.l.start(one);
  await until(() => obs.requests("StartRecord").length === 1);
  const refused = second.l.start(two);
  assert.equal(await started, true);
  await until(() => obs.record.active, 4000);
  assert.match(obs.record.path, /scene-01-first-tab-take-01/, "the first take records under its own name");
  assert.equal(await refused, false, "OBS records the first take: the second start does not go");
  assert.equal(second.l.problem, "start");
  await until(() => first.l.recording);
  assert.equal(first.l.take, one);
  await until(() => obs.record.format === "my own %CCYY");
  await sleep(100);
  assert.equal(obs.record.format, "my own %CCYY", "the person's own format goes back, and stays");
  assert.ok(!obs.requests("SetProfileParameter").some((d) => d.requestData.parameterValue === two), "the second take's name never went over the recording");
  first.l.turn(false);
  second.l.turn(false);
});

test("a take still waiting for OBS keeps its turn: another tab's start waits until that take is over, then records under its own name", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  const second = link(obs).l;
  await until(() => first.state === "on" && second.state === "on");
  await sleep(150);
  obs.record.format = "my own %CCYY"; // the person's own file name format
  const names = (n) => obs.requests("SetProfileParameter").filter((d) => d.requestData.parameterValue === n).length;
  const ownBack = async (why) => {
    await until(() => obs.record.format === "my own %CCYY");
    await sleep(100);
    assert.equal(obs.record.format, "my own %CCYY", why);
  };
  // A start OBS never answers: the take may still begin, so its name stays and the turn is kept.
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
  obs.startLag = null;
  const one = takeName(sceneOf("1 · Unanswered"), 1);
  assert.equal(await first.start(one), false);
  assert.equal(first.maybe, one);
  obs.answer = null;
  obs.startLag = 20;
  const two = takeName(sceneOf("2 · Waits"), 1);
  const waited = second.start(two);
  await sleep(2 * FAST.wait);
  assert.deepEqual([second.starting, names(two), obs.record.format], [two, 0, one], "the second tab waits; the first take's name stays in OBS");
  obs.giveUp(); // OBS began the first take and gave it up: it is over, and the turn goes
  assert.equal(await waited, true);
  await until(() => second.recording);
  assert.match(obs.record.path, /scene-02-waits-take-01/, "the second tab's take records under its own name");
  assert.deepEqual([first.take, second.take], [null, two]);
  await second.stop();
  await until(() => !obs.record.active && !first.recording && !second.recording);
  await ownBack("the person's own format goes back after the second take, though the first take's name was in OBS as it waited");
  // A start OBS took and never began: the turn is kept until R calls that take off.
  obs.startLag = null;
  const three = takeName(sceneOf("1 · Unanswered"), 2);
  assert.equal(await first.start(three), true);
  assert.equal(first.pending, three);
  const four = takeName(sceneOf("2 · Waits"), 2);
  const after = second.start(four);
  await sleep(100);
  assert.deepEqual([second.starting, names(four)], [four, 0], "the second tab waits while OBS may still begin the first take");
  obs.startLag = 20;
  assert.equal(await first.stop(), true, "R calls the first take off");
  assert.equal(await after, true);
  await until(() => second.recording);
  assert.match(obs.record.path, /scene-02-waits-take-02/);
  await second.stop();
  await until(() => !obs.record.active && !second.recording);
  await ownBack("the person's own format goes back after a take called off while another tab waited");
  first.turn(false);
  second.turn(false);
});

test("two tabs starting takes together, and OBS refuses the first: the second records under its own name at once, and the person's own format goes back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const first = link(obs).l;
  const second = link(obs).l;
  await until(() => first.state === "on" && second.state === "on");
  await sleep(150);
  obs.record.format = "my own %CCYY"; // the person's own file name format
  obs.startLag = 20;
  let starts = 0;
  // OBS refuses the first start, and only after the second tab has asked for its turn.
  obs.answer = (type) => (type === "StartRecord" && starts++ === 0 ? { ok: false, code: 500, comment: "No output.", late: 200 } : null);
  const one = takeName(sceneOf("1 · First tab"), 1);
  const two = takeName(sceneOf("2 · Second tab"), 1);
  const started = first.start(one);
  await until(() => obs.requests("StartRecord").length === 1);
  const after = second.start(two);
  assert.equal(await started, false);
  assert.equal(first.problem, "start");
  const at = Date.now();
  assert.equal(await after, true, "the refused start lets its turn go");
  assert.ok(Date.now() - at < FAST.wait, "at once, not after a wait");
  await until(() => second.recording);
  assert.match(obs.record.path, /scene-02-second-tab-take-01/, "the second take records under its own name");
  await second.stop();
  await until(() => !obs.record.active && !second.recording);
  await until(() => obs.record.format === "my own %CCYY");
  await sleep(100);
  assert.equal(obs.record.format, "my own %CCYY", "the person's own format goes back, though the refused take's name was in OBS as the second tab waited");
  first.turn(false);
  second.turn(false);
});

test("R while a take is starting says so at once: the link shows the take is called off", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { delay: 300 } : null);
  const one = takeName(sceneOf("9 · Off"), 1);
  const started = l.start(one);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(l.calledOff, false);
  assert.equal(await l.stop(), true);
  assert.equal(l.calledOff, true, "shown before OBS answers");
  assert.equal(await started, true);
  assert.equal(l.calledOff, false);
  await until(() => !obs.record.active && !l.recording && !l.pending && !l.stopping, 4000);
  l.turn(false);
});

test("a take OBS began and stopped before its answer to the start came is over: the late answer never brings it back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { late: 300 } : null);
  const one = takeName(sceneOf("4 · Quick"), 1);
  const started = l.start(one);
  await until(() => obs.record.active);
  obs.press(false); // stopped in OBS itself before OBS's answer to the start arrives
  await until(() => ended.length === 1);
  assert.equal(await started, true, "OBS took the start");
  assert.deepEqual([ended, recorded], [[one], [true]], "the take ended once, recorded");
  assert.deepEqual([l.recording, l.pending, l.starting, l.take], [false, "", "", null], "nothing waits after the late answer");
  obs.answer = null;
  const two = takeName(sceneOf("4 · Quick"), 2);
  assert.equal(await l.start(two), true, "the next take starts");
  await until(() => obs.record.active && l.recording && l.take === two);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 2);
  l.turn(false);
});

test("OBS takes the start but begins late: its own name goes back only once it records", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.startLag = 1000; // FAST.wait is 400: OBS is asked at 400 and at 800, and does not record yet
  const name = takeName(sceneOf("5 · Slow"), 1);
  assert.equal(await l.start(name), true);
  await sleep(900);
  assert.equal(obs.record.active, false);
  assert.equal(obs.record.format, name, "the take's name stays until OBS records");
  assert.ok(obs.requests("GetRecordStatus").length >= 3, "OBS was asked whether it records");
  await until(() => obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\05-slow\\scene-05-slow-take-01.mkv", "the late recording has the take's name");
  await until(() => obs.record.format === OWN_FORMAT);
  assert.deepEqual([l.recording, l.take, began], [true, name, [name]]);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1);
  l.turn(false);
});

test("OBS's started word is lost: asked after the usual wait, OBS records, and its own name goes back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // the stand-in sends no started word by itself
  const name = takeName(sceneOf("5 · Slow"), 2);
  assert.equal(await l.start(name), true);
  // OBS records, but its word that it started never reaches the page.
  obs.record.active = true;
  obs.record.startedAt = Date.now();
  assert.equal(obs.record.format, name);
  await until(() => obs.record.format === OWN_FORMAT);
  assert.deepEqual([l.recording, l.take], [true, name]);
  assert.ok(obs.requests("GetRecordStatus").length >= 2, "OBS was asked whether it records");
  l.turn(false);
});

test("a take OBS took but never began is called off by a stop: OBS's own name goes back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // OBS takes the start and never records (it shows a warning instead)
  const name = takeName(sceneOf("5 · Slow"), 3);
  assert.equal(await l.start(name), true);
  assert.equal(await l.stop(), true, "the stop is taken");
  await until(() => ended.length === 1);
  assert.deepEqual([ended, l.recording, l.pending, l.take, l.stopping, l.problem], [[name], false, "", null, false, ""], "the take is over");
  await until(() => obs.record.format === OWN_FORMAT);
  assert.equal(obs.requests("StopRecord").length, 0, "OBS records nothing: nothing to stop");
  l.turn(false);
});

// ---------- a stop asked for a take OBS took but has not begun yet is held like any other ----------

test("a stop asked before OBS says the take began shows Stopping at once, and reaches OBS once the take has begun", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = 250; // well over FAST.newer: on a connection still up the page hears that it is this take
  const name = takeName(sceneOf("6 · Late start"), 3);
  assert.equal(await l.start(name), true);
  assert.equal(await l.stop(), true, "the stop is taken");
  assert.deepEqual([l.stopping, l.recording, l.pending], [true, false, name], "Stopping shows at once, for the take OBS has not begun yet");
  assert.equal(obs.requests("StopRecord").length, 0, "nothing to stop yet: OBS has not begun");
  await until(() => ended.length === 1 && !obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\06-late-start\\scene-06-late-start-take-03.mkv", "the take was recorded under its name");
  assert.equal(obs.requests("StopRecord").length, 1, "the stop reached OBS once the take had begun");
  assert.deepEqual([ended, l.recording, l.stopping], [[name], false, false]);
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

test("a stop asked for a take OBS took but had not begun when the connection dropped stops no other recording: one begun in OBS later is left alone", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [300, 600] } });
  await until(() => l.state === "on");
  obs.startLag = null; // OBS takes the start, and has not begun when the connection drops
  const name = takeName(sceneOf("6 · Late start"), 4);
  assert.equal(await l.start(name), true);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true, "the stop is taken");
  assert.deepEqual([l.stopping, l.pending], [true, name], "Stopping shows at once, also with OBS out of reach");
  // The take never began. The person records in OBS itself, well after the stop was asked (FAST.newer
  // is 50), before the page has reconnected.
  await sleep(120);
  obs.press(true);
  await until(() => l.state === "on" && ended.length === 1);
  await sleep(100);
  assert.deepEqual(ended, [name], "the take is over");
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.deepEqual([obs.record.active, l.recording, l.stopping, l.take], [true, true, false, null], "it shows as OBS's own recording");
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

test("a stop asked while the take was still starting, then a drop before OBS began: a recording begun in OBS later is left alone", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [300, 600] } });
  await until(() => l.state === "on");
  obs.startLag = null;
  obs.answer = (type) => (type === "StartRecord" ? { delay: 100 } : null);
  const name = takeName(sceneOf("6 · Late start"), 5);
  const started = l.start(name);
  await until(() => obs.requests("StartRecord").length === 1);
  assert.equal(await l.stop(), true, "the stop is taken while the take starts");
  assert.equal(await started, true);
  assert.deepEqual([l.stopping, l.pending], [true, name], "OBS took the start: the stop is held, and Stopping shows");
  obs.drop();
  await until(() => l.state === "reconnecting");
  await sleep(120);
  obs.press(true);
  await until(() => l.state === "on" && ended.length === 1);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 0, "the person's own recording is not stopped");
  assert.deepEqual([obs.record.active, l.recording, l.stopping, l.take, ended], [true, true, false, null, [name]]);
  l.turn(false);
});

test("a stop asked for a take OBS took, then a drop: the take OBS begins soon after is stopped once OBS is back, and one it never began is called off", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [300, 600], newer: 2000 } });
  await until(() => l.state === "on");
  obs.startLag = 150; // OBS begins while the page is still out of reach
  const name = takeName(sceneOf("6 · Late start"), 6);
  assert.equal(await l.start(name), true);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true);
  assert.equal(l.stopping, true);
  await until(() => ended.length === 1 && !obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\06-late-start\\scene-06-late-start-take-06.mkv", "it was that take");
  assert.equal(obs.requests("StopRecord").length, 1, "the stop reached OBS once it was back");
  assert.deepEqual([ended, l.recording, l.stopping], [[name], false, false]);
  await until(() => obs.record.format === OWN_FORMAT);
  // The same, and OBS never begins: back on, OBS records nothing, so the take is called off.
  obs.startLag = null;
  const next = takeName(sceneOf("6 · Late start"), 7);
  assert.equal(await l.start(next), true);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true);
  await until(() => l.state === "on" && ended.length === 2);
  assert.deepEqual([ended, l.recording, l.stopping, l.take], [[name, next], false, false, null]);
  assert.equal(obs.requests("StopRecord").length, 1, "no second stop: OBS recorded nothing");
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

// ---------- the take's name is kept until OBS records: through a reconnect, and a start not answered yet ----------

test("a connection lost after OBS took the start, before it began recording: the take keeps its name, and a stop reaches it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.startLag = 700; // OBS begins well after the page has reconnected
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  const name = takeName(sceneOf("6 · Late start"), 2);
  assert.equal(await l.start(name), true);
  obs.drop();
  await until(() => l.state === "reconnecting");
  await until(() => l.state === "on");
  await sleep(100); // OBS was asked how things are: it does not record yet
  assert.equal(obs.record.active, false);
  assert.deepEqual([obs.record.format, l.recording, l.pending, ended], [name, false, name, []], "the take still waits for OBS to begin: its name stays in OBS");
  await until(() => obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\06-late-start\\scene-06-late-start-take-02.mkv", "the recording has the take's name");
  await until(() => obs.record.format === OWN_FORMAT);
  assert.deepEqual([l.recording, l.take, began, ended], [true, name, [name], []]);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1 && !obs.record.active);
  assert.deepEqual(ended, [name]);
  assert.equal(obs.requests("StopRecord").length, 1, "the stop reached OBS");
  l.turn(false);
});

test("OBS answers a start only after the usual wait: the recording still gets the take's name, and a stop reaches it", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" ? { delay: FAST.wait + 250 } : null);
  const name = takeName(sceneOf("6 · Late answer"), 1);
  assert.equal(await l.start(name), false, "no answer within the usual wait");
  obs.answer = null;
  assert.equal(l.problem, "start");
  await until(() => obs.record.active);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\06-late-answer\\scene-06-late-answer-take-01.mkv", "the recording has the take's name");
  await until(() => l.recording && obs.record.format === OWN_FORMAT);
  assert.deepEqual([l.take, l.maybe, l.problem, began], [name, "", "", [name]], "it is the take, and no trouble shows");
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1 && !obs.record.active);
  assert.deepEqual(ended, [name]);
  assert.equal(obs.requests("StopRecord").length, 1, "the stop reached OBS");
  l.turn(false);
});

test("OBS slow to say how things are after a reconnect: a take still waiting to begin is asked about again", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.startLag = null; // the stand-in sends no started word by itself
  const { l, ended } = link(obs, { delays: { ...FAST, retry: [500, 600] } });
  await until(() => l.state === "on");
  const name = takeName(sceneOf("6 · Late start"), 3);
  assert.equal(await l.start(name), true);
  obs.drop();
  // The page is back only after its usual look at OBS came due, and OBS does not answer the first look.
  obs.answer = (type) => { if (type !== "GetRecordStatus") return null; obs.answer = null; return { silent: true }; };
  await until(() => l.state === "reconnecting");
  await until(() => l.state === "on" && obs.answer === null);
  // OBS records, and its word that it started never reaches the page.
  obs.record.active = true;
  obs.record.startedAt = Date.now();
  await until(() => obs.record.format === OWN_FORMAT);
  assert.deepEqual([l.recording, l.take, ended], [true, name, []], "asked again, OBS records: it is the take");
  l.turn(false);
});

test("OBS slow to say how things are after a start it never answered: asked again, and the take is found once it records", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.answer = (type) => (type === "StartRecord" || type === "GetRecordStatus" ? { silent: true } : null);
  const name = takeName(sceneOf("6 · Late answer"), 2);
  assert.equal(await l.start(name), false);
  await until(() => obs.requests("GetRecordStatus").length >= 2); // once at connect, once after the start
  obs.answer = null;
  // OBS records, and its word that it started never reaches the page.
  obs.record.active = true;
  obs.record.startedAt = Date.now();
  await until(() => l.recording);
  assert.deepEqual([l.take, l.maybe, l.problem], [name, "", ""], "asked again, OBS records: it is the take");
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

test("a drop while the next take waits on a stop: the waiting take is called off, and the stop still reaches OBS", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, began, ended } = counting(obs);
  await until(() => l.state === "on");
  const first = await recordingTake(obs, l, "2 · Middle", 1);
  obs.answer = (type) => {
    if (type !== "StopRecord") return null;
    obs.answer = null;
    setTimeout(() => obs.drop(), 30);
    return { silent: true };
  };
  const stopped = l.stop();
  const second = l.start(takeName(sceneOf("2 · Middle"), 2)); // R again, while the stop is under way
  assert.equal(await stopped, true);
  assert.equal(await second, false, "the waiting take is called off by the drop");
  await until(() => obs.requests("StopRecord").length === 2 && !obs.record.active && ended.length === 1);
  assert.deepEqual([began, ended], [[first], [first]]);
  assert.equal(obs.requests("StartRecord").length, 1, "the take that waited never recorded");
  await until(() => !l.recording);
  assert.deepEqual([l.stopping, l.starting], [false, ""]);
  l.turn(false);
});

test("OBS refusing a stop says so and lets the stop go; OBS saying nothing records ends the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  const name = await recordingTake(obs, l, "1 · Hook", 2);
  obs.answer = (type) => (type === "StopRecord" ? { ok: false, code: 500, comment: "Not now." } : null);
  assert.equal(await l.stop(), false);
  assert.deepEqual([l.recording, l.stopping, l.problem, l.take], [true, false, "stop", name]);
  // 501 is obs-websocket's "output not running": the recording had stopped already.
  obs.answer = (type) => (type === "StopRecord" ? { ok: false, code: 501, comment: "Recording is not active." } : null);
  assert.equal(await l.stop(), true);
  assert.deepEqual([l.recording, l.stopping, l.problem, l.take], [false, false, "", null]);
  assert.deepEqual(ended, [name]);
  l.turn(false);
});

test("a stop of OBS's own recording: whenStopped waits until OBS has really stopped; with OBS out of reach it is not kept", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  obs.stopLag = 200;
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.press(true); // recorded in OBS itself
  await until(() => l.recording);
  assert.equal(await l.stop(), true);
  assert.deepEqual([l.recording, l.stopping, obs.record.active], [true, true, true]);
  await l.whenStopped();
  assert.deepEqual([l.recording, l.stopping, obs.record.active], [false, false, false]);
  await l.whenStopped(); // nothing stopping: at once
  // Out of reach, the page cannot know whether OBS still records its own recording: no stop is kept.
  obs.press(true);
  await until(() => l.recording);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), false);
  assert.equal(l.stopping, false);
  await until(() => l.state === "on");
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 1, "only the first stop went to OBS");
  assert.deepEqual([obs.record.active, ended], [true, []]);
  l.turn(false);
});

test("turning the link off lets a kept stop go: OBS is left as it is", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  await recordingTake(obs, l, "1 · Hook", 3);
  obs.drop();
  await until(() => l.state === "reconnecting");
  assert.equal(await l.stop(), true);
  assert.equal(l.stopping, true);
  l.turn(false);
  assert.deepEqual([l.state, l.recording, l.stopping], ["off", false, false]);
  await l.whenStopped();
  l.turn(true, "");
  await until(() => l.state === "on" && l.recording);
  await sleep(100);
  assert.equal(obs.requests("StopRecord").length, 0, "the stop let go is not sent after all");
  assert.deepEqual([obs.record.active, l.take, ended], [true, null, []]);
  l.turn(false);
});

// ---------- recording only once OBS says so (OBS takes a start before the recording begins) ----------

test("a take OBS took and has not begun is not recording yet: only once OBS says it began, and the time counts from then", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = 250;
  const name = takeName(sceneOf("7 · Wait for OBS"), 1);
  const asked = Date.now();
  assert.equal(await l.start(name), true, "OBS took the start");
  assert.deepEqual([l.recording, l.pending, l.take, l.starting], [false, name, null, ""], "taken, not begun: not recording yet");
  assert.equal(await l.start(takeName(sceneOf("7 · Wait for OBS"), 2)), false, "no second take on top of one OBS has not begun");
  await until(() => l.recording);
  assert.deepEqual([l.pending, l.take, l.problem], ["", name, ""], "OBS said it began: now it records the take");
  assert.ok(l.since >= asked + 200, `the time counts from when OBS began, not from the click: ${l.since - asked} ms after it`);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1);
  assert.deepEqual([ended, l.recording, l.pending], [[name], false, ""]);
  l.turn(false);
});

test("OBS takes a start and never begins: the link never says recording, says OBS did not start after the usual wait, and a stop calls the take off", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null; // as when OBS shows a warning instead of recording
  const name = takeName(sceneOf("7 · Wait for OBS"), 3);
  const seen = [];
  const watch = setInterval(() => seen.push(l.recording), 10);
  t.after(() => clearInterval(watch));
  assert.equal(await l.start(name), true, "OBS took the start");
  assert.deepEqual([l.recording, l.pending, l.problem], [false, name, ""]);
  await until(() => l.problem === "start");
  assert.ok(obs.requests("GetRecordStatus").length >= 2, "OBS was asked whether it records");
  assert.deepEqual([l.recording, l.pending, obs.record.format], [false, name, name], "still not recording; the take keeps its name in OBS, as it may begin yet");
  assert.equal(await l.stop(), true, "the stop is taken");
  await until(() => ended.length === 1);
  clearInterval(watch);
  assert.ok(!seen.includes(true), "never recording, from the click to the call-off");
  assert.deepEqual([ended, l.recording, l.pending, l.stopping, l.problem], [[name], false, "", false, ""]);
  assert.equal(obs.requests("StopRecord").length, 0, "nothing was recording: no stop went to OBS");
  await until(() => obs.record.format === OWN_FORMAT);
  l.turn(false);
});

test("a take OBS did not begin at first and begins after all: the trouble goes, and it records the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null;
  const name = takeName(sceneOf("7 · Wait for OBS"), 4);
  assert.equal(await l.start(name), true);
  await until(() => l.problem === "start");
  obs.press(true); // OBS begins after all, under the take's name still there
  await until(() => l.recording);
  assert.deepEqual([l.take, l.pending, l.problem], [name, "", ""]);
  assert.equal(obs.record.path, "D:\\Stream\\scenes\\07-wait-for-obs\\scene-07-wait-for-obs-take-04.mkv");
  await until(() => obs.record.format === OWN_FORMAT);
  assert.equal(await l.stop(), true);
  await until(() => ended.length === 1 && !obs.record.active);
  l.turn(false);
});

test("OBS's started word is lost for a take not begun yet: asked after the usual wait, OBS records, and the link says recording from when OBS began", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null;
  const name = takeName(sceneOf("7 · Wait for OBS"), 5);
  assert.equal(await l.start(name), true);
  assert.equal(l.recording, false);
  // OBS begins without a word to the page (the event is lost): only asking tells.
  obs.record.active = true;
  obs.record.startedAt = Date.now();
  const began = obs.record.startedAt;
  await until(() => l.recording);
  assert.deepEqual([l.take, l.pending, l.problem], [name, "", ""]);
  assert.ok(Math.abs(l.since - began) < 100, `the time counts from when OBS began: ${l.since - began} ms off`);
  l.turn(false);
});

test("OBS takes a start and gives the take up without recording (it cannot write the file): never recording, the take is over, and the link says OBS did not start", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended, recorded } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null;
  const name = takeName(sceneOf("7 · Wait for OBS"), 6);
  const seen = [];
  const watch = setInterval(() => seen.push(l.recording), 10);
  t.after(() => clearInterval(watch));
  assert.equal(await l.start(name), true, "OBS took the start");
  obs.giveUp(); // OBS says starting, then stopped: nothing was recorded
  await until(() => ended.length === 1);
  clearInterval(watch);
  assert.ok(!seen.includes(true), "never recording");
  assert.deepEqual([ended, l.recording, l.pending, l.take, l.stopping, l.problem], [[name], false, "", null, false, "start"]);
  assert.deepEqual(recorded, [false]);
  assert.equal(obs.requests("StopRecord").length, 0);
  await until(() => obs.record.format === OWN_FORMAT);
  // The next take starts as usual.
  obs.startLag = 20;
  const next = takeName(sceneOf("7 · Wait for OBS"), 7);
  assert.equal(await l.start(next), true);
  await until(() => l.recording);
  assert.deepEqual([l.take, l.problem], [next, ""]);
  l.turn(false);
});

test("a late word that an older recording stopped never ends a take OBS took and has not begun", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on");
  obs.startLag = null;
  const name = takeName(sceneOf("7 · Wait for OBS"), 8);
  assert.equal(await l.start(name), true, "OBS took the start");
  obs.lateStop(); // stopped, with no "starting" before it: not about this take
  await sleep(80);
  assert.deepEqual([ended, l.pending, l.problem], [[], name, ""], "the take still waits for OBS to begin");
  assert.equal(obs.record.format, name, "the take's name stays in OBS");
  // OBS begins it after all: the file is the take's.
  obs.press(true);
  await until(() => l.recording);
  assert.equal(l.take, name);
  assert.match(obs.record.path, /scene-07-wait-for-obs-take-08\.mkv$/);
  l.turn(false);
});

// ---------- an old answer about the recording never undoes what OBS said since ----------

test("an answer OBS made before a take began, arriving after OBS said it started, never ends the take", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l, ended } = link(obs);
  await until(() => l.state === "on" && obs.requests("GetRecordStatus").length === 1);
  // OBS never answers the start. Asked then whether it records, it says no, and that answer is held back.
  let held = 0;
  obs.answer = (type) => (type === "StartRecord" ? { silent: true } : type === "GetRecordStatus" && !held++ ? { late: 200 } : null);
  const name = takeName(sceneOf("8 · Crossed answers"), 1);
  const starting = l.start(name);
  await until(() => obs.requests("GetRecordStatus").length === 2);
  obs.press(true); // OBS begins the take, and says so, before the old answer arrives
  await until(() => l.recording);
  assert.equal(await starting, false, "the start itself got no answer");
  assert.equal(l.take, name);
  await sleep(350); // the old "not recording" answer has arrived by now
  assert.deepEqual([l.recording, l.take, ended, obs.record.active], [true, name, [], true], "the take goes on: nothing said it stopped");
  assert.equal(await l.stop(), true, "and a stop still reaches it");
  await until(() => ended.length === 1 && !obs.record.active);
  assert.equal(obs.requests("StopRecord").length, 1);
  l.turn(false);
});

test("an old answer after a reconnect never hides a recording OBS began since", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  let held = 0;
  obs.answer = (type) => (type === "GetRecordStatus" && !held++ ? { late: 200 } : null);
  const { l } = link(obs);
  await until(() => l.state === "on" && obs.requests("GetRecordStatus").length === 1);
  obs.press(true); // a recording begun in OBS itself, after OBS made its answer
  await until(() => l.recording);
  await sleep(350);
  assert.deepEqual([l.recording, l.take, obs.record.active], [true, null, true], "OBS records, and the link still says so");
  l.turn(false);
});

test("TOOLS-500: the link reads the folder OBS records to; null while OBS is out of reach or will not say", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  assert.equal(await l.recordDir(), "D:\\Stream");
  obs.answer = (type) => (type === "GetRecordDirectory" ? { ok: false, code: 600 } : null);
  assert.equal(await l.recordDir(), null, "refused: not known");
  obs.answer = null;
  l.turn(false);
  assert.equal(await l.recordDir(), null, "the link off: not known");
});

test("TOOLS-500 spike: the favourites list keeps one name per scene folder, newest first, at most 20", () => {
  assert.deepEqual(FAVOURITES, { parameterCategory: "TechiesPrompter", parameterName: "Favourites" });
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const a5 = "proj/02-intro/scene-02-intro-take-05";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  assert.equal(favouritesValue(null, a3), a3, "nothing yet: just this one");
  assert.equal(favouritesValue("", a3), a3);
  assert.equal(favouritesValue(a3, b1), `${b1}|${a3}`, "another scene: both kept, newest first");
  assert.equal(favouritesValue(`${b1}|${a3}`, a5), `${a5}|${b1}`, "the same scene: the old favourite makes way");
  assert.equal(favouritesValue(`${b1}|${a3}`, "proj/02-intro/"), `proj/02-intro/|${b1}`, "an empty file part: the scene has no favourite now");
  const many = Array.from({ length: 25 }, (_, i) => `proj/${String(i + 10)}-s/scene-${String(i + 10)}-s-take-01`).join("|");
  const kept = favouritesValue(many, a3).split("|");
  assert.equal(kept.length, FAVOURITES_KEPT);
  assert.equal(FAVOURITES_KEPT, 20);
  assert.equal(kept[0], a3);
  assert.equal(favouritesValue(many, a3, 30).split("|").length, 26, "a longer limit when a whole script is sent at once");
});

test("TOOLS-500 spike: the link tells OBS the favourite take through a profile setting the add-on reads", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  assert.equal(await l.markFavourite(a3), true);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], a3);
  assert.equal(await l.markFavourite(b1), true);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], `${b1}|${a3}`, "read first, then the merged list");
  const sets = obs.requests("SetProfileParameter").filter((r) => r.requestData?.parameterCategory === "TechiesPrompter");
  assert.equal(sets.length, 2);
  obs.answer = (type) => (type === "SetProfileParameter" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3), false, "refused: not marked");
  obs.answer = (type) => (type === "GetProfileParameter" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3), false, "the old list unread: not marked");
  assert.equal(obs.requests("SetProfileParameter").filter((r) => r.requestData?.parameterCategory === "TechiesPrompter").length, 3, "and nothing written over it");
  obs.answer = null;
  delete obs.profile["TechiesPrompter/Favourites"];
  await Promise.all([l.markFavourite(a3), l.markFavourite(b1)]);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], `${b1}|${a3}`, "two stars at once: neither is lost");
  l.turn(false);
  assert.equal(await l.markFavourite(a3), false, "the link off: not marked");
});

test("TOOLS-500: a star given while the one before it is being sent: both say OBS has them", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  let held = false;
  obs.answer = (type) => (type === "GetProfileParameter" && !held ? ((held = true), { delay: 200 }) : null);
  const first = l.markFavourite(a3);
  await until(() => held);
  const second = l.markFavourite(b1); // comes in while the first send waits for OBS
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], `${b1}|${a3}`);
});

test("TOOLS-500: a star OBS refused says so, also when a newer star in the same scene came in while it was sent", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const a4 = "proj/02-intro/scene-02-intro-take-04";
  let held = false;
  let refused = false;
  obs.answer = (type) => {
    if (type === "GetProfileParameter" && !held) return (held = true), { delay: 200 };
    if (type === "SetProfileParameter" && !refused) return (refused = true), { ok: false, code: 600 };
    return null;
  };
  const first = l.markFavourite(a3);
  await until(() => held);
  const second = l.markFavourite(a4); // the same scene: takes the first one's place in what is owed
  assert.deepEqual(await Promise.all([first, second]), [false, true], "the first star's files never moved, so they do not flash");
  assert.equal(obs.profile["TechiesPrompter/Favourites"], a4);
});

test("TOOLS-500: the link sends a whole script's favourites at once, the starred one first, and best-takes.md's text with them", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  const c2 = "other/01-hi/scene-01-hi-take-02";
  obs.profile["TechiesPrompter/Favourites"] = c2;
  const text = "# Proj: best takes\nUpdated today\n\n- 02 Intro: take 3 of 3\n  02-intro/0-scene-02-intro-take-03\n";
  assert.equal(await l.markFavourite([b1, a3], { project: "proj", text }), true);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], `${b1}|${a3}|${c2}`, "newest first; another project's favourite stays");
  assert.deepEqual(BEST_TAKES, { parameterCategory: "TechiesPrompter", parameterName: "BestTakes" });
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], bestTakesValue(null, "proj", text));
  assert.equal(bestTakesValue(null, "proj", text), `proj|${encodeURIComponent(text)}`, "one line in OBS's profile file: the project, then the text");
  assert.ok(!bestTakesValue(null, "proj", text).includes("\n"));
  assert.equal(bestTakesValue("proj|old other|x", "proj", "new"), "proj|new other|x", "the same project: its old text makes way");
  assert.equal(bestTakesValue("other|x", "proj", "a b"), "proj|a%20b other|x", "another project's text stays, newest first, apart by a space");
  let six = null;
  for (const p of ["p1", "p2", "p3", "p4", "p5", "p6"]) six = bestTakesValue(six, p, p);
  assert.equal(BEST_TAKES_KEPT, 5);
  assert.equal(six, "p6|p6 p5|p5 p4|p4 p3|p3 p2|p2", "at most five projects, the oldest dropped");
  obs.answer = (type, data) => (type === "SetProfileParameter" && data?.parameterName === "BestTakes" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3, { project: "proj", text: "new" }), "favourites", "the favourite is in; best-takes.md's text waits");
  obs.answer = null;
  const many = Array.from({ length: 25 }, (_, i) => `proj/${String(i + 10)}-s/scene-${String(i + 10)}-s-take-01`);
  assert.equal(await l.markFavourite(many), true);
  assert.deepEqual(obs.profile["TechiesPrompter/Favourites"].split("|"), many, "a whole script of 25 scenes: none dropped");
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], bestTakesValue(null, "proj", "new"), "the refused text went with the next star");
  l.turn(false);
});

test("TOOLS-500: a star made while OBS is closed, out of reach or refusing goes to OBS once the link is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const a5 = "proj/02-intro/scene-02-intro-take-05";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  obs.answer = (type) => (type === "SetProfileParameter" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3), false, "refused: not marked yet");
  obs.answer = null;
  obs.drop();
  await until(() => l.state === "reconnecting");
  await until(() => obs.profile["TechiesPrompter/Favourites"] === a3);
  // OBS closed (the link off): stars wait, the newest per scene, and go when it is turned on again.
  l.turn(false);
  assert.equal(await l.markFavourite(a5, { project: "proj", text: "five" }), false);
  assert.equal(await l.markFavourite(b1), false);
  const c2 = "other/01-hi/scene-01-hi-take-02";
  assert.equal(await l.markFavourite(c2, { project: "other", text: "hi" }), false);
  l.turn(true);
  await until(() => obs.profile["TechiesPrompter/Favourites"] === `${c2}|${b1}|${a5}`);
  await until(() => obs.profile["TechiesPrompter/BestTakes"] === "other|hi proj|five"); // two projects' texts owed: both sent, newest first
  const sets = obs.requests("SetProfileParameter").length;
  obs.drop();
  await until(() => l.state === "on");
  await sleep(100);
  assert.equal(obs.requests("SetProfileParameter").length, sets, "nothing owed: nothing sent again");
  l.turn(false);
});

test("TOOLS-500: favourites waiting for OBS are forgotten (Plain picked), so nothing goes once the link is back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  obs.answer = (type) => (type === "SetProfileParameter" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3, { project: "proj", text: "three" }), false, "refused: kept for later");
  obs.answer = null;
  l.forgetFavourites();
  const sets = obs.requests("SetProfileParameter").length;
  obs.drop();
  await until(() => l.state === "reconnecting");
  await until(() => l.state === "on");
  await sleep(150);
  assert.equal(obs.requests("SetProfileParameter").length, sets, "nothing sent once OBS is back");
  assert.equal(obs.profile["TechiesPrompter/Favourites"], undefined);
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], undefined);
  l.turn(false);
});

test("TOOLS-500: a star whose send waits behind another is forgotten too (Plain picked meanwhile)", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  let held = false;
  obs.answer = (type) => (type === "GetProfileParameter" && !held ? ((held = true), { delay: 200 }) : null);
  const first = l.markFavourite(a3);
  await until(() => held);
  const second = l.markFavourite(b1, { project: "proj", text: "one" }); // waits behind the first send
  l.forgetFavourites();
  await Promise.all([first, second]);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], a3, "only the star already on its way reached OBS");
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], undefined);
  l.turn(false);
});

test("TOOLS-500: only best-takes.md's text refused: the star is in OBS, and the text goes with the next send", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  const a3 = "proj/02-intro/scene-02-intro-take-03";
  const b1 = "proj/03-demo/scene-03-demo-take-01";
  obs.answer = (type, data) => (type === "SetProfileParameter" && data?.parameterName === "BestTakes" ? { ok: false, code: 600 } : null);
  assert.equal(await l.markFavourite(a3, { project: "proj", text: "three" }), "favourites", "the favourite is in OBS (the star landed); the text is not");
  assert.equal(obs.profile["TechiesPrompter/Favourites"], a3);
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], undefined);
  obs.answer = null;
  assert.equal(await l.markFavourite(b1), true);
  assert.equal(obs.profile["TechiesPrompter/Favourites"], `${b1}|${a3}`);
  assert.equal(obs.profile["TechiesPrompter/BestTakes"], bestTakesValue(null, "proj", "three"), "the refused text went with the next send");
  l.turn(false);
});

test("TOOLS-500: the link reads whether the favourite-take add-on runs in OBS from the time it writes back", async (t) => {
  const obs = await startObsStandin();
  t.after(() => obs.stop());
  const { l } = link(obs);
  await until(() => l.state === "on");
  assert.deepEqual(ADD_ON, { parameterCategory: "TechiesPrompter", parameterName: "AddOn" });
  assert.equal(await l.addOn(), false, "never written: not added");
  obs.profile["TechiesPrompter/AddOn"] = "";
  assert.equal(await l.addOn(), false, "cleared when taken out of OBS: not added");
  obs.profile["TechiesPrompter/AddOn"] = "1733400000";
  assert.equal(await l.addOn(), false, "a time that does not move: the add-on stopped, or OBS kept an old one");
  let n = 1000; // a clock far from this computer's: still running, since only the change counts
  const tick = setInterval(() => { obs.profile["TechiesPrompter/AddOn"] = String(++n); }, 10);
  t.after(() => clearInterval(tick));
  assert.equal(await l.addOn(), true, "the time moves between two reads: running");
  clearInterval(tick);
  obs.answer = (type) => (type === "GetProfileParameter" ? { ok: false, code: 600 } : null);
  assert.equal(await l.addOn(), null, "OBS will not say: not known");
  obs.answer = null;
  l.turn(false);
  assert.equal(await l.addOn(), null, "the link off: not known");
});

test("TOOLS-500: the add-on counts as running when the time it writes moved between two reads, whatever either clock says", () => {
  assert.equal(addOnRunning("100", "102"), true);
  assert.equal(addOnRunning("100", "98"), true, "OBS's clock set back between the reads");
  assert.equal(addOnRunning("100", "100"), false, "not moving: not running");
  for (const bad of [null, undefined, "", "soon", "12abc", "-5"]) {
    assert.equal(addOnRunning(bad, "100"), false, String(bad));
    assert.equal(addOnRunning("100", bad), false, String(bad));
  }
});

test("TOOLS-500: where a project's takes save, written as OBS writes its folder", () => {
  assert.equal(takesPlace("D:\\Stream", "my-video"), "D:\\Stream\\my-video\\");
  assert.equal(takesPlace("D:\\Stream\\", "scenes"), "D:\\Stream\\scenes\\");
  assert.equal(takesPlace("/home/lex/Videos", "my-video"), "/home/lex/Videos/my-video/");
});

test("TOOLS-499: a project folder's name reads as words in best-takes.md", () => {
  assert.equal(titleCase("melapress-black-friday"), "Melapress black friday");
  assert.equal(titleCase("scenes"), "Scenes");
  assert.equal(titleCase(""), "");
});

test("TOOLS-500: best-takes.md names each scene's best take and its file, in script order", () => {
  const md = bestTakesMd({
    folder: "melapress-black-friday",
    updated: "3 Dec 2026, 14:12",
    scenes: [
      { number: 1, words: "Cold open", base: "01-cold-open", best: 3, count: 4, file: "0-scene-01-cold-open-take-03.mp4" },
      { number: 2, words: "What it costs", base: "02-what-it-costs", best: 2, count: 2 },
      { number: 0, words: "Outro", base: "00-outro", best: 0, count: 0 },
    ],
  });
  assert.equal(md, [
    "# Melapress black friday: best takes",
    "Updated 3 Dec 2026, 14:12",
    "",
    "- 01 Cold open: take 3 of 4",
    "  01-cold-open/0-scene-01-cold-open-take-03.mp4",
    "- 02 What it costs: take 2 of 2",
    "  02-what-it-costs/0-scene-02-what-it-costs-take-02",
    "- Outro: no takes yet",
    "",
  ].join("\n"), "a file not seen on disk yet is named as OBS records it, without its ending");
});

test("a take's file name is the last part of the name OBS records it under", () => {
  const scene = sceneOf("2. What it costs");
  assert.equal(takeFile(scene.base, 3), "scene-02-what-it-costs-take-03");
  assert.equal(takeName(scene, 3, "melapress"), `melapress/${scene.base}/${takeFile(scene.base, 3)}`);
  assert.equal(takeFile("00-intro", 12), "scene-00-intro-take-12");
});

test("a script's scenes in order, each with its folder in the project and this script's own takes", () => {
  const sections = [{ title: "INTRO" }, { title: "1. Cold open" }, { title: "2. What it costs" }];
  const cold = sceneOf("1. Cold open");
  const costs = sceneOf("2. What it costs");
  let book = addTake(readTakes(null), "v", folderKey("melapress", cold.base), 1, 1);
  book = addTake(book, "v", folderKey("melapress", cold.base), 2, 2);
  book = starTake(book, "v", folderKey("melapress", cold.base), 1, 3);
  book = addTake(book, "other", folderKey("melapress", costs.base), 4, 5);
  const scenes = sceneTakes(sections, "melapress", book, "v");
  assert.deepEqual(scenes.map((s) => s.i), [0, 1, 2]);
  assert.deepEqual(scenes.map((s) => s.scene), sections.map((s) => sceneOf(s.title)));
  assert.deepEqual(scenes.map((s) => s.folder), sections.map((s) => folderKey("melapress", sceneOf(s.title).base)));
  assert.deepEqual(scenes[1], { i: 1, scene: cold, folder: folderKey("melapress", cold.base), takes: [1, 2], best: 1 });
  assert.deepEqual([scenes[2].takes, scenes[2].best], [[], 0], "another script's takes in the same folder are not this script's");
  assert.deepEqual(sceneTakes([], "melapress", book, "v"), []);
});

test("best-takes.md's text from a script's scenes: each scene by its words, each best take by its file", () => {
  const sections = [{ title: "INTRO" }, { title: "1. Cold open" }, { title: "2. What it costs" }];
  const cold = folderKey("melapress", sceneOf("1. Cold open").base);
  const costs = folderKey("melapress", sceneOf("2. What it costs").base);
  let book = addTake(readTakes(null), "v", cold, 1, 1);
  book = addTake(book, "v", cold, 2, 2);
  for (const n of [1, 2, 3]) book = addTake(book, "v", costs, n, n);
  book = starTake(book, "v", costs, 1);
  const text = bestTakesText("melapress", sceneTakes(sections, "melapress", book, "v"), "3 Dec 2026, 14:12");
  assert.equal(text, [
    "# Melapress: best takes",
    "Updated 3 Dec 2026, 14:12",
    "",
    "- INTRO: no takes yet",
    "- 01 Cold open: take 2 of 2",
    "  01-cold-open/0-scene-01-cold-open-take-02",
    "- 02 What it costs: take 1 of 3",
    "  02-what-it-costs/0-scene-02-what-it-costs-take-01",
    "",
  ].join("\n"));
});
