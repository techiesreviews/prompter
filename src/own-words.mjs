// [Your words: …] reminders (TOOLS-577): the reader talks freely there, so Follow my voice and auto-scroll
// pause there, with the question and landing line in the script. Reminders with no
// spoken line between them are one stop: they show together and one way on passes them all.
// scripts/build.mjs inlines this file into the page after src/follow.mjs and drops the import line below,
// so keep it free of any other import and use only `export function`/`export const` forms.
import { commonWord, followIndex, followStart, followWords, sameWord, speechWords, voiceFrom, voiceSettled, voiceStep } from "./follow.mjs";

/** How many words of the next line take the reader on. */
export const GO_ON_WORDS = 3;

/**
 * No stop up. `stops` are the open script's, in reading order: `{ next, texts }`, `next` the first spoken line
 * after it, `texts` its reminders, each `{ text, section }`. While one is up it shows those of `section` on.
 */
export function ownWordsState(stops = []) {
  return { stops, up: -1, section: 0, heard: 0, ended: false };
}

/**
 * The stop still ahead with the reader at spoken line `line` (-1 before the first): its number, or -1 when
 * there is none. A stop after the last line has no line to pass it by: `ended` says it was passed. One whose
 * reminders all sit in sections before `section`, the one at the reading line, is behind a reader who jumped there.
 */
export function stopAhead({ stops, ended }, line, lines, section = 0) {
  return stops.findIndex((stop) => stop.next > line && stop.texts.at(-1).section >= section && !(ended && stop.next >= lines.length));
}

/**
 * The words that take the reader on from stop `n`: the first three of the next line, read on into the lines
 * after it when it is shorter, up to the next stop. Each is `{ w, k }`, `k` its spoken line. A single word
 * ("thanks") or two common ones ("and then") come up in any talk, so then only a key or a tap goes on: none.
 */
export function goOnWords(lines, stops, n) {
  const end = stops[n + 1]?.next ?? lines.length;
  const words = [];
  for (let k = stops[n].next; k < end && words.length < GO_ON_WORDS; k++) {
    for (const w of lines[k]) {
      words.push({ w, k });
      if (words.length === GO_ON_WORDS) break;
    }
  }
  return words.length < 2 || (words.length < GO_ON_WORDS && words.every(({ w }) => commonWord(w))) ? [] : words;
}

/**
 * The stop that is up, found again in the `stops` of the same script saved again: `{ up, section }`, or null
 * when none is up or its reminders are gone. Of several with the same words it is the one nearest to spoken
 * line `next`, where the line after the old stop is now.
 */
export function sameStop({ stops: before, up, section }, stops, next) {
  if (up < 0) return null;
  const shown = before[up].texts.filter((t) => t.section >= section).map((t) => t.text);
  let found = null;
  stops.forEach((stop, n) => {
    const same = stop.texts.find((t) => shown.includes(t.text));
    const away = Math.abs(stop.next - next);
    if (same && (!found || away < found.away)) found = { up: n, section: same.section, away };
  });
  return found && { up: found.up, section: found.section };
}

/** The words of `results` that count, each with its place: `from` its result, `skip` its number in there. */
function countedWords(voice, results) {
  if (voice.waiting) return [];
  return results.flatMap((r, from) => (from < voice.from ? [] : speechWords(r.transcript).map((w, skip) => ({ w, from, skip }))
    .slice(from === voice.from ? voice.skip : 0)));
}

/** Where `words` (goOnWords) are said in a row in `said`: the place of the first, or null; `heard` how many the last words said are. */
function findWords(words, said) {
  const matches = (at, n) => words.slice(0, n).every(({ w }, i) => said[at + i] && sameWord(said[at + i].w, w));
  const at = words.length ? said.findIndex((_, i) => matches(i, words.length)) : -1;
  if (at >= 0) return { place: { from: said[at].from, skip: said[at].skip }, heard: words.length };
  let heard = Math.max(0, Math.min(words.length - 1, said.length));
  while (heard && !matches(said.length - heard, heard)) heard--;
  return { place: null, heard };
}

