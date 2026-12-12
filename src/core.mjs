// Prompter core: script parser, presets, checker and #s= link encoding.
// Single source of truth for the page (inlined by scripts/build.mjs), the
// /mcp Worker and the tests. Keep it import-free: the build strips `export`.

export const SITE = "https://prompter.techies.tools";
export const MAX_SCRIPT_CHARS = 100_000;
export const MAX_DECODED_BYTES = 1_000_000;

// ---------- Format ----------

export const FORMAT = [
  { syntax: "### **TITLE · mm:ss**", meaning: "Starts a section. The time is optional and is when the section should start." },
  { syntax: "- Label: https://full-url", meaning: "A link, on its own line. Right under the title (before or after the QL), the first link opens on the main screen when the section starts; the others are on number keys. Or put a link where you talk about it: it opens automatically when you reach that line, and the prompter shows a small marker there. Every link of a section is also listed, small, at the top of the section; number keys 1–9 open them any time." },
  { syntax: "[words](https://full-url)", meaning: "A link inside a spoken line, a bullet or a Next:/Now: line. The prompter shows only the words, like the rest of the line with a faint underline, and opens the link on the main screen when that line reaches the reading line. Only the words count towards the line's length. Not in QL lines, [reminders] or titles." },
  { syntax: "QL: question", meaning: "The one main question of the section. Read it silently and answer it in your own words; it is not read aloud. Shown at the top of the section." },
  { syntax: "Plain line", meaning: "A spoken line. Spoken lines next to each other form one paragraph; a blank line starts the next. End a line with a comma or a full stop: the prompter starts a new row only there." },
  { syntax: "Next: … / Now: …", meaning: "A transition: where you are going, then what you do now." },
  { syntax: "[text]", meaning: "A private reminder, shown small." },
  { syntax: "[Your words: what to talk about]", meaning: "A reminder to say something in your own words. Follow my voice and auto-scroll stop there and it fills the whole screen, with the next line small under it. The script goes on when the first three words of the next line are said (with Follow my voice), or on Space, arrow down or a tap. So start the next line with at least three words that are not likely to come up in the free talk. Give it a line of its own; text after the bracket on the same line is the next spoken line. It counts towards the line's words, so keep it short, like [Your words: why I switched]." },
  { syntax: "[Face full] · [Face small, bottom right] · [Face: Scene name]", meaning: "A camera cue inside a reminder, as its own sentence starting with Face. With the CamFrame link on, the prompter tells CamFrame (the camera window on this computer) when the cue reaches the reading line: Face full fills the screen, Face small goes back to the small view (optionally at top left, top right, bottom left, bottom right, left, right or center), Face: Name applies that saved CamFrame Scene. It counts towards the line's words, so keep it short, like [Share screen. Face small.]." },
  { syntax: "[Spotlight: words]", meaning: "A spotlight inside a reminder, as its own sentence starting with Spotlight:. With the helper connected, the page on the main screen zooms in on those words (as they are written on that page, at most 80 characters) and dims the rest when the next spoken line reaches the reading line, and goes back when that part is over. Its words run to the end of the reminder, to a Face sentence, or to a full stop before a capital letter, where the next note starts, so put words holding such a stop in quotes, like [Spotlight: “the St. Louis plan”]. Put a spoken line after it in the same section or it never goes on. The page is the one on the main screen at that line (the section's link, or the one before it). It counts towards the line's words, so keep it short, like [Spotlight: the pricing table]." },
  { syntax: "- text", meaning: "A bullet point." },
  { syntax: "---", meaning: "A divider. Ignored, so use it freely." },
];

export const PRESETS = {
  lex: {
    name: "lex",
    label: "Lex",
    summary: "Lex's own style: very short lines, one main question per section, strict order.",
    maxWords: 5,
    severity: "error",
    requireQL: true,
    qlFirst: true,
    strictTitles: true,
    pairedTransitions: true,
    prepThenIntro: true,
    rules: [
      "Order: prep first, then intro, then the show.",
      "Section titles: small (five words or fewer), numbered, ALL CAPS, with start time. PREP needs no number or time; INTRO needs no number.",
      "Each section: links either first (the first link under the title opens when the section starts; the others are on number keys) or on the line where you talk about them (they open when you reach that line): on a line of their own, or inside the spoken line as [words](https://full-url). Then one QL main question, then lines of five words or fewer (URLs do not count; for a link inside a line only its words count). This includes the intro, transitions and reminders. PREP needs no QL.",
      "Transitions are two short lines: `Next: …` then `Now: …`.",
      "Livestreams: one main topic in depth for most of the stream; the last 5–10 minutes for other things you worked on. The title and thumbnail promise the main topic.",
    ],
  },
  default: {
    name: "default",
    label: "Default",
    summary: "Same format with softer limits. Problems are warnings, not errors.",
    maxWords: 10,
    severity: "warning",
    requireQL: false,
    qlFirst: false,
    strictTitles: false,
    pairedTransitions: false,
    prepThenIntro: false,
    rules: [
      "Every section has a title. A start time is optional.",
      "Put a link first under the title (the first link under the title opens when the section starts; the others are on number keys), or on the line where you talk about it to open it when you reach that line: on a line of its own, or inside the spoken line as [words](https://full-url).",
      "Keep lines short: a warning above ten words (URLs do not count; for a link inside a line only its words count).",
      "A QL main question is optional; use at most one per section.",
    ],
  },
};

