// Voice follow: find the script line the speaker is reading from what the
// browser's speech recognition heard. Pure functions, inlined into the page by
// scripts/build.mjs like core.mjs, so keep this file import-free and use only
// `export function` / `export const` forms.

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
 */
export function followWords(lines, state, words, { ahead = 6, keep = 8 } = {}) {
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
  let moved = state.moved;
  for (const w of words) {
    const word = { w, used: false };
    heard.push(word);
    if (heard.length > keep) heard.shift();
    const j = nextWord(flat, starts, at, heard, ahead);
    if (j >= 0) { at = j + 1; moved = word.used = true; }
  }
  if (at >= flat.length) {
    const last = flat.at(-1).k;
    return { line: last, word: lines[last].length, heard, moved };
  }
  return { line: flat[at].k, word: at - starts[flat[at].k], heard, moved };
}

/** The script word the newest heard word is, or -1 when it does not move the cursor. */
function nextWord(flat, starts, at, heard, ahead) {
  const cur = flat[Math.min(at, flat.length - 1)].k;
  const lo = cur > 0 ? starts[cur - 1] : 0;
  const strong = (r) => r.n >= 3 && r.strong >= 2;
  let pick = -1;
  let pickRun = 0;
  let pickFar = Infinity;
  for (let j = lo; j < flat.length && flat[j].k <= cur + ahead; j++) {
    if (!sameWord(heard.at(-1).w, flat[j].w)) continue;
    // Going forward only new words count (not heard before and not used to
    // move already); going back, all of them.
    const { all, ahead: fresh } = runTo(flat, heard, j, at);
    const d = flat[j].k - cur;
    let ok;
    if (d === 0) ok = j === at || (j > at && ((j - at <= 3 && !commonWord(flat[j].w)) || strong(fresh)));
    else if (d === 1) ok = (fresh.n >= 2 && fresh.strong >= 1 && fresh.first <= starts[flat[j].k] + 1) || strong(fresh);
    else ok = d > 1 ? strong(fresh) : d === -1 && strong(all);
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
 * Follow my voice for one open script, fresh, at `line` (the line at the reading line; -1 before the
 * first): `follow` is where the voice is (followStart, then followWords), `final` how many of this speech
 * session's results are final and already followed, `linkKey` and `linkAt` the link the voice last opened
 * by its label ("s:l") and the session's result it was heard in, `skip` the words heard before the reader
 * last moved the place (voiceAt), never followed (see keptWords), or null, and `linkFrom` the first of the
 * session's results whose words may open a link (those finished before that move never do).
 */
export function voiceStart(line) {
  return { follow: followStart(line), final: 0, linkKey: "", linkAt: -1, skip: null, linkFrom: 0 };
}

/** A new speech session numbers its results from 0 again: the place and the opened link stay. */
export function voiceSession(voice) {
  return { ...voice, final: 0, linkAt: -1, skip: null, linkFrom: 0 };
}

/**
 * Scrolled by hand, a section jump or the line moved: follow on from `line`, the line at the reading
 * line. Still on the followed line, the place in it is kept; so it is when the followed line shares the
 * row there, `line` (the first on it) to `upTo` (the last). `results` are the session's results heard so
 * far (as voiceStep last had them): the words of those not followed yet (the unfinished phrase, which the
 * speech service sends again with every new word) were said at the old place, so they count as heard and
 * only words said after the move are followed (the service can correct a phrase, finish it shorter than it
 * had it, or move words between its unfinished results, and the next phrase is all new). `skip` keeps them
 * by result, `heard`, from result `from` (the first not followed). The results finished before the move
 * were followed already: they never open a link after it (`linkFrom`), so a label said before the move
 * opens its link only when said again. `shown` is the line marked as being read (the followed one when
 * none is): when it is on that row too, nothing has moved and the same state comes back.
 */
export function voiceAt(voice, line, upTo = line, results = [], shown = voice.follow.line) {
  const on = (k) => k >= Math.max(0, line) && k <= Math.max(0, upTo);
  const kept = on(voice.follow.line);
  if (kept && on(shown)) return voice;
  const heard = results.slice(voice.final).map((r) => speechWords(r.transcript));
  const skip = heard.some((words) => words.length) ? { from: voice.final, heard } : null;
  return { ...voice, follow: kept ? voice.follow : followStart(line), skip, linkFrom: voice.final };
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
 * Where `heard` stands in `words` as one run: how many words up to its end, or -1.
 */
function runEnd(words, heard, from = 0, before = words.length) {
  for (let at = from; at < before && at + heard.length <= words.length; at++) {
    if (heard.every((word, j) => words[at + j] === word)) return at + heard.length;
  }
  return -1;
}

/**
 * Where the phrase heard at the move, `skip` (voiceAt), ends now: the number of the first result after it.
 * Until every result has finished, each result there was at the move belongs to it, however the speech
 * service corrects, moves or finishes its words (taking a new phrase there for the old one only waits; the
 * other way round would pull the page back), and so does a newer one whose front goes on with the rest of
 * the heard words, where the results before it stop (the service split it, maybe correcting it too:
 * heardLead); once taken for it, it stays part of it (`skip.joined`, voiceStep), also when the service
 * corrects its front later. The end is kept (`skip.end`, voiceStep) once the results there were at the move
 * have finished up to the last heard word (heardUpTo; a word left out or corrected inside does not leave a
 * rest), or one of them is gone (the service finished the old phrase as fewer results), or, when they
 * finished before the last heard word, once a newer finished result there does not go on with the rest
 * (an unfinished one may still grow into it, so it waits), or the newer results that do have finished up
 * to it too (they stay taken for its rest). Once a newer result was taken for its rest, only the last two
 * ways count, or a finished result after the taken ones (they finished short). A result after the end is
 * a new phrase, also one that goes on with the same words, so a phrase said again is not lost.
 */
function oldEnd(all, skip) {
  if (skip.end !== undefined) return skip.end;
  const { from, heard } = skip;
  const words = heard.flat();
  let end = Math.min(Math.max(from + heard.length, skip.joined ?? 0), all.length);
  while (end < all.length && heardLead(all[end], words, ...leadAt(all.slice(from, end).flat(), words))) end++;
  return end;
}

/**
 * Where a rest of the heard words, `words`, may begin after the words `done` (heardLead's `at` and `found`):
 * where they stop (heardUpTo), and just after the last of them found there, before any words behind it
 * (a filler there may stand in for a heard word the service then sends in a result of its own).
 */
function leadAt(done, words) {
  return [heardUpTo(done, words, 1), heardUpTo(done, words, 1, false)];
}

/**
 * How many of a newer result's first words, `result`, belong to the heard words, `words`: a run of the rest
 * of them at its front, from where the results before it stop (`at`, heardUpTo, give or take a word): two or
 * more, maybe after one word the service put in front or corrected; or one not common word right there,
 * one heard word on (the service dropped the word before it) or from `found` on (leadAt: the words before
 * it stood in for heard ones); or three or more within two words of there
 * after two such words; then on over single corrected, added or dropped words while two or more match
 * again behind them.
 * Words match as following matches them (sameWord: a cut-off word, or one letter off in a longer word).
 * 0 when its front has none: heard words further on in it, also a common pair, are new.
 */
function heardLead(result, words, at, found = at) {
  const run = (i, p) => {
    let k = 0;
    while (i + k < result.length && p + k < words.length && sameWord(result[i + k], words[p + k])) k++;
    return k;
  };
  let lead = 0;
  for (let i = 0; i < Math.min(3, result.length); i++) {
    for (let p = Math.max(0, at - 1); p < (i === 2 ? Math.min(at + 3, words.length) : words.length); p++) {
      const k = run(i, p);
      const one = i === 0 && p >= Math.min(found, at) && p <= at + 1 && !commonWord(result[0]);
      if (k < (i === 2 ? 3 : one ? 1 : 2)) continue;
      let e = i + k;
      let q = p + k;
      for (let gap; (gap = [[1, 1], [1, 0], [0, 1]].find(([de, dq]) => run(e + de, q + dq) >= 2)); ) {
        const n = run(e + gap[0], q + gap[1]);
        e += gap[0] + n;
        q += gap[1] + n;
      }
      lead = Math.max(lead, e);
    }
  }
  return lead;
}

/**
 * How far into the heard words, `words`, the words `done` go: just after the last of them found there in
 * order (each at most `gap` heard words past the one before, so a corrected, added or left-out word is
 * passed over), plus one for each word behind it (a corrected last word stands for the heard one). With
 * none found there, their number. Where a rest may begin (heardLead, keptWords) `gap` is 1: heard words a
 * finished result passed over may have been moved into the next result, not dropped. With `behind` false,
 * the words behind the last one found do not count.
 */
function heardUpTo(done, words, gap = 3, behind = true) {
  let q = 0;
  let after = done.length;
  done.forEach((word, i) => {
    const p = words.indexOf(word, q);
    if (p >= 0 && p - q <= gap) { q = p + 1; after = done.length - i - 1; }
  });
  return Math.min(q + (behind || !q ? after : 0), words.length);
}

/**
 * Where the last run of two or more of the heard words, `words`, ends in `result` within its first `limit`
 * words; 0 when none (corrected to words the old phrase never had in a row, it is new).
 */
function lastRunEnd(result, words, limit = result.length) {
  for (let i = Math.min(result.length, limit) - 2; i >= 0; i--) {
    for (let p = 0; p + 1 < words.length; p++) {
      if (result[i] === words[p] && result[i + 1] === words[p + 1]) return i + 2;
    }
  }
  return 0;
}

/**
 * Where the heard words still left, `left`, end in `result`, a result taken for their rest: the end of the
 * last of its words that matches them in order (sameWord), each within three of the one before, among its
 * first words, as many as they are and two more, and the word after it when only the last heard word is
 * still left (a corrected last word stands for the heard one), or its first word when a single heard word
 * is left and none matches (that word corrected). Other words the service dropped or corrected at its end
 * do not count, so new words said behind a shortened rest are followed.
 */
function restEnd(result, left) {
  let q = 0;
  let end = 0;
  for (let i = 0; i < Math.min(result.length, left.length + 2); i++) {
    const p = left.findIndex((word, k) => k >= q && k - q <= 3 && sameWord(result[i], word));
    if (p >= 0) { q = p + 1; end = i + 1; }
  }
  return (end || left.length === 1) && q === left.length - 1 ? Math.min(end + 1, result.length) : end;
}

/**
 * Each result's words, `all` (by its number), without those heard before the reader moved the place,
 * `skip` (voiceAt). The speech service sends an unfinished phrase again with every new word, may correct
 * it on the way, and move words from one unfinished result into another. A result after the old phrase
 * (oldEnd) is all followed, the same words said again in it too. In the old phrase the heard words are
 * first looked for as one run, starting in one of the results there were at the move: where it still
 * stands, it and any words put in front of it were said at the old place, and only the words behind it
 * count. Otherwise each of those results is looked at on its own, the same way: where the service changed
 * its words, none of it counts, also once finished. In a result begun after the move, the words up to the
 * end of the heard words it has (heardLead) do not count, nor those up to the last two or more of the heard
 * words still left in a row near its front (lastRunEnd), so a rest still growing word by word waits, also
 * the result just after an old phrase not yet ended; in one already taken for the rest of the old phrase,
 * which the service may correct anywhere since, nor do its words up to where the heard words still left
 * end in it (restEnd; as many as were left when it was taken, `skip.rest`, less those of the taken results
 * before it), so new words said behind it count, also a pair said again in them.
 */
function keptWords(all, skip) {
  if (!skip) return all;
  const { from, heard } = skip;
  const upTo = from + heard.length;
  const end = oldEnd(all, skip);
  let cut = runEnd(all.slice(from, end).flat(), heard.flat(), 0, all.slice(from, Math.min(upTo, end)).flat().length);
  const newer = (result, i) => {
    const [at, found] = leadAt(all.slice(from, i).flat(), heard.flat());
    const lead = heardLead(result, heard.flat(), at, found);
    const rest = Math.max(heard.flat().length - at, (skip.rest ?? 0) - all.slice(upTo, i).flat().length);
    const left = rest ? heard.flat().slice(-rest) : [];
    const run = lastRunEnd(result, left, rest + 2);
    return result.slice(Math.max(lead, run, i >= (skip.joined ?? 0) ? 0 : restEnd(result, left)));
  };
  return all.map((result, i) => {
    if (i === end && skip.end === undefined && i >= upTo && cut < 0) return newer(result, i);
    if (i < from || i >= end) return result;
    if (i >= upTo && cut < 0) return newer(result, i);
    if (cut < 0) {
      if (!heard[i - from].length) return result;
      const at = runEnd(result, heard[i - from]);
      return at < 0 ? [] : result.slice(at);
    }
    const drop = Math.min(cut, result.length);
    cut -= drop;
    return result.slice(drop);
  });
}

/**
 * The skipped words, `skip`, once there are `count` results: a result gone (its words moved into one
 * before it, or the phrase finished shorter) gives its words to the last one still there, and a result
 * later in its place is new. With none of them left, nothing is skipped.
 */
function skipLeft(skip, count) {
  if (skip?.joined > count) skip = { ...skip, joined: count };
  if (!skip || count >= skip.from + skip.heard.length) return skip;
  const left = count - skip.from;
  if (left <= 0) return null;
  return { ...skip, heard: [...skip.heard.slice(0, left - 1), skip.heard.slice(left - 1).flat()] };
}

/**
 * One speech recognition event, followed. `lines` are the spoken lines' speechWords (as for
 * followWords), `voice` the open script's state (voiceStart or an earlier step), `results` all of this
 * session's results so far, each `{ transcript, isFinal }`. `links` are the link candidates whose label
 * opens them when said ({ label, key, url }, url as the main screen would show it; in priority order, as
 * for heardLink) and `shownUrl` the page the main screen shows now. Returns `{ voice, line, link }`:
 * the new state (`voice` is not changed), the line being read now, interim words included (-1 while
 * nothing has been followed), and the candidate to open now, or null.
 *
 * Each final result is followed once, in order; the interim words after them are tried from there and
 * dropped, so no word counts twice. A label counts when it is heard in the last 3 results (from the
 * result it starts in: the speech service can end a result in the middle of a label). That echo of
 * a label never opens its link again: only the label heard in a later result does, and only when the
 * main screen shows something else (heard while it is already there, its echo stays quiet too).
 * Words heard before the reader moved the place (keptWords, `linkFrom`) count for neither lines nor labels.
 */
export function voiceStep(lines, voice, results, { links = [], shownUrl = "" } = {}) {
  const was = voice.skip ?? null;
  let skip = skipLeft(was, results.length);
  let { follow, final, linkKey, linkAt } = voice;
  const linkFrom = voice.linkFrom ?? 0;
  const all = results.map((r) => speechWords(r.transcript));
  // The old phrase (oldEnd): its end is kept once it has finished, and a newer result taken for its rest
  // stays so, with the number of heard words that were still left then (`skip.rest`).
  if (skip && skip.end === undefined) {
    const upTo = skip.from + skip.heard.length;
    const gone = results.length < was.from + was.heard.length;
    const end = oldEnd(all, skip);
    const heard = skip.heard.flat();
    const held = skip.joined > upTo; // a rest taken for it stays left out until that has finished too
    const rest = skip.rest ?? heard.length - heardUpTo(all.slice(skip.from, upTo).flat(), heard, 1);
    if (!held && end === upTo && results[upTo - 1].isFinal && (gone || heardUpTo(all.slice(skip.from, upTo).flat(), heard) >= heard.length)) skip = { ...skip, end: upTo };
    else if (!held && end === upTo && results[upTo - 1].isFinal && results[upTo]?.isFinal && all[upTo].length) skip = { ...skip, end: upTo };
    else if (end > upTo && results[end - 1].isFinal && heardUpTo(all.slice(skip.from, end).flat(), heard) >= heard.length) skip = { ...skip, end, joined: end, rest };
    else if (end > upTo && results[end - 1].isFinal && results[end]?.isFinal && all[end].length) skip = { ...skip, end, joined: end, rest };
    else if (end > Math.max(upTo, skip.joined ?? 0)) skip = { ...skip, joined: end, rest };
  }
  // The words heard before the reader moved the place are left out.
  const words = keptWords(all, skip);
  for (; final < results.length && results[final].isFinal; final++) follow = followWords(lines, follow, words[final]);
  let now = follow;
  for (let i = final; i < results.length; i++) now = followWords(lines, now, words[i]);
  const line = now.moved ? now.line : -1;
  // The words heard from result `i` to the newest, without those heard before the reader moved the place.
  const from = (i) => words.slice(Math.max(i, linkFrom)).map((w) => ` ${w.join(" ")}`).join("");
  const said = heardLink(links, from(Math.max(0, results.length - 3)));
  const next = (link = null) => ({ voice: { follow, final, linkKey, linkAt, skip, linkFrom }, line, link });
  if (!said) return next();
  // Heard in the result the label starts in, also when the speech service split it over two results.
  let at = results.length - 1;
  while (at > 0 && !heardLink([said], from(at))) at--;
  const fresh = said.key !== linkKey || (at > linkAt && said.url !== shownUrl);
  if (!fresh) {
    if (said.key === linkKey) linkAt = Math.max(linkAt, at);
    return next();
  }
  linkKey = said.key;
  linkAt = at;
  return next(said);
}