/**
 * Follow up to the next stop: the voice's state once the reader got there, else null. It then listens from the
 * words after the last one read. The reader is there when:
 * - the last word before the stop is heard;
 * - its line was begun, and more words came after the last one that matched than it has left (at most two),
 *   or as many and then a pause: its end was misheard. Two words more when none of the line was heard;
 * - the words that take the reader on are heard while in that line, or in the one before it (they said
 *   that line in other words): they read straight on.
 */
function followToStop(before, voice, results, goOn, { sectionOf, index }) {
  const last = before.findLastIndex((ws) => ws.length);
  const lineBefore = before.findLastIndex((ws, k) => ws.length && k < last);
  const readsOn = goOn.some(({ w }) => !commonWord(w));
  const said = countedWords(voice, results);
  const paused = results.every((r) => r.isFinal);
  let { follow } = voice;
  for (const [i, word] of said.entries()) {
    if (word.from < voice.final) continue;
    follow = followWords(before, follow, [word.w], { sectionOf, index });
    if (follow.line < lineBefore) continue;
    // The words heard since the last one that matched.
    const since = follow.heard.length - 1 - follow.heard.findLastIndex((h) => h.used);
    const left = before[last].length - follow.word;
    const misheard = left <= 2 && (follow.word
      ? since > left || (since === left && paused && i === said.length - 1)
      : since > left + 2);
    const read = follow.line === last && follow.moved && (left === 0 || misheard);
    const on = readsOn && since >= goOn.length && findWords(goOn, follow.heard.slice(-goOn.length)).place;
    if (!read && !on) continue;
    const at = since ? said[Math.max(0, i + 1 - since)] : { from: word.from, skip: word.skip + 1 };
    return { ...voice, follow, from: at.from, skip: at.skip };
  }
  return null;
}

/**
 * One speech recognition event, as voiceStep, with the stops of `own` (ownWordsState). Voice never follows
 * past the stop ahead. Once there, `up` is its number and nothing that is said moves the line or opens a
 * link until the next line's first words are heard in a row (goOnWords, `heard` of them so far); then voice
 * goes on from that line. Returns voiceStep's answer with the new `up` and `heard`; `line` is -1 while a
 * stop is up. A reader who reads straight on never sees the stop. `options` are voiceStep's, and `section`
 * the one at the reading line (stopAhead).
 */
export function ownWordsStep(lines, voice, results, own, options = {}) {
  let { up } = own;
  let link = null;
  voice = voiceSettled(voice, results);
  for (;;) {
    if (up >= 0) {
      const { place, heard } = findWords(goOnWords(lines, own.stops, up), countedWords(voice, results));
      if (!place) return { voice, line: -1, word: 0, link, up, heard };
      voice = { ...voice, ...place, follow: followStart(own.stops[up].next), final: place.from };
    }
    up = stopAhead(own, voice.follow.line, lines, options.section);
    const before = up >= 0 ? lines.slice(0, own.stops[up].next) : lines;
    const match = up >= 0 ? { ...options, index: followIndex(before) } : options;
    const there = up >= 0 ? followToStop(before, voice, results, goOnWords(lines, own.stops, up), match) : null;
    // A link's label said on the way to the stop still opens it.
    const step = voiceStep(before, voice, there ? upToPlace(results, there) : results, match);
    link = step.link || link;
    if (!there) return { ...step, link, up: -1, heard: 0 };
    voice = { ...there, linkKey: step.voice.linkKey, linkAt: step.voice.linkAt };
  }
}

/** `results` up to the place `from`, `skip`. */
function upToPlace(results, { from, skip }) {
  return results.slice(0, from + 1).map((r, i) => (i < from ? r : { ...r, transcript: speechWords(r.transcript).slice(0, skip).join(" ") }));
}

/** The reader goes on from stop `up` by hand: follow from the line after it, and only what is said from now on. */
export function voiceGoOn(voice, own, results) {
  return voiceFrom(voice, own.stops[own.up].next, results);
}