/**
 * The preset names. A name is a preset only when it is in this list, the settings table's choices for the
 * preset (src/settings.mjs): never a name every object has, such as "__proto__" or "toString".
 */
export const PRESET_NAMES = Object.keys(PRESETS);

/** Whether `name` is one of PRESET_NAMES. */
export function isPreset(name) {
  return PRESET_NAMES.includes(name);
}

export function getPreset(name) {
  return isPreset(name) ? PRESETS[name] : PRESETS.default;
}

export const EXAMPLE_SCRIPT = `### **PREP**

- Demo: https://example.com

- Water within reach
- Phone on silent
- Demo page open

---

### **INTRO · 00:00**

QL: Why should they stay?

Writing scripts takes too long.
Reading them looks stiff.
Today: a calmer way.

Hi, I'm Sam. Welcome.

Next: the big idea.
Now: one question each.

---

### **1 · ONE QUESTION · 01:30**

- Example: https://example.com

QL: Why one question per section?

[Answer in your own words]

One question keeps you focused.
You answer, not recite.
Short lines guide your eyes.

Next: show the tool.
Now: links on screen.

---

### **2 · LINKS ON SCREEN · 06:00**

- Docs: https://developer.mozilla.org/

QL: How do links help viewers?

The docs open first.
Then the video plays.
- Video: https://www.youtube.com/watch?v=aqz-KE-bpKQ
The main screen follows along.

Next: wrap up.
Now: the takeaway.

---

### **3 · WRAP UP · 12:00**

QL: What should they try first?

- Write one question
- Five words per line
- Links where you talk

Thanks for watching.
`;

/**
 * The demo the page opens from its start screen ("Try the demo"): how to be a
 * better speaker with a prompter. It follows the "lex" preset and teaches the
 * format by example, including a Your words reminder (section 1), a quoted
 * spotlight on the Eye contact page (section 2) and camera cues for CamFrame
 * (section 4 uses the two layout Scenes the page saves
 * in CamFrame, a corner and full; sections 2 and 5 use the corner for a page on the main screen),
 * a link that opens itself and one inside a sentence (section 5).
 */
export const DEMO_SCRIPT = `### **PREP**

- Water within reach
- Phone on silent
- Camera at eye level
- Text right under the lens
- Read it once aloud

---

### **INTRO · 00:00**

QL: Why use a prompter?

Reading a script sounds stiff.
Memorising takes too long.
A prompter gives you anchors.
Not words to recite.
Today: speak, don't read.

Next: one question each.
Now: why questions work.

---

### **1 · ANSWER, DON'T RECITE · 00:45**

QL: Why answer, not recite?

[Read the question silently.]

Answer in your own words.
[Your words: Why use prompts?]
You sound more like yourself.
Short lines are reminders.
Glance down, then look up.

Next: eyes and camera.
Now: keep eye contact.

---

### **2 · EYES ON THE LENS · 02:00**

- Eye contact: https://en.wikipedia.org/wiki/Eye_contact

QL: Where should your eyes be?

[Turn on the CamFrame link.]
[Face small, bottom right]
[Spotlight: "Eye contact"]
Put text under the camera.
Choose a narrow column.
Your eyes move less.
Read at the dashed line.
Look up between lines.
[Face full]

Next: pace and pauses.
Now: slow down a bit.

---

### **3 · PACE AND PAUSES · 03:30**

QL: How fast should you go?

Slower than feels natural.
Pause at every full stop.
Breathe between sections.
Let the scroll follow you.
Try Follow my voice.

Next: your camera on cue.
Now: camera lines explained.

---

### **4 · CAMERA ON CUE · 05:00**

- Webcam: https://en.wikipedia.org/wiki/Webcam

QL: How does the camera follow?

Camera lines switch your view.
[Face: Live right large]
Camera right, page left.
[Face: Live small corner]
Small camera, bottom corner.
[Face small, top left]
Same size, top left.
[Face full]
The camera fills the screen.

Next: show your screen.
Now: links open themselves.

---

### **5 · SHOW, DON'T TELL · 06:00**

QL: When should viewers see it?

[Face small, bottom right]
Your camera makes room.
Put links where you speak.
Like this one, right now:
- Teleprompter: https://en.wikipedia.org/wiki/Teleprompter
It opens on your screen.
Exactly when you reach it.
Or [mid-sentence, like this](https://en.wikipedia.org/wiki/Hyperlink).
[Face full]
Back to your full face.

Next: practise once.
Now: rehearse before recording.

---

### **6 · PRACTISE AND RECORD · 07:30**

QL: What makes it feel natural?

Do one dry run.
Mark where you stumble.
Shorten those lines.
Smile at the lens.
Then press record.
`;

/** Plain-text format guide for one preset, used by the MCP and docs. */
export function formatGuide(presetName) {
  const preset = getPreset(presetName);
  return [
    "# Prompter script format",
    "",
    "A prompter script is plain Markdown. The prompter shows it big, scrolls it, and opens each section's links on a second \"main screen\" window.",
    "",
    ...FORMAT.map((f) => `- \`${f.syntax}\`: ${f.meaning}`),
    "",
    "Text before the first section is ignored, so you can keep notes there.",
    "",
    `## Preset: ${preset.name}`,
    "",
    preset.summary,
    "",
    ...preset.rules.map((r) => `- ${r}`),
    "",
    "## Example",
    "",
    "```markdown",
    EXAMPLE_SCRIPT.trim(),
    "```",
  ].join("\n");
}

