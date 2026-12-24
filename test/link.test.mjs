import { test } from "node:test";
import assert from "node:assert/strict";
import { check, decodeScript, encodeScript, EXAMPLE_SCRIPT, formatSavedDate, getPreset, linkExtras, localDay, makeLink, MAX_DECODED_BYTES, PRESETS, readHash, savedDate, SITE } from "../src/core.mjs";

test("#s= encode/decode round trip keeps text exactly, including unicode", async () => {
  for (const text of [EXAMPLE_SCRIPT, "", "### **ÜBER · 01:00**\nHéllo 👋 — “quotes” · 中文\r\nend", "x".repeat(70_000)]) {
    const data = await encodeScript(text);
    assert.match(data, /^[A-Za-z0-9_-]*$/);
    assert.equal(await decodeScript(data), text);
  }
});

test("encoding compresses a typical script", async () => {
  const data = await encodeScript(EXAMPLE_SCRIPT);
  assert.ok(data.length < EXAMPLE_SCRIPT.length, `${data.length} >= ${EXAMPLE_SCRIPT.length}`);
});

test("makeLink and readHash agree; default preset is omitted", async () => {
  const link = await makeLink(EXAMPLE_SCRIPT, "lex");
  assert.ok(link.startsWith(`${SITE}/#s=`));
  const { data, preset } = readHash(new URL(link).hash);
  assert.equal(preset, "lex");
  assert.equal(await decodeScript(data), EXAMPLE_SCRIPT);
  assert.ok(!(await makeLink("a", "default")).includes("&p="));
  assert.ok(!(await makeLink("a", "bogus")).includes("&p="));
  assert.ok((await makeLink("a", "lex", "http://127.0.0.1:8787/")).startsWith("http://127.0.0.1:8787/#s="));
  assert.equal(readHash("#s=abc&p=evil").preset, null);
});

// Names an object has of its own (__proto__, toString) are no preset, as in the settings table (settingValue).
const NOT_PRESETS = ["__proto__", "toString", "hasOwnProperty", "constructor", "valueOf"];

test("a link, a link's extras, getPreset and the checker know only the real presets", async () => {
  for (const name of NOT_PRESETS) {
    assert.equal(readHash(`#s=abc&p=${name}`).preset, null, `readHash: ${name}`);
    assert.equal(linkExtras(name, null), "", `linkExtras: ${name}`);
    assert.ok(!(await makeLink("a", name)).includes("&p="), `makeLink: ${name}`);
    assert.equal(getPreset(name), PRESETS.default, `getPreset: ${name}`);
    assert.equal(check(EXAMPLE_SCRIPT, name).preset, "default", `check: ${name}`);
  }
  assert.equal(readHash("#s=abc&p=lex").preset, "lex");
  assert.equal(linkExtras("lex", null), "&p=lex");
  assert.equal(getPreset("lex"), PRESETS.lex);
});

test("damaged link data is refused with a plain message", async () => {
  await assert.rejects(decodeScript("not base64!"), /damaged/);
  await assert.rejects(decodeScript("AAAA"), /damaged/);
  await assert.rejects(decodeScript("A"), /damaged/); // cut-off link: invalid base64 length
  await assert.rejects(decodeScript("AAAAA"), /damaged/);
});

test("decompression refuses oversized scripts (zip bombs)", async () => {
  const data = await encodeScript("a".repeat(MAX_DECODED_BYTES + 10));
  assert.ok(data.length < 5000);
  await assert.rejects(decodeScript(data), /too large/);
});

