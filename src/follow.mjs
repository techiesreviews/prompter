// Voice follow: find the script line the speaker is reading from what the
// browser's speech recognition heard. Pure functions, inlined into the page by
// scripts/build.mjs after src/core.mjs, which drops the import line below, so keep
// this file free of any other import and use only `export function` / `export const` forms.
import { spokenKind } from "./core.mjs";

/** Lowercase words without accents, punctuation, URLs or a Next:/Now: label. */
export function speechWords(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(next week|next|now):/, " ")
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Where each of `words` (the line's speechWords) sits in `text`, the line as the page shows it: one
 * `[start, end]` per word, or null for a word the text does not have where expected. Addresses and a
 * Next:/Now: label are not words, as for speechWords; a text word that is not the next word expected
 * (nor the one after it) is passed over. Used to mark the words already heard in the line being read.
 */
export function wordSpans(text, words) {
  const s = String(text ?? "");
  const blank = (m) => " ".repeat(m.length);
  const masked = s.replace(/https?:\/\/\S+/gi, blank).replace(/^\s*(next week|next|now):/i, blank);
  const spans = words.map(() => null);
  let t = 0;
  for (const m of masked.matchAll(/[\p{L}\p{N}\p{M}'’]+/gu)) {
    for (const w of speechWords(m[0])) {
      if (t >= words.length) return spans;
      const n = w === words[t] ? t : w === words[t + 1] ? t + 1 : -1;
      if (n < 0) continue;
      spans[n] = [m.index, m.index + m[0].length];
      t = n + 1;
    }
  }
  return spans;
}

function editDistanceAtMostOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// Words people say all the time. Alone, or only with each other, they never
// move the followed line: "the" or "you" is in nearly every line. Any word of
// one or two letters counts as common too.
export const COMMON_WORDS = new Set(("a an the and or but so to of in on at by for with from as into about over "
  + "is are was were be been am do does did dont doesnt didnt have has had will would can cant could should "
  + "it its this that these those there here then than now just very really also too not no yes "
  + "i im ive me my we our you youre your he she they them their his her what when where why how who which "
  + "get got go going up down out all some more like well okay ok um uh yeah "
  + "de het een en van je jij ik dat die dit op te met voor niet maar dus er ook wel nog naar om als bij aan").split(" "));

/** A common word: short or on the list above. */
export function commonWord(word) {
  return word.length <= 2 || COMMON_WORDS.has(word);
}

/**
 * Fuzzy word match: equal, a cut-off interim word, or one typo in a longer
 * word. Common words must match exactly ("the" is not "them").
 */
export function sameWord(heard, word) {
  if (heard === word) return true;
  if (commonWord(heard) || commonWord(word)) return false;
  if (word.startsWith(heard)) return true;
  return Math.min(heard.length, word.length) >= 4 && editDistanceAtMostOne(heard, word);
}

/**
 * Where Follow my voice starts: at the first word of `line` (the line at the
 * reading line; -1 before the first). `line` is the line followed, `word` the
 * next word in it to hear, `heard` the last few words heard ({ w, used }, used
 * when it moved the cursor) and `moved` whether anything has been followed since.
 */
export function followStart(line) {
  return { line: Math.max(0, line), word: 0, heard: [], moved: false };
}

/**
 * Follow the speaker word by word. `lines` holds each spoken line's
 * speechWords (QL questions and [reminders] left out by the caller); `state`
 * comes from followStart or an earlier call; `words` are newly heard words
 * (speechWords), each heard once. Returns the new state; `state` is not
 * changed, so interim words can be tried from the last final state and then
 * thrown away.
 *
 * Each heard word moves a cursor through the script, in order:
 * - in the current line, to the next word or a few words on (a common word
 *   only to the very next one); finishing a line moves to the next line;
 * - to the next line when its start is heard: two words in a row, one of
 *   them not common;
 * - further ahead (at most `ahead` lines) or one line back only after a
 *   strong run: three words in a row, two of them not common.
 * So a single word, or a pair of common words, that also appears in a later
 * line never moves the line. "In a row" forgives one missed or extra word.
 * With `sectionOf` (the section number of each line), a jump into another
 * section takes a longer run: four words in a row, three of them not common
 * (TOOLS-493: a phrase two sections share pulled the line there). Reading on
 * from the end of one section into the start of the next moves as before, and
 * so does the first word followed from a place (`moved` still false: at the
 * start, or after the reader scrolled), where the reader may begin anywhere near.
 */
export function followWords(lines, state, words, { ahead = 6, keep = 8, sectionOf = null } = {}) {
  // All words in one list; starts[k] is where line k begins in it.
  const flat = [];
  const starts = lines.map((ws, k) => {
    const s = flat.length;
    for (const w of ws || []) flat.push({ w, k });
    return s;
  });
  if (!flat.length) return state;
  const line = Math.min(Math.max(0, state.line), lines.length - 1);
  let at = Math.min(flat.length, starts[line] + Math.max(0, state.word));
  const heard = state.heard.slice();
  // The next word can already be in another sentence or section. Keep the actual
  // match for a retake, even after it falls out of the short speech history.
  let last = state.last;
  let moved = state.moved;
  for (const w of words) {
    const word = { w, used: false };
    heard.push(word);
    if (heard.length > keep) heard.shift();
    const j = nextWord(flat, starts, at, heard, ahead, moved ? sectionOf : null);
    if (j >= 0) {
      last = { line: flat[j].k, word: j - starts[flat[j].k] };
      at = j + 1;
      moved = word.used = true;
    }
  }
  if (at >= flat.length) {
    const end = flat.at(-1).k;
    return { line: end, word: lines[end].length, heard, moved, last };
  }
  return { line: flat[at].k, word: at - starts[flat[at].k], heard, moved, last };
}

/** The script word the newest heard word is, or -1 when it does not move the cursor. */
function nextWord(flat, starts, at, heard, ahead, sectionOf) {
  const cur = flat[Math.min(at, flat.length - 1)].k;
  const lo = cur > 0 ? starts[cur - 1] : 0;
  const strong = (r) => r.n >= 3 && r.strong >= 2;
  const across = (r) => r.n >= 4 && r.strong >= 3;
  let pick = -1;
  let pickRun = 0;
  let pickFar = Infinity;
  for (let j = lo; j < flat.length && flat[j].k <= cur + ahead; j++) {
    if (!sameWord(heard.at(-1).w, flat[j].w)) continue;
    // Going forward only new words count (not heard before and not used to
    // move already); going back, all of them.
    const { all, ahead: fresh } = runTo(flat, heard, j, at);
    const d = flat[j].k - cur;
    const jump = sectionOf && sectionOf[flat[j].k] !== sectionOf[cur] ? across : strong;
    let ok;
    if (d === 0) ok = j === at || (j > at && ((j - at <= 3 && !commonWord(flat[j].w)) || strong(fresh)));
    else if (d === 1) ok = (fresh.n >= 2 && fresh.strong >= 1 && fresh.first <= starts[flat[j].k] + 1) || jump(fresh);
    else ok = d > 1 ? jump(fresh) : d === -1 && jump(all);
    if (!ok) continue;
    // The longest run of words counted wins; on a tie, the nearest word ahead, then behind.
    const run = j >= at ? fresh.n : all.n;
    const far = j >= at ? j - at : flat.length + at - j;
    if (run > pickRun || (run === pickRun && far < pickFar)) { pick = j; pickRun = run; pickFar = far; }
  }
  return pick;
}

/**
 * The heard words, ending with the newest, that match the script in order up
 * to word `j`, forgiving one missed or extra word between matches: `all` of
 * them, and the new ones `ahead` of the cursor `at` (heard words not used to
 * move before). Each has `n` matches, `strong` of them not common words,
 * starting at script word `first`.
 */
function runTo(flat, heard, j, at) {
  const all = { n: 0, strong: 0, first: j };
  const fresh = { n: 0, strong: 0, first: j };
  let i = heard.length - 1;
  for (;;) {
    for (const r of j >= at && !heard[i].used ? [all, fresh] : [all]) {
      r.n++;
      r.first = j;
      if (!commonWord(flat[j].w)) r.strong++;
    }
    const step = [[1, 1], [2, 1], [1, 2], [2, 2]].find(([di, dj]) => i - di >= 0 && j - dj >= 0 && sameWord(heard[i - di].w, flat[j - dj].w));
    if (!step) return { all, ahead: fresh };
    i -= step[0];
    j -= step[1];
  }
}

/**
 * Find the link whose label the speaker just said. `links` are candidates with
 * a `label`, in priority order (the current section's links, then the next
 * section's); `heard` is recent recognised text. A label matches when all its
 * words are heard together as whole words (case and accents ignored) within
 * the last `tailWords` words, so a label said a while ago does not match
 * again. When several match, the one said last wins; a tie goes to the
 * earlier candidate. Returns the candidate or null.
 */
export function heardLink(links, heard, { tailWords = 8 } = {}) {
  const tail = speechWords(heard).slice(-tailWords);
  let pick = null;
  let pickEnd = -1;
  for (const link of links) {
    const words = speechWords(link?.label);
    if (!words.length) continue;
    for (let end = tail.length; end >= words.length; end--) {
      if (words.every((w, i) => tail[end - words.length + i] === w)) {
        if (end > pickEnd) { pick = link; pickEnd = end; }
        break;
      }
    }
  }
  return pick;
}

/**
 * The links Follow my voice listens for (heardLink's candidates): the links of the active section, then
 * the next section's, as `{ label, s, l, key: "s:l", url }`, where `url` is the link's address as
 * `toUrl` gives it (the page passes its main screen address). Links inside a line are left out: their
 * words are ordinary spoken words, so hearing them earlier would open the link early. They open at
 * their line.
 */
export function voiceLinks(sections, active, toUrl = (url) => url) {
  return [active, active + 1].flatMap((si) => (sections[si]?.links || [])
    .flatMap((l, li) => (l.inText ? [] : [{ label: l.label, s: si, l: li, key: `${si}:${li}`, url: toUrl(l.url) }])));
}

/**
 * Follow my voice for one open script, fresh, at `line` (the line at the reading line; -1 before the
 * first): `follow` is where the voice is (followStart, then followWords), `final` how many of this speech
 * session's results are final and already followed, `heardPlace` the last displayed match including interim words, `linkKey` and `linkAt` the link the voice last opened
 * by its label ("s:l") and the session's result it was heard in, `from` the first of the session's results
 * whose words count (for lines and labels), `skip` how many words at the start of that one do not, and
 * `waiting` true while nothing counts: the reader moved the place (voiceAt) while the speech service had
 * not finished every result yet.
 */
export function voiceStart(line) {
  return { follow: followStart(line), final: 0, linkKey: "", linkAt: -1, from: 0, skip: 0, waiting: false };
}

/** A new speech session numbers its results from 0 again and starts clean: the place and the opened link stay. */
export function voiceSession(voice) {
  return { ...voice, final: 0, linkAt: -1, from: 0, skip: 0, waiting: false };
}

/**
 * Scrolled by hand, a section jump or the line moved: follow on from `line`, the line at the reading
 * line. Still on the followed line, the place in it is kept; so it is when the followed line shares the
 * row there, `line` (the first on it) to `upTo` (the last). `results` are the session's results heard so
 * far (as voiceStep last had them). Words heard before the move were said at the old place and never count
 * after it, for lines or labels: the results there now, also the finished ones (followed already), so a
 * label said before the move opens its link only when said again. While a result is unfinished, the speech
 * service may still correct it, split it or move its words into a newer result, so nothing counts at all
 * (`waiting`) until it has finished every result; only the results after those count then (voiceStep), so
 * Follow my voice goes on at the reader's first pause after the move. `shown` is the line marked as being
 * read (the followed one when none is): when it is on that row too, nothing has moved and the same state
 * comes back.
 */
export function voiceAt(voice, line, upTo = line, results = [], shown = voice.follow.line) {
  const on = (k) => k >= Math.max(0, line) && k <= Math.max(0, upTo);
  const kept = on(voice.follow.line);
  if (kept && on(shown)) return voice;
  const moved = voiceFrom(voice, line, results);
  return kept ? { ...moved, follow: voice.follow } : moved;
}

/** Follow on from the start of `line`, and only what is said from now on (see voiceAt). */
export function voiceFrom(voice, line, results) {
  const waiting = results.some((r) => !r.isFinal);
  const { heardPlace, ...previous } = voice;
  return { ...previous, follow: followStart(line), from: Math.max(voice.final, results.length), skip: 0, waiting };
}

/** The wait after a move (voiceAt) is over once the speech service has finished every result: only the results after those count. */
export function voiceSettled(voice, results) {
  if (!voice.waiting || results.some((r) => !r.isFinal)) return voice;
  return { ...voice, waiting: false, from: results.length, skip: 0 };
}

/**
 * How long the speech must stay quiet after the Producer's cue box closes before what is heard is followed
 * again: a phrase begun while the box showed ends at the first such pause.
 */
export const VOICE_PAUSE_MS = 1000;

/** Nothing held (the start): every speech result event is followed. */
export const VOICE_FREE = { upTo: 0, at: -Infinity, open: false };

/**
 * What a speech result event holds back from following (the host reads the cue, not the script). `hold`
 * is the hold before (VOICE_FREE at first; voiceHoldSession's as a new speech session starts), `results`
 * the event's results, `now` its time in ms and `showing` whether the cue box shows. While the box shows,
 * and after it closes until the phrase begun while it showed has ended, the event and all its results are
 * held: a new hold `{ upTo: results.length, at: now, open }`, `open` when the speech service has not
 * finished every result yet, and the event is not followed. The phrase has ended once the service has
 * finished every result and VOICE_PAUSE_MS passes with no event. The time between two events alone is no
 * pause: the service can be slow, so while a result is unfinished the next event is held however late it
 * comes, and however the service splits or corrects the phrase. Otherwise `hold` itself comes back and
 * the event is followed, with voiceUnheld.
 */
export function voiceHeld(hold, results, now, showing) {
  if (!showing && !hold.open && now - hold.at >= VOICE_PAUSE_MS) return hold;
  return { upTo: results.length, at: now, open: results.some((r) => !r.isFinal) };
}

/**
 * A speech result event held back (voiceHeld): `voice` with none of its words followed. Once the speech
 * service has finished every result, the wait after a hand scroll (voiceAt) ends there too, and only
 * the results after these count, so the reader's first phrase after the hold is followed.
 */
export function voiceHeldStep(voice, results) {
  return voiceSettled(voice, results);
}

/**
 * The hold as a new speech session starts, at `now` in ms. The session numbers its results from 0 again,
 * and the old session's unfinished result is gone: a phrase it left unfinished is taken as still spoken
 * now, so the next VOICE_PAUSE_MS of this session are held too. A finished phrase keeps its own time.
 */
export function voiceHoldSession(hold, now) {
  return { upTo: 0, at: hold.open ? now : hold.at, open: false };
}

/**
 * `results` with the held ones (the first `hold.upTo`, from voiceHeld) left empty, so none of them is ever
 * followed, nor opens a link, in any later event of the same session.
 */
export function voiceUnheld(results, hold) {
  return results.map((r, i) => (i < hold.upTo ? { ...r, transcript: "" } : r));
}

/**
 * One speech recognition event, followed. `lines` are the spoken lines' speechWords (as for
 * followWords), `voice` the open script's state (voiceStart or an earlier step), `results` all of this
 * session's results so far, each `{ transcript, isFinal }`. `links` are the link candidates whose label
 * opens them when said ({ label, key, url }, url as the main screen would show it; in priority order, as
 * for heardLink) and `shownUrl` the page the main screen shows now; `sectionOf` goes to followWords.
 * Returns `{ voice, line, word, link }`: the new state (`voice` is not changed), the line being read now
 * and the next word in it to hear, interim words included (-1 and 0 while nothing has been followed), and
 * the candidate to open now, or null.
 *
 * Each final result is followed once, in order; the interim words after them are tried from there and
 * dropped, so no word counts twice. A label counts when it is heard in the last 3 results (from the
 * result it starts in: the speech service can end a result in the middle of a label). That echo of
 * a label never opens its link again: only the label heard in a later result does, and only when the
 * main screen shows something else (heard while it is already there, its echo stays quiet too).
 * Words heard before the reader moved the place (voiceAt: `from`, `waiting`) count for neither lines nor
 * labels.
 */
export function voiceStep(lines, voice, results, { links = [], shownUrl = "", sectionOf = null } = {}) {
  let { follow, final, linkKey, linkAt } = voice;
  const { from, skip, waiting } = voiceSettled(voice, results);
  const words = results.map((r, i) => (waiting || i < from ? [] : speechWords(r.transcript).slice(i === from ? skip : 0)));
  for (; final < results.length && results[final].isFinal; final++) follow = followWords(lines, follow, words[final], { sectionOf });
  let now = follow;
  for (let i = final; i < results.length; i++) now = followWords(lines, now, words[i], { sectionOf });
  const line = now.moved ? now.line : -1;
  const word = now.moved ? now.word : 0;
  // The words heard from result `i` to the newest.
  const heardFrom = (i) => words.slice(i).map((w) => ` ${w.join(" ")}`).join("");
  const said = heardLink(links, heardFrom(Math.max(0, results.length - 3)));
  // Keep the place shown by interim words for retakes, without confirming those words.
  const heardPlace = now.last !== voice.follow.last || !voice.heardPlace
    ? { line: now.line, word: now.word, moved: now.moved, last: now.last } : voice.heardPlace;
  const next = (link = null) => ({ voice: { follow, final, linkKey, linkAt, from, skip, waiting, heardPlace }, line, word, link });
  if (!said) return next();
  // Heard in the result the label starts in, also when the speech service split it over two results.
  let at = results.length - 1;
  while (at > 0 && !heardLink([said], heardFrom(at))) at--;
  const fresh = said.key !== linkKey || (at > linkAt && said.url !== shownUrl);
  if (!fresh) {
    if (said.key === linkKey) linkAt = Math.max(linkAt, at);
    return next();
  }
  linkKey = said.key;
  linkAt = at;
  return next(said);
}

/**
 * Is "again" a separate utterance? A result can start as a guess, change many times and
 * finish late. Measure quiet before its first guess, never between guesses. A batch that
 * also brings other words is ordinary speech. Hold a possible command until it is final.
 */
export function retakeHearing(previous, results, now) {
  const first = previous?.final ?? 0;
  const open = results.findIndex((r) => !r.isFinal);
  const final = open < 0 ? results.length : open;
  const paused = previous?.open ? previous.paused : now - (previous?.at ?? -Infinity) >= VOICE_PAUSE_MS;
  const alone = paused && results.length === first + 1 && /^\s*again[.!?,…]*\s*$/i.test(results[first].transcript);
  // A late confirmation of a guess says nothing new about when the reader spoke.
  const words = results.slice(first).flatMap((r) => speechWords(r.transcript)).join(" ");
  const at = previous?.open && previous.words === words ? previous.at : now;
  return { final, at, words, open: open >= 0, paused: paused && first === final && results.length === first + 1,
    pending: alone && open >= 0, command: alone && open < 0 };
}

/**
 * The script lines a retake may go back to from the spoken script line `line`: the spoken lines of
 * its paragraph up to and including it, in order. `items` are its section's. A reminder, camera cue
 * or link line between them starts a new paragraph on screen but not in the spoken sentence; a blank
 * line, a point, a question or a heading does end it. A point stands alone.
 */
export function retakeLines(items, line) {
  const at = items.findIndex((it) => spokenKind(it) && it.line === line);
  let first = at;
  if (spokenKind(items[at]) === "para") {
    while (first > 0) {
      const previous = items[first - 1];
      if (previous.type === "gap" || previous.type === "bullet" || previous.type === "ql" || previous.heading || previous.own) break;
      first--;
    }
  }
  return items.slice(first, at + 1).filter(spokenKind).map((it) => it.line);
}

/** Words that usually open a new sentence, so a name like "U.S. Army" isn't split. */
const SENTENCE_OPENER = /^(?:the|a|an|today|tomorrow|yesterday|i|we|you|he|she|it|they|my|our|your|his|her|their|its|this|that|these|those|there|here|so|but|and|or|now|then|when|while|if|in|on|at|for|from|with|without|after|before|because|since|until|what|why|how|who|where|which|let|first|second|next|last|finally|later|also|as|no|yes|not|nobody|nothing|everyone|everybody|everything|someone|something|people|all|both|each|every|some|many|most|one|two|three|another|is|are|was|were|do|does|did|don|can|could|will|would|should|have|has|please|thanks|thank|welcome|remember|bring|check|make|use|click|go|see|look|try|start|stop|take|keep|put|add|read|watch|wait|just|maybe|still|only|even|once|again|instead|however)(?![\p{L}\p{N}])/iu;

/** What follows "9 a.m." in the same sentence: a day, a month or a time zone. */
const AFTER_TIME = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december|eastern|central|mountain|pacific|utc|gmt|bst|cet|cest|[ecmp][sd]?t)(?![\p{L}\p{N}])/iu;

/**
 * Whether the dot of an abbreviation right before a word is not a sentence end.
 * "Dr." and "e.g." never end one. The others can, before a capital letter: "etc."
 * always, "a.m." unless a day, month or time zone follows, and "U.S.", "Jr." and "St."
 * before a word that usually opens a sentence. That last one is a best guess: a name
 * ("the U.S. Sarah stayed") or a digit after the dot counts as the same sentence.
 */
function abbreviationHolds(before, after) {
  const found = /(?:\b(?<never>mr|mrs|ms|dr|prof|vs|e\.g|i\.e|p\.s)\.|\b(?<etc>etc)\.|\b(?<time>[ap]\.m)\.|\b(?:sr|jr|st)\.|(?:\b[a-z]\.){2,})[“‘”’"'»›」』)）\]]*\s*$/iu.exec(before);
  if (!found) return false;
  const { never, etc, time } = found.groups;
  if (never || !/^\p{Lu}/u.test(after)) return true;
  if (etc) return false;
  return time ? AFTER_TIME.test(after) : !SENTENCE_OPENER.test(after);
}

/**
 * The first word of the sentence containing the last spoken word. A sentence may run
 * across several lines in one paragraph, or begin halfway through a line. Test only
 * punctuation between words, so decimal points and the end of the last word don't count.
 */
export function retakeSentence(texts, line, heard) {
  let start = { line: 0, word: 0 };
  let between = "";
  let previousText = "";
  for (let k = 0; k <= line; k++) {
    const text = texts[k];
    const spans = wordSpans(text, speechWords(text));
    let end = 0;
    for (const [word, span] of spans.entries()) {
      if (k === line && word >= heard) break;
      if (!span) continue;
      const before = previousText + text.slice(0, span[0]);
      const abbreviation = abbreviationHolds(before, text.slice(span[0]));
      if (!abbreviation && /[.!?…][“‘”’"'»›」』)）\]]*\s|[。！？؟।]/u.test(between + text.slice(end, span[0]))) start = { line: k, word };
      between = "";
      end = span[1];
    }
    between += text.slice(end) + " ";
    previousText = (previousText + text + " ").slice(-80);
  }
  return start;
}