// ---------- Camera cues ----------

/** Where "Face small, …" can put the camera view (CamFrame's names). */
export const FACE_SPOTS = ["top-left", "top-right", "bottom-left", "bottom-right", "left", "right", "center"];

/**
 * The camera cue in a [reminder]'s text: a sentence that starts with "Face"
 * ("Face full", "Face small", "Face small, bottom right", "Face: Demo").
 * Returns null (no cue), { cue: { size, position?, scene? } } or
 * { problem } for a sentence that starts with Face but is no cue.
 */
export function faceCue(note) {
  const sentences = String(note ?? "").split(/[.;!?]+/).map((t) => t.trim()).filter((t) => /^face\b/i.test(t));
  if (!sentences.length) return null;
  const said = sentences[0];
  if (sentences.length > 1) return { problem: `"${sentences.join(". ")}": one camera cue per line.` };
  const scene = said.match(/^face\s*:\s*(.*)$/i);
  if (scene) {
    const name = scene[1].trim();
    if (!name) return { problem: `"${said}": name a CamFrame Scene after "Face:", like "Face: Demo".` };
    if (name.length > 40) return { problem: `"${said}": CamFrame Scene names have at most 40 characters.` };
    return { cue: { size: "small", scene: name } };
  }
  const size = said.match(/^face\s+(full|small)\b\s*,?\s*(.*)$/i);
  if (!size) return { problem: `"${said}" is not a camera cue: use "Face full", "Face small" (with a place, like "Face small, bottom right") or "Face: Scene name".` };
  const full = size[1].toLowerCase() === "full";
  const place = size[2].trim().toLowerCase().replace(/^centre$/, "center").replace(/[\s-]+/g, "-");
  if (!place) return { cue: { size: full ? "full" : "small" } };
  if (!FACE_SPOTS.includes(place)) return { problem: `"${said}": "${size[2].trim()}" is not a place; use top left, top right, bottom left, bottom right, left, right or center.` };
  if (full) return { problem: `"${said}": Face full fills the screen; a place goes only with Face small.` };
  return { cue: { size: "small", position: place } };
}

// ---------- Spotlight cues ----------

// A reminder's sentences: a stop ends one only before a space, so "Node.js 2.5" stays whole.
const sentencesOf = (note) => String(note ?? "").split(/(?<=[.;!?])\s+/).map((t) => t.trim()).filter(Boolean);
const isSpot = (sentence) => /^spotlight\b/i.test(sentence);
// A page's words may hold stops ("Yahoo! Finance", "the U.S. plan"), so a spotlight goes on past one,
// up to a Face sentence, another Spotlight one, or a full stop before a capital letter: the next note
// starts there. While the words are in quotes and the quote is still open, none of these ends them.
const matchingQuoteOpen = (spot) => /^spotlight\s*:\s*(“[^”]*|"[^"]*)$/i.test(spot);
const quoteOpen = (spot) => /^spotlight\s*:\s*["“][^"”]*$/i.test(spot);
const nextNote = (spot, t) => /^face\b/i.test(t) || (spot.endsWith(".") && /^\p{Lu}/u.test(t));
const missingSpotQuote = "Add the missing closing quote after the spotlight words.";
const spotParts = (note, stillOpen = matchingQuoteOpen) => {
  const spots = [];
  const rest = [];
  let open = false;
  for (const t of sentencesOf(note)) {
    if (isSpot(t)) { spots.push(t); open = true; }
    else if (open && (stillOpen(spots.at(-1)) || !nextNote(spots.at(-1), t))) spots[spots.length - 1] += ` ${t}`;
    else { rest.push(t); open = false; }
  }
  // Prefer matching outer quotes over nested ones. Then try a mixed pair before
  // treating the quote as missing and recovering any camera cue after it.
  if (spots.some(stillOpen)) return spotParts(note, stillOpen === matchingQuoteOpen ? quoteOpen : () => false);
  return { spots, rest };
};

/**
 * The spotlight in a [reminder]'s text: a sentence that starts with "Spotlight:" and names the words
 * to zoom in on, on the main screen's page. Returns null (no spotlight), { spot: { words } } or
 * { problem } for a sentence that starts with Spotlight but is no cue.
 */
export function spotCue(note) {
  const said = spotParts(note).spots.map((t) => t.replace(/[.;!?]+$/, ""));
  if (!said.length) return null;
  if (said.length > 1) return { problem: `"${said.join(". ")}": one spotlight per line.` };
  const m = said[0].match(/^spotlight\s*:\s*(.*)$/i);
  if (!m) return { problem: `"${said[0]}" is not a spotlight: write "Spotlight:" and the words to mark, like "Spotlight: the pricing table".` };
  if (quoteOpen(said[0])) return { problem: missingSpotQuote };
  const words = m[1].replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  if (!words) return { problem: `"${said[0]}": name the words to mark after "Spotlight:", like "Spotlight: the pricing table".` };
  if (words.length > 80) return { problem: `"${said[0]}": a spotlight's words have at most 80 characters.` };
  return { spot: { words } };
}