test("a link can carry the script's save date (&d=); links without one stay as they were", async () => {
  const dated = await makeLink(EXAMPLE_SCRIPT, "lex", SITE, "2026-11-10");
  assert.ok(dated.endsWith("&p=lex&d=2026-11-10"), dated);
  const read = readHash(new URL(dated).hash);
  assert.deepEqual([read.preset, read.saved], ["lex", "2026-11-10"]);
  assert.equal(await decodeScript(read.data), EXAMPLE_SCRIPT);
  const plain = await makeLink(EXAMPLE_SCRIPT, "lex");
  assert.ok(!plain.includes("&d="), "no date asked, none written");
  assert.equal(readHash(new URL(plain).hash).saved, null);
  assert.ok((await makeLink("a", "default", SITE, "2026-11-10")).endsWith("&d=2026-11-10"), "the default preset still leaves out &p=");
  assert.equal((await makeLink("a", "lex", SITE, "last week")).includes("&d="), false, "a date that is not a date is left out of the link");
  assert.equal(readHash("#s=abc&d=2026-02-31").saved, null, "a hand-edited link with a made-up date shows no date");
});

test("a link can carry the name of the file the script came from (&n=), so a reload keeps the takes' folder", async () => {
  const named = await makeLink("a", "lex", SITE, "2026-11-10", "Melapress Black Friday");
  assert.ok(named.endsWith("&p=lex&d=2026-11-10&n=Melapress%20Black%20Friday"), named);
  assert.equal(readHash(new URL(named).hash).name, "Melapress Black Friday");
  assert.equal(linkExtras("default", null, "a&b=c #d"), "&n=a%26b%3Dc%20%23d", "marks are kept apart from the link's own");
  assert.equal(readHash(`#s=abc${linkExtras("default", null, "a&b=c #d")}`).name, "a&b=c #d");
  assert.equal(linkExtras("default", null, ""), "", "no name, none written");
  assert.equal(readHash("#s=abc").name, "", "a link without one has no name");
  assert.equal(readHash(`#s=abc&n=${"x".repeat(200)}`).name.length, 80, "a hand-made long name is cut");
  assert.equal(readHash("#s=abc&n=%20%20").name, "", "only spaces is no name");
  // Cut by whole characters: an emoji at the cut never leaves half of one, which would break the link.
  const emoji = readHash(`#s=a&n=${encodeURIComponent("a" + "😀".repeat(100))}`).name;
  assert.equal([...emoji].length, 80);
  assert.equal(emoji, "a" + "😀".repeat(79));
  assert.doesNotThrow(() => linkExtras("default", null, emoji));
  assert.equal(readHash(`#s=a${linkExtras("default", null, "a" + "😀".repeat(100))}`).name, emoji, "a name with emoji goes round the link whole");
});

test("savedDate accepts only a real calendar date as YYYY-MM-DD", () => {
  assert.equal(savedDate("2026-11-10"), "2026-11-10");
  assert.equal(savedDate("2024-02-29"), "2024-02-29");
  for (const bad of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-11-1", "10-11-2026", "2026-11-10T10:00:00Z", " 2026-11-10", "yesterday", "", null, undefined, 20261110]) {
    assert.equal(savedDate(bad), null, String(bad));
  }
});

test("localDay gives a file's saved time as the day on this device, and never a guessed one", () => {
  const now = new Date(2026, 11, 21, 12).getTime();
  assert.equal(localDay(new Date(2026, 10, 10, 12).getTime(), now), "2026-11-10");
  assert.equal(localDay(new Date(2024, 1, 29, 23, 59).getTime(), now), "2024-02-29");
  assert.equal(localDay(new Date(2026, 0, 5, 0, 1).getTime(), now), "2026-01-05", "month and day get a leading zero");
  assert.equal(savedDate(localDay(new Date(2025, 6, 4, 8).getTime(), now)), "2025-07-04", "Continue accepts the day it gives");
  for (const none of [0, undefined, null, NaN, Infinity]) assert.equal(localDay(none, now), null, String(none));
  assert.equal(localDay(now - 4000, now), null, "a time this close to now is the browser's guess, not the file's");
  assert.equal(localDay(now + 4000, now), null);
  assert.equal(localDay(now - 6000, now), "2026-12-21");
});

test("formatSavedDate names the month in English, the same everywhere", () => {
  assert.equal(formatSavedDate("2026-11-10"), "10 Nov 2026");
  assert.equal(formatSavedDate("2026-01-05"), "5 Jan 2026");
  assert.equal(formatSavedDate("not a date"), "");
});