/** A reminder's text without its spotlight (what is left for the camera cue). */
export function spotRest(note) {
  return spotParts(note).rest.join(" ");
}

/**
 * The camera cues the "Camera cues" list offers, each `{ label, text }` with `text` the whole cue line in
 * the existing syntax ("[Face full]", "[Face small, bottom right]", "[Face: Scene name]"). `layouts` are the
 * layout Scene names (offered first, whether or not they are saved yet); `scenes` are the names CamFrame
 * lists. Only a text that faceCue reads back as the same cue is offered, so a Scene name with a full stop,
 * semicolon, ! or ?, a bracket or more than 40 characters is left out.
 */
export function cueChoices(scenes = [], layouts = []) {
  const choices = [{ label: "Face full (fill the screen)", text: "[Face full]" }, { label: "Face small (keep the place)", text: "[Face small]" }];
  for (const spot of FACE_SPOTS) choices.push({ label: `Face small, ${spot.replace("-", " ")}`, text: `[Face small, ${spot.replace("-", " ")}]` });
  const seen = new Set();
  for (const [name, layout] of [...layouts.map((n) => [n, true]), ...scenes.map((n) => [n, false])]) {
    const key = String(name).toLowerCase();
    if (seen.has(key) || typeof name !== "string" || /[\[\]\n]/.test(name)) continue;
    seen.add(key);
    if (faceCue(`Face: ${name}`)?.cue?.scene !== name.trim() || name !== name.trim()) continue;
    choices.push({ label: `Scene: ${name}${layout ? " (layout)" : ""}`, text: `[Face: ${name}]` });
  }
  return choices;
}

/**
 * Where the cue line `cue` can go in the script `md` for a caret at `from`, by the format's own reading (parse):
 * `{ at, insert }` (put `insert` at `at`), or null when the cue would not be read there (above the first
 * section title, outside the start and end markers). A cue never splits a line: a caret inside a line puts it
 * after that line. It also never lands ahead of a section's top links or its question line (that would turn the
 * links into inline ones and the question line into a later one), so from such a place it goes on to the next
 * line that is fine.
 */
export function cueInsertion(md, from, cue) {
  const shape = (t) => {
    const sections = parse(t);
    return {
      cues: sections.flatMap((s) => s.entries).filter((e) => e.cue).length,
      top: sections.flatMap((s) => s.links).filter((l) => !l.inline).length,
      ql: sections.map((s) => s.entries.find((e) => e.type !== "link")?.type === "ql"),
      pairs: check(t, "lex").problems.filter((p) => p.code === "transition-pair").length, // a cue between a Next: line and its Now: line breaks their pairing
    };
  };
  const base = shape(md);
  const lineStart = md.lastIndexOf("\n", from - 1) + 1;
  let at = from;
  for (let tries = 0; ; tries++) { // each try moves on to a later line, and the end of the text stops it
    if (tries > 0 || at > lineStart) { // inside or at the end of a line: after that line
      if (tries > 0 && at >= md.length) return null; // the end of the text was the last place
      const next = md.indexOf("\n", tries > 0 ? at + 1 : at);
      at = next < 0 ? md.length : next;
    }
    const before = md.slice(0, at), after = md.slice(at);
    const insert = `${before && !before.endsWith("\n") ? "\n" : ""}${cue}${after.startsWith("\n") ? "" : "\n"}`;
    const now = shape(before + insert + after);
    if (now.cues !== base.cues + 1) return null; // not read there: nowhere nearby is better
    if (now.pairs <= base.pairs && now.top === base.top && now.ql.length === base.ql.length && now.ql.every((q, i) => q === base.ql[i])) return { at, insert };
  }
}

// ---------- Parsing ----------

const timeRe = /^(.*?)\s*·\s*(\d{1,3}:\d{2})\s*$/;
const linkRe = /^-\s*(?:(.+?):\s+)?(https?:\/\/\S+)\s*$/;
const headingRe = /^#{2,3}\s+(.*)$/;
// "[words](https://full-url)" inside a line. The address may hold one level of
// brackets, as Wikipedia addresses do.
const textLinkRe = /\[([^[\]]*[^\s[\]][^[\]]*)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/gi;

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ""; }
}

/**
 * Links written inside a line as "[words](https://full-url)". Returns the
 * line's plain text (each link replaced by its words) and spans: where each
 * link's words sit in that text ({ from, to, label, url }).
 */
export function textLinks(line) {
  const text = String(line ?? "");
  const spans = [];
  let plain = "";
  let at = 0;
  for (const m of text.matchAll(textLinkRe)) {
    plain += text.slice(at, m.index);
    const label = m[1].trim();
    spans.push({ from: plain.length, to: plain.length + label.length, label, url: m[2] });
    plain += label;
    at = m.index + m[0].length;
  }
  return { text: plain + text.slice(at), spans };
}

/**
 * One trimmed line as the lines it stands for: a [Your words: …] reminder with more after it on the same
 * line (spoken words, another [reminder]) is that reminder, then the rest; so is a camera cue or spotlight
 * at its end, as its own sentence. Any other line is itself.
 */
export function splitOwnWords(line) {
  const m = /^(\[your words:[^[\]]*[^\s[\]][^[\]]*\])(?!\()\s*(.*)$/i.exec(line);
  if (!m) return [line];
  const parts = m[2] ? [m[2]] : [];
  for (const cue of m[1].matchAll(/[.!?]\s+(?=face\b|spotlight:)/gi)) {
    const at = cue.index + cue[0].length;
    const rest = `[${m[1].slice(at)}`;
    const note = classify(rest);
    if (note.cue || note.spot || note.spotProblem === missingSpotQuote) return [`${m[1].slice(0, cue.index + 1)}]`, rest, ...parts];
  }
  return [m[1], ...parts];
}

/** Classify one trimmed line of a section body. A [Your words: …] reminder has its words in `own`. */
export function classify(line) {
  if (!line) return { type: "gap" };
  if (line === "---" || /^(OPEN|Links to open):?$/i.test(line)) return { type: "skip" };
  const link = line.match(linkRe);
  if (link) return { type: "link", label: link[1] || hostOf(link[2]) || link[2], url: link[2] };
  if (/^QL:/i.test(line)) return { type: "ql", text: line.replace(/^QL:\s*/i, "") };
  // A [reminder] line; one that starts with a [words](https://…) link is spoken.
  if (/^\[.*\]$/.test(line) && !/^\[[^[\]]*\]\(https?:\/\//i.test(line)) {
    const note = { type: "note", text: line.slice(1, -1) };
    const own = /^your words:\s*(\S.*)$/i.exec(note.text);
    if (own) return { ...note, own: own[1].trim() };
    const face = faceCue(spotRest(note.text));
    const spot = spotCue(note.text);
    return { ...note, ...face, ...(spot?.spot ? { spot: spot.spot } : spot ? { spotProblem: spot.problem } : {}) };
  }
  let entry;
  if (/^(Next week|Next):/i.test(line)) entry = { type: "next", text: line };
  else if (/^Now:/i.test(line)) entry = { type: "now", text: line };
  else if (/^[-*]\s+/.test(line)) entry = { type: "bullet", text: line.replace(/^[-*]\s+/, "") };
  else entry = { type: "say", text: line };
  const { text, spans } = textLinks(entry.text);
  return spans.length ? { ...entry, text, spans } : entry;
}

/**
 * A script's title: a `# Title` line above its first section ("" when there is none). Like parse(), it
 * reads only the script between the <!--SCRIPT-START--> and <!--SCRIPT-END--> markers when there are any.
 */
export function scriptTitle(md) {
  const text = String(md ?? "").replace(/\r/g, "");
  const body = text.split("<!--SCRIPT-START-->").pop().split("<!--SCRIPT-END-->")[0];
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (headingRe.test(line)) return "";
    const m = /^#\s+(.*)$/.exec(line);
    if (m) return m[1].replace(/\*\*/g, "").replace(/\s+#+$/, "").replace(/\s+/g, " ").trim();
  }
  return "";
}

/**
 * The script's first part: its first section after PREP and INTRO (which most scripts start with), else
 * its first ("" with none). The start screen's Continue names a script by it.
 */
export function firstPart(md) {
  const parsed = md ? parse(md) : [];
  return (parsed.find((s) => !/^(PREP|INTRO)$/i.test(s.title)) || parsed[0])?.title || "";
}

/**
 * A script's name as a video's name: its name (scriptName), but "" for a file name that names no video, as
 * Lex's script files are all called prompter.md (TOOLS-499), so their takes never share one folder.
 */
export function videoName(name) {
  const named = scriptName(name);
  return /^(prompter|script|untitled)$/i.test(named) ? "" : named;
}

/**
 * What a script's takes' folder is named after (TOOLS-499): its `# Title` line, else its name (the file it
 * was opened from, or the title the agent gave; videoName), else its first part, as the start screen names
 * it, without the part's number ("Q1 · WHAT IT DOES" → "WHAT IT DOES", never "3.5 REASONS" → "5 REASONS").
 * "" only with no script (the folder `scenes`).
 */
export function recordingName(md, name = "") {
  const part = firstPart(md);
  return scriptTitle(md) || videoName(name) || part.replace(/^\s*[a-z]?\d{1,3}\s*(?:[·:)–—-]|\.(?=\s))\s*(?=\S)/i, "") || part;
}

/**
 * Parse a script into sections. Each section has title, time, line, links,
 * items (everything but links, with gaps) and entries (all non-gap lines in
 * order, links included). Lines are 1-based in the original text.
 * A link right under the title (before any spoken or visible line; the QL
 * does not count) is a top link; one after such a line is inline
 * (`inline: true`) and `at` is its place among the section's items: it sits
 * just before items[at].
 * A spoken line may also hold links as "[words](https://full-url)": its text
 * keeps only the words, and `spans` say where each link's words are
 * ({ from, to, label, url, l }, `l` its index in the section's links). Those
 * links join `links` in reading order as inline links with `inText: true`;
 * their `at` is the index of the item that holds them.
 */
export function parse(md) {
  const text = String(md ?? "").replace(/\r/g, "");
  const startMark = "<!--SCRIPT-START-->";
  const offset = text.includes(startMark) ? text.slice(0, text.lastIndexOf(startMark)).split("\n").length - 1 : 0;
  const body = text.split(startMark).pop().split("<!--SCRIPT-END-->")[0];
  const out = [];
  let cur = null;
  body.split("\n").forEach((raw, index) => {
    const lineNo = index + 1 + offset;
    const line = raw.trim();
    const heading = line.match(headingRe);
    if (heading) {
      const title = heading[1].replace(/\*\*/g, "").trim();
      const t = title.match(timeRe);
      cur = { title: t ? t[1].trim() : title, time: t ? t[2] : "", line: lineNo, items: [], links: [], entries: [] };
      out.push(cur);
      return;
    }
    if (!cur) return;
    for (const part of splitOwnWords(line)) add(part, lineNo);
  });
  return out;

  function add(line, lineNo) {
    const entry = { ...classify(line), line: lineNo };
    if (entry.type === "skip") return;
    if (entry.type === "gap") {
      if (cur.items.length && cur.items.at(-1).type !== "gap") cur.items.push(entry);
      return;
    }
    if (/^#{1}\s|^#{4,}\s/.test(line)) entry.heading = true;
    cur.entries.push(entry);
    if (entry.type === "link") cur.links.push({ ...entry, inline: cur.items.some((it) => it.type !== "ql" && it.type !== "gap"), at: cur.items.length });
    else {
      for (const span of entry.spans || []) {
        span.l = cur.links.length;
        cur.links.push({ type: "link", label: span.label, url: span.url, line: lineNo, inline: true, inText: true, at: cur.items.length });
      }
      cur.items.push(entry);
    }
  }
}

// A row of the Lines layout ends after a comma, a full stop or the like, in any script (Latin,
// Chinese and Japanese, Arabic, Hindi), with any closing quote or bracket after it. German closes
// with “ ‘, which open a quote in English, so they count only straight after . ! ? or ….
const ROW_END = /(?:[,.;:!?…。、，；：！？،؛؟।]|[.!?…][“‘])["'”’»›」』)）\]]*$/;
// Chinese and Japanese put no space between words (the Katakana block holds the long-vowel mark ー too).
const NO_SPACE_END = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}゠-ヿ　-〿＀-￯]$/u;

/**
 * How each spoken line of a paragraph (their texts, in order) joins the next: `row` when a new
 * row starts after it (it ends after a comma, a full stop or the like; never in the middle of a
 * sentence), `space` "" after Chinese or Japanese, else " ". One entry fewer than `texts`.
 */
export function lineJoins(texts) {
  return texts.slice(0, -1).map((text) => {
    const t = text.trim();
    return { row: ROW_END.test(t), space: NO_SPACE_END.test(t) ? "" : " " };
  });
}

/**
 * The kind of block a spoken item belongs to: "para" for a spoken line (`say`, `next`, `now`),
 * "points" for a point, null for anything not spoken (a reminder, cue, link line, mark or gap).
 */
export function spokenKind(it) {
  return it.type === "say" || it.type === "next" || it.type === "now" ? "para" : it.type === "bullet" ? "points" : null;
}

/**
 * A section's items as blocks: a paragraph (lines that follow each other), a run of points, a
 * reminder or cue ("note"), a link line ("mark"). A gap item starts a new paragraph and is not a
 * block itself. `space` is the room before it: " brk" a new paragraph (after a blank line or
 * points, or a reminder, cue or link line after spoken words), " half" points under the sentence
 * leading into them (its `lead`), "" a quarter of the text size, as a reminder, cue or link line
 * heads what follows it. With `hide` (Text only) reminders, cues and link lines are not blocks
 * (a [Your words: …] reminder still is, as the reader has to speak there):
 * each ends the paragraph before it and goes in the next block's `hidden` (an "end" block holds
 * those after the last one).
 */
export function blocksOf(items, hide = false) {
  const blocks = [];
  let gap = false;
  let hidden = []; // Text only: the reminders, cues and link lines since the last block
  for (const it of items) {
    if (it.type === "gap") { gap = true; continue; }
    const kind = spokenKind(it) || (it.type === "mark" ? "mark" : "note");
    if (hide && !it.own && (kind === "mark" || kind === "note")) { hidden.push(it); gap = true; continue; }
    const prev = blocks.at(-1);
    if (prev?.kind === kind && !gap && (kind === "para" || kind === "points")) { prev.items.push(it); continue; }
    let space = "";
    if (prev && kind === "points" && prev.kind === "para") { space = " half"; prev.lead = true; }
    else if (prev && (gap || prev.kind === "points" || (kind !== "para" && prev.kind === "para"))) space = " brk";
    blocks.push({ kind, items: [it], space, hidden });
    hidden = [];
    gap = false;
  }
  if (hidden.length) blocks.push({ kind: "end", items: [], space: "", hidden });
  return blocks;
}

/**
 * The link that belongs on the main screen at a reading point: the most recent
 * one above the reading line. `si` is the section at the reading line and
 * `reached` the index (in its links) of the last inline link the reading line
 * has passed there, or -1. Each section's first top link counts from the
 * section start; inline links count from their own line. Returns { s, l } or
 * null when no link is above the reading line.
 */
export function linkAt(sections, si, reached = -1) {
  if (reached >= 0 && sections[si]?.links[reached]) return { s: si, l: reached };
  for (let k = Math.min(si, sections.length - 1); k >= 0; k--) {
    const links = sections[k].links;
    if (k < si) {
      const last = links.findLastIndex((l) => l.inline);
      if (last >= 0) return { s: k, l: last };
    }
    if (links[0] && !links[0].inline) return { s: k, l: 0 };
  }
  return null;
}

// ---------- Checking ----------

/** Words in a line, ignoring URLs, the transition label and punctuation-only tokens. */
export function countWords(text) {
  return String(text)
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(Next week|Next|Now):/i, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** YouTube start times: "90", "90s" or "1h2m30s"; anything else is 0. */
export function youtubeSeconds(t) {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(String(t));
  return parts ? (Number(parts[1] || 0) * 3600) + (Number(parts[2] || 0) * 60) + Number(parts[3] || 0) : 0;
}

/** "mm:ss" (minutes may exceed 59) to seconds. */
export function toSeconds(t) { const [m, s] = t.split(":").map(Number); return m * 60 + s; }
// "- Label: www.site.com" or "- Label: site.com/page": a link without https://.
const bareAddressRe = /^[^:]{1,40}:\s+(?:www\.\S+|[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|app|ai|co|tools|review|tv|me|uk|de|nl|eu)(?:\/\S*)?)$/i;
const isPrep = (title) => /^PREP\b/i.test(title);
const isIntro = (title) => /^INTRO\b/i.test(title);

/**
 * Check a script against a preset. Returns { preset, ok, errors, warnings,
 * sections, problems: [{ severity, code, section, title, line, message }] }.
 * `ok` means no errors; warnings never block.
 */
export function check(md, presetName) {
  const preset = getPreset(presetName);
  const sections = parse(md);
  const problems = [];
  const add = (severity, code, s, i, line, message) =>
    problems.push({ severity, code, section: s ? i + 1 : null, title: s ? s.title : "", line, message });
  const hard = preset.severity;

  if (String(md ?? "").length > MAX_SCRIPT_CHARS) {
    add("error", "too-long", null, 0, null, `Script is longer than ${MAX_SCRIPT_CHARS} characters.`);
  }
  if (!sections.length) {
    add("error", "no-sections", null, 0, null, "No sections found. Start each section with a title line like: ### **INTRO · 00:00**");
  }

  let lastTime = -1;
  sections.forEach((s, i) => {
    const where = `Section ${i + 1}${s.title ? ` (${s.title})` : ""}`;
    if (!s.title) add("error", "missing-title", s, i, s.line, `${where} has no title.`);

    if (s.time) {
      const sec = toSeconds(s.time);
      if (sec < lastTime) add("warning", "time-order", s, i, s.line, `${where} starts at ${s.time}, before the section above it.`);
      lastTime = Math.max(lastTime, sec);
    }

    if (preset.strictTitles && s.title) {
      const letters = s.title.replace(/[^\p{L}]/gu, "");
      if (letters && s.title !== s.title.toUpperCase()) add(hard, "title-caps", s, i, s.line, `${where}: write the title in ALL CAPS.`);
      if (!isPrep(s.title) && !isIntro(s.title) && !/^\d+\s*[·.:)-]/.test(s.title)) add(hard, "title-number", s, i, s.line, `${where}: number the title, like "1 · ${s.title}".`);
      if (!isPrep(s.title) && !s.time) add(hard, "title-time", s, i, s.line, `${where}: add the start time, like "· 03:00".`);
      const titleWords = countWords(s.title.replace(/^\d+\s*[·.:)-]\s*/, ""));
      if (titleWords > preset.maxWords) add(hard, "title-long", s, i, s.line, `${where}: keep the title to ${preset.maxWords} words or fewer (now ${titleWords}).`);
    }

    if (!s.entries.length) add("warning", "empty-section", s, i, s.line, `${where} is empty.`);

    // A spotlight is on while the spoken lines after it are read, in its own section only.
    const lastSaid = s.entries.findLastIndex((e) => ["say", "next", "now", "bullet"].includes(e.type));
    // Links: first under the title, or inline where they are talked about.
    for (const [n, e] of s.entries.entries()) {
      if (e.spot && n > lastSaid) add("warning", "spotlight", s, i, e.line, `${where}: "Spotlight: ${e.spot.words}" has no spoken line after it in this section, so it never goes on; move it above the line it belongs to.`);
      if (e.type === "link" && !hostOf(e.url)) add("error", "bad-link", s, i, e.line, `${where}: "${e.url}" is not a valid web address.`);
      for (const span of e.spans || []) if (!hostOf(span.url)) add("error", "bad-link", s, i, e.line, `${where}: "${span.url}" is not a valid web address.`);
      if (e.type === "bullet" && bareAddressRe.test(e.text)) add("warning", "link-no-url", s, i, e.line, `${where}: "${e.text}" looks like a link but never opens; write the full address, like "- Label: https://example.com".`);
      if (e.problem) add("warning", "camera-cue", s, i, e.line, `${where}: ${e.problem}`);
      if (e.spotProblem) add("warning", "spotlight", s, i, e.line, `${where}: ${e.spotProblem}`);
    }
    if (s.links.length > 9) add("warning", "too-many-links", s, i, s.links[9].line, `${where} has ${s.links.length} links; only the first 9 have number keys.`);

    // The one main question.
    const qls = s.entries.filter((e) => e.type === "ql");
    const needsQL = preset.requireQL && !isPrep(s.title);
    if (needsQL && !qls.length) add(hard, "missing-ql", s, i, s.line, `${where}: add one main question, like "QL: What should they learn here?"`);
    if (qls.length > 1) add(hard, "extra-ql", s, i, qls[1].line, `${where} has ${qls.length} QL lines; keep one main question.`);
    if (preset.qlFirst && qls.length) {
      const firstNonLink = s.entries.find((e) => e.type !== "link");
      if (firstNonLink && firstNonLink.type !== "ql") add(hard, "ql-not-first", s, i, qls[0].line, `${where}: put the QL right after the links, before the spoken lines.`);
    }

    // Short lines.
    for (const e of s.entries) {
      if (e.type === "link" || e.type === "ql") continue;
      const n = countWords(e.text);
      if (n > preset.maxWords) {
        add(hard, "line-too-long", s, i, e.line, `${where}: "${e.text}" has ${n} words; keep it to ${preset.maxWords} or fewer.`);
      }
      if (e.heading) add("warning", "heading-level", s, i, e.line, `${where}: only ## or ### start a section; this line shows as text.`);
    }

    // Transitions come in pairs: Next, then Now.
    if (preset.pairedTransitions) {
      s.entries.forEach((e, k) => {
        if (e.type === "next" && s.entries[k + 1]?.type !== "now") add(hard, "transition-pair", s, i, e.line, `${where}: follow "${e.text}" with a "Now: …" line.`);
        if (e.type === "now" && s.entries[k - 1]?.type !== "next") add(hard, "transition-pair", s, i, e.line, `${where}: put a "Next: …" line before "${e.text}".`);
      });
    }
  });

  if (preset.prepThenIntro && sections.length) {
    if (!isPrep(sections[0].title)) add("warning", "order-prep", sections[0], 0, sections[0].line, "Start with a PREP section (your checklist before going live).");
    const introIndex = isPrep(sections[0].title) ? 1 : 0;
    const intro = sections[introIndex];
    if (intro && !isIntro(intro.title)) add("warning", "order-intro", intro, introIndex, intro.line, "Put the INTRO section right after PREP.");
  }

  const errors = problems.filter((p) => p.severity === "error").length;
  return { preset: preset.name, ok: errors === 0, errors, warnings: problems.length - errors, sections: sections.length, problems };
}

/** One problem per line, for people and agents. */
export function describeProblems(result) {
  if (!result.problems.length) return `No problems found (preset ${result.preset}, ${result.sections} sections).`;
  return [
    `${result.errors} error(s), ${result.warnings} warning(s) (preset ${result.preset}, ${result.sections} sections):`,
    ...result.problems.map((p) => `- ${p.severity}${p.line ? ` line ${p.line}` : ""}: ${p.message}`),
  ].join("\n");
}

// ---------- Links (#s=) ----------

function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("Link data is damaged.");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  let bin;
  try { bin = atob(b64); } catch { throw new Error("Link data is damaged."); }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Compress a script for the URL fragment: deflate-raw, then base64url. */
export async function encodeScript(text) {
  const stream = new Blob([new TextEncoder().encode(String(text))]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** Reverse of encodeScript; refuses output above MAX_DECODED_BYTES. */
export async function decodeScript(data) {
  const reader = new Blob([fromBase64Url(data)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_DECODED_BYTES) { await reader.cancel(); throw new Error("Script in the link is too large."); }
      chunks.push(value);
    }
  } catch (error) {
    if (error.message === "Script in the link is too large.") throw error;
    throw new Error("Link data is damaged.");
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return new TextDecoder().decode(all);
}

/**
 * The day a script was saved, as YYYY-MM-DD. Only a real calendar date counts: anything else is null
 * (years before 0100 too, which Date.UTC would read as 19xx).
 * A link may carry it (`&d=`) so the start screen can say how old the copy is.
 */
export function savedDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d ? value : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-10" as "10 Nov 2026" (English month names on every device); "" when it is not a date. */
export function formatSavedDate(value) {
  const day = savedDate(value);
  if (!day) return "";
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** The longest script name a link carries (the name of the file it came from). */
export const NAME_MAX = 80;
/** A script's name as a link carries it: trimmed, at most NAME_MAX code points, never half of one, so a link never breaks ("" when none). */
export function scriptName(value) {
  return [...String(value ?? "").trim()].slice(0, NAME_MAX).join("").trim();
}

/**
 * The part of a link after the script: `&p=lex`, `&d=2026-11-10` and `&n=` the name of the file the script came
 * from (its takes' folder is named after it), each only when it is not the default or unknown.
 */
export function linkExtras(presetName, saved, name = "") {
  const day = savedDate(saved);
  const n = scriptName(name);
  return `${presetName === "default" || !isPreset(presetName) ? "" : `&p=${presetName}`}${day ? `&d=${day}` : ""}${n ? `&n=${encodeURIComponent(n)}` : ""}`;
}

/** Build a prompter link; the script travels only in the fragment. `saved` (YYYY-MM-DD) is the day the script was saved. */
export async function makeLink(text, presetName, origin = SITE, saved = null, name = "") {
  return `${origin.replace(/\/+$/, "")}/#s=${await encodeScript(text)}${linkExtras(presetName, saved, name)}`;
}

/** Read { data, preset, saved, name } from a location hash like "#s=…&p=lex&d=2026-11-10&n=My%20video". */
export function readHash(hash) {
  const q = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const p = q.get("p");
  return { data: q.get("s"), preset: isPreset(p) ? p : null, saved: savedDate(q.get("d")), name: scriptName(q.get("n")) };
}
