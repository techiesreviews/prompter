import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Text colours on the indigo page must meet WCAG AA (4.5:1) wherever they are
// used; white on the orange only as large text (19px bold, 3:1). Tokens are
// written in oklch() in src/page.html; this converts them to sRGB.
const css = readFileSync(new URL("../src/page.html", import.meta.url), "utf8");
const root = css.match(/:root \{([\s\S]*?)\}/)[1];
const tokens = Object.fromEntries([...root.matchAll(/--([\w-]+):\s*oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\)/g)]
  .map((m) => [m[1], [Number(m[2]) / 100, Number(m[3]), m[4] === "none" ? 0 : Number(m[4])]]));

/** Linear sRGB of an OKLCH colour, clipped to the sRGB range. */
function linear([L, C, h]) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(1, Math.max(0, v)));
}
const luminance = (t) => linear(t).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const hex = (t) => `#${linear(t).map((v) => Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, "0")).join("")}`;
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const inGamut = (t) => {
  const [L, C, h] = t;
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .every((v) => v > -0.002 && v < 1.002);
};

// [text, background, where, minimum]
const PAIRS = [
  ["text", "bg", "active spoken lines"],
  ["text-now", "bg", "the line Follow my voice is on"],
  ["muted", "bg", "reminders, camera cues, the link row and link markers, the Text only strip's rows"],
  ["dim", "bg", "the Text only strip's label and kind words (Camera, Page, You)"],
  ["accent", "bg", "Missed in the Text only strip"],
  ["accent", "bg", "the active section's dot, bullet dots (graphic)", 3],
  ["accent", "link-tint", "hovered links"],
  ["text", "panel", "start screen, control bar, popovers, notices, dialogs"],
  ["muted", "panel", "start screen notes, setting values, status, idle clock"],
  ["dim", "panel", "lines and labels on raised surfaces"],
  ["accent", "panel", "late clock, paste errors, links, the start screen's save note"],
  ["ok", "panel", "main screen connected"],
  // The Producer's cue pill: night text on the kind's colour, 17px bold.
  ["bg", "ql", "a question's cue pill"],
  ["bg", "ok", "a talking point's cue pill"],
  ["bg", "next", "an audience question's cue pill"],
  ["bg", "accent", "a steer-back cue pill"],
  ["ql", "bg", "a question in the script"],
  ["text", "panel-2", "hovered menu items, the main screen's cut-off note"],
  ["muted", "panel-2", "code on raised surfaces"],
  ["text", "chip", "buttons, chosen width, tooltips"],
  ["muted", "chip", "section times, the save date on the start screen's Continue button, the OBS password box's hint"],
  ["muted", "chip-hover", "the save date on a hovered Continue button"],
  ["text", "chip-hover", "hovered buttons"],
  ["on-accent", "accent", "orange buttons: 19px bold labels only (large text)", 3],
  ["on-accent", "accent-hover", "hovered orange buttons: 19px bold (large text)", 3],
  // Not text (3:1): the orange border of the link on the main screen.
  ["accent", "bg", "border of the link on the main screen (graphic)", 3],
  // The record light (OBS): its scene and take, its timer and OBS's messages, on the page or hovered.
  ["dim", "bg", "the record light's scene and take, idle"],
  ["muted", "panel", "the record light hovered, OBS's messages on it hovered"],
  ["muted", "bg", "OBS's messages on the record light"],
  ["text", "bg", "the record light's timer while a take records"],
  ["rec", "bg", "the record light's dot (graphic)", 3],
  ["star", "bg", "the star of the best take (graphic)", 3],
  ["star", "panel", "the same, hovered (graphic)", 3],
  ["dim", "bg", "the star of a take that is not the best (graphic)", 3],
  // The scene rail at the left edge, opened.
  ["dim", "rail", "scene numbers on the rail"],
  ["text", "rail", "the current scene on the rail"],
  ["star", "rail", "the best take's dot on the rail (graphic)", 3],
  ["dim", "rail", "the other takes' dots on the rail (graphic)", 3],
  ["text", "chip", "All scenes at the top of the rail"],
  ["text", "chip-hover", "All scenes hovered"],
  ["rec", "chip", "the OBS button's icon while OBS records (graphic)", 3],
  // The Scenes page (TOOLS-498): on the page colour, the current scene on --panel, a hovered row on --panel-2.
  ["text", "bg", "the Scenes page's title and scene tags"],
  ["muted", "bg", "the Scenes page's scene names, take counts, summary and foot line"],
  ["dim", "bg", "the dash of a scene with no takes on the Scenes page"],
  ["star", "bg", "the best take (★ T3) on the Scenes page"],
  ["muted", "panel", "the current scene's name and take count on the Scenes page"],
  ["dim", "panel", "the current scene's dash on the Scenes page"],
  ["star", "panel", "the current scene's best take on the Scenes page"],
  ["muted", "panel-2", "a hovered scene's name and take count on the Scenes page"],
  ["dim", "panel-2", "a hovered scene's dash on the Scenes page"],
  ["star", "panel-2", "a hovered scene's best take on the Scenes page"],
  // The 0- mark (TOOLS-500): its note in the files popover, the folder's name in --text, a choice the
  // browser cannot make in --dim.
  ["muted", "panel", "the 0- mark's note in the files popover"],
  ["text", "panel", "the project folder and \"0- mark off\" in that note"],
  ["dim", "panel", "the 0- choices where the browser cannot rename files"],
  ["dim", "bg", "a take's dot on the Scenes page (graphic)", 3],
  ["star", "bg", "the best take's dot on the Scenes page (graphic)", 3],
  ["text", "rec-focus", "a focused row on the Scenes page: all its words and the dots that are not the best"],
  // Keyboard focus on the record light, its star and the rail: a fill, never a ring.
  ["rec-focus", "bg", "the focus fill on the record light and its star (graphic)", 3],
  ["rec-focus", "rail", "the focus fill on the rail (graphic)", 3],
  ["text", "rec-focus", "the record light, a star not the best, a rail scene, a take's dot, focused"],
  ["star", "rec-focus", "the best take's star or dot, focused (graphic)", 3],
  // The keyboard in Text only's strip: a fill on its Open button, or on its first row after Open, never a ring.
  ["strip-focus", "bg", "the focus fill on the strip's first row beside the text (graphic)", 3],
  ["strip-focus", "panel", "the focus fill on the first row of the phone card (graphic)", 3],
  ["text", "strip-focus", "the strip's first row, its kind word and Missed, with the keyboard in it; its Open button focused"],
  // The same fill on a focused control in the Files, OBS and Main screen popovers and the voice question.
  ["star", "strip-focus", "the best take's star in the files popover, focused (graphic)", 3],
  ["text", "strip-focus", "an empty star in the files popover, focused (it swaps its dim grey for the text colour)", 3],
];

test("page uses the indigo night colour and every text colour meets WCAG AA on its background", () => {
  assert.deepEqual(tokens.bg, [0.16, 0.06, 282], "--bg is the Techies Reviews night colour");
  assert.equal(hex(tokens.bg), "#0b0826");
  const report = PAIRS.map(([fg, bg, where, min = 4.5]) => {
    assert.ok(tokens[fg] && tokens[bg], `missing token --${fg} or --${bg}`);
    assert.ok(inGamut(tokens[fg]) && inGamut(tokens[bg]), `--${fg} or --${bg} is outside sRGB; the browser would change it`);
    const ratio = contrast(tokens[fg], tokens[bg]);
    assert.ok(ratio >= min, `--${fg} on --${bg} (${where}) is ${ratio.toFixed(2)}:1, needs ${min}:1`);
    return `| ${fg} ${hex(tokens[fg])} | ${bg} ${hex(tokens[bg])} | ${ratio.toFixed(2)}:1 | ${where} |`;
  });
  if (process.env.CONTRAST_REPORT) console.log(report.join("\n"));
});

// Lex, 2026-11-27 (TOOLS-486): everything still to be read is white, in every section
// and after the line Follow my voice is on; only read text (above the reading line) fades.
// So the dimmer colours for other sections and for the lines to come are gone.
test("text still to be read is white everywhere: no dimmer colour for other sections or lines to come", () => {
  for (const gone of ["upcoming", "next-dim", "ql-dim"]) assert.equal(tokens[gone], undefined, `--${gone} is back`);
  assert.equal(luminance(tokens["text-now"]), 1, "the line Follow my voice is on: pure white");
  assert.ok(luminance(tokens.text) >= 0.9, "the other lines: white too");
  assert.doesNotMatch(css, /\.section\s*\{[^}]*--c-say:\s*var\(--dim\)/, "other sections are not dimmed");
  assert.ok(luminance(tokens.text) / luminance(tokens.muted) >= 1.6, "reminders and cues stay clearly dimmer than the words");
});

// The first of the two deliberate exceptions to AA (AGENTS.md): text above the reading line
// has been read, so a veil in the page colour (--read-veil) fades it almost
// into the page. It must stay LOW; do not raise it to AA. Browsers blend in
// gamma-encoded sRGB, so the faded colour is mixed there.
const veil = root.match(/--read-veil:\s*oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\/\s*([\d.]+)\)/);
const gamma = (t) => linear(t).map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const fromGamma = (rgb) => rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

// Shared components (src/ui/*.css) carry their own colours, which a page may replace with its
// tokens. UI_COLOURS names every colour each one sets: text, what text may sit on (a translucent
// patch is laid over each of the others) and the rest (not text). A colour that is not listed
// fails, so text on a new colour is checked before it ships. Text is the page's own --text (the
// components inherit it) and each listed text colour; all must be AA in the page's colours and
// in the component's own defaults (on the page's --text, as any dark page would set it).
const UI_COLOURS = {
  "range-field": {
    selector: ".range-field",
    text: ["--rf-muted"],
    under: ["--rf-bg", "--rf-fill", "--rf-value-patch"],
    other: ["--rf-grip", "--rf-tick", "--rf-focus", "--rf-grip-now"],
  },
};
// Colour values: functions, hex, currentColor and named or system colours (not transparent or inherit).
const COLOUR = /oklch\(|color-mix\(|currentColor|#[\da-f]{3,8}\b|rgba?\(|hsla?\(|(?<![\w-])(white|black|red|green|blue|yellow|orange|purple|pink|gr[ae]y|silver|navy|teal|Canvas|CanvasText|Highlight|HighlightText|LinkText|ButtonFace|ButtonText|Field|FieldText|GrayText|Mark|MarkText|AccentColor|AccentColorText)(?![\w-])/i;
const declarations = (text, selector) => {
  const block = text.match(new RegExp(`${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`));
  return block ? Object.fromEntries([...block[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])) : {};
};
// A colour as [gamma sRGB, alpha]: oklch(), var() and color-mix(in oklch, var(--x) N%, transparent).
function resolve(value, scope, seen = []) {
  const ok = value.match(/^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)(?:\s*\/\s*([\d.]+))?\)$/);
  if (ok) return [gamma([Number(ok[1]) / 100, Number(ok[2]), ok[3] === "none" ? 0 : Number(ok[3])]), ok[4] === undefined ? 1 : Number(ok[4])];
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref) {
    assert.ok(!seen.includes(ref[1]) && ref[1] in scope, `${ref[1]} is unknown or circular`);
    return resolve(scope[ref[1]], scope, [...seen, ref[1]]);
  }
  const mix = value.match(/^color-mix\(in oklch, (.+) ([\d.]+)%, transparent\)$/);
  if (mix) { const [rgb, alpha] = resolve(mix[1], scope, seen); return [rgb, alpha * Number(mix[2]) / 100]; }
  assert.fail(`cannot read the colour ${value}; teach resolve() its form`);
}
const over = ([top, alpha], [under]) => [top.map((v, i) => v * alpha + under[i] * (1 - alpha)), 1];
const ratioOf = ([a], [b]) => { const [hi, lo] = [fromGamma(a), fromGamma(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// A component's colours are set only as custom properties in its main block, each listed in UI_COLOURS;
// every other rule uses them through var() and names no colour of its own. Returns what breaks that.
function colourProblems(name, source, { selector, text, under, other }) {
  source = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const own = declarations(source, selector);
  const colours = Object.keys(own).filter((k) => COLOUR.test(own[k]) && !/^(linear|repeating-linear|radial)-gradient/.test(own[k]));
  const listed = [...text, ...under, ...other];
  const problems = [
    ...colours.filter((k) => !listed.includes(k)).map((k) => `${name}.css: list ${k} in UI_COLOURS as text, under (text sits on it) or other`),
    ...listed.filter((k) => !colours.includes(k)).map((k) => `${name}.css: ${k} is in UI_COLOURS but not set as a colour in ${selector} { }`),
  ];
  const main = source.match(new RegExp(`${selector.replaceAll(".", "\\.")} \\{[^}]*\\}`))?.[0] ?? "";
  const rest = source.replace(main, "");
  for (const literal of rest.match(new RegExp(COLOUR.source, "gi")) || []) problems.push(`${name}.css: the colour ${literal} outside ${selector} { }; set it there as a --rf-* property listed in UI_COLOURS`);
  return problems;
}

test("a shared component's colour that is not listed, or set outside its main block, fails the check", () => {
  const source = readFileSync(new URL("../src/ui/range-field.css", import.meta.url), "utf8");
  const spec = UI_COLOURS["range-field"];
  assert.deepEqual(colourProblems("range-field", source, spec), []);
  const newProperty = source.replace("--rf-bg:", "--rf-new: oklch(50% 0 0);\n  --rf-bg:");
  assert.match(colourProblems("range-field", newProperty, spec).join("\n"), /list --rf-new in UI_COLOURS/);
  const directColour = `${source}\n.range-value > input { color: oklch(50% 0 0); }\n`;
  assert.match(colourProblems("range-field", directColour, spec).join("\n"), /the colour oklch\( outside \.range-field/);
  const namedColour = `${source}\n.range-value > input { color: white; }\n`;
  assert.match(colourProblems("range-field", namedColour, spec).join("\n"), /the colour white outside \.range-field/);
  const commentedOut = source.replace("--rf-bg:", "/* --rf-old: oklch(50% 0 0); */\n  --rf-bg:");
  assert.deepEqual(colourProblems("range-field", commentedOut, spec), [], "a commented-out colour is not a colour");
});

test("every colour a shared component sets is known, and its text is AA in the page's colours and its own", () => {
  const pageScope = Object.fromEntries(Object.entries(declarations(css, ":root")));
  for (const [name, { selector, text, under, other }] of Object.entries(UI_COLOURS)) {
    const source = readFileSync(new URL(`../src/ui/${name}.css`, import.meta.url), "utf8");
    assert.deepEqual(colourProblems(name, source, { selector, text, under, other }), []);
    const own = declarations(source, selector);
    for (const [label, scope] of [["the page's colours", { ...pageScope, ...own, ...declarations(css, selector) }], ["its own defaults", { ...pageScope, ...own }]]) {
      const solid = under.map((k) => [k, resolve(scope[k], scope)]).filter(([, c]) => c[1] === 1);
      const backs = under.flatMap((k) => {
        const c = resolve(scope[k], scope);
        return c[1] === 1 ? [[k, c]] : solid.map(([s, b]) => [`${k} over ${s}`, over(c, b)]);
      });
      for (const fg of ["--text", ...text]) {
        for (const [where, back] of backs) {
          const ratio = ratioOf(resolve(scope[fg], scope), back);
          assert.ok(ratio >= 4.5, `${name} in ${label}: ${fg} on ${where} is ${ratio.toFixed(2)}:1, needs 4.5:1`);
        }
      }
    }
  }
});

// The helper's site question on the main screen (helper/waiting.html, TOOLS-491 step 5) is a light card
// with colours of its own: each text colour on each fill it sits on must be AA too.
test("the helper's site question card keeps its text AA on each of its fills", () => {
  const page = readFileSync(new URL("../helper/waiting.html", import.meta.url), "utf8");
  const rule = (selector) => page.match(new RegExp(`${selector.replace(/[.[\]"=:-]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? assert.fail(`${selector} is missing`);
  const colour = (selector, prop) => {
    const m = rule(selector).match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(oklch\\([^)]*\\)|#fff)`));
    assert.ok(m, `${selector} sets no ${prop}`);
    return m[1] === "#fff" ? [1, 0, 0] : m[1].match(/oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)/).slice(1).map((v, i) => (i ? Number(v) : Number(v) / 100));
  };
  const card = colour(".ask", "background");
  const blue = colour(".ask button", "color");
  const pairs = [
    [colour(".ask", "color"), card, "the question"],
    [colour(".ask .what", "color"), card, "the line under it"],
    [blue, colour(".ask button", "background"), "Block"],
    [colour(".ask button:focus-visible", "color"), colour(".ask button:focus-visible", "background"), "Block with the keyboard on it"],
    [colour('.ask button[data-a="allow"]', "color"), colour('.ask button[data-a="allow"]', "background"), "Allow"],
    [colour('.ask button[data-a="allow"]:focus-visible', "color"), colour('.ask button[data-a="allow"]:focus-visible', "background"), "Allow with the keyboard on it"],
  ];
  for (const [fg, bg, where] of pairs) {
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `${where}: ${ratio.toFixed(2)}:1, needs 4.5:1`);
  }
  // The keyboard's place shows by the fill alone (no ring or shadow), clearly darker than the resting fill.
  for (const [rest, focus, where] of [[".ask button", ".ask button:focus-visible", "Block"], ['.ask button[data-a="allow"]', '.ask button[data-a="allow"]:focus-visible', "Allow"]]) {
    assert.doesNotMatch(rule(focus), /box-shadow/, `${where} with the keyboard on it: fill only, no ring`);
    const drop = colour(rest, "background")[0] - colour(focus, "background")[0];
    assert.ok(drop >= 0.08, `${where} with the keyboard on it is only ${drop.toFixed(2)} darker than at rest`);
  }
});

test("read text above the reading line is deliberately faded below AA (the first exception)", () => {
  assert.ok(veil, "--read-veil (oklch with an alpha) is missing from :root: read text would no longer fade");
  const [L, C, h, alpha] = veil.slice(1).map(Number);
  assert.deepEqual([L / 100, C, h], tokens.bg, "the veil is the page colour");
  const bg = gamma(tokens.bg);
  for (const fg of ["text", "text-now", "dim", "ql", "next"]) {
    const faded = gamma(tokens[fg]).map((v, i) => v * (1 - alpha) + bg[i] * alpha);
    const ratio = (fromGamma(faded) + 0.05) / (luminance(tokens.bg) + 0.05);
    assert.ok(ratio < 2, `--${fg} under the veil is ${ratio.toFixed(2)}:1 on --bg; read text stays faded below 2:1`);
    assert.ok(ratio > 1.05, `--${fg} under the veil is ${ratio.toFixed(2)}:1; still faintly there`);
  }
});

// The second deliberate exception (AGENTS.md; Lex, 2026-12-01, TOOLS-512, option C): the words Follow my
// voice already heard in the line being read (::highlight(said)) take the same strong fade as the lines
// above the reading line, so they almost vanish and the next word to say stands out. It must stay LOW.
test("words already said in the line being read fade like read lines, below AA (the second exception)", () => {
  assert.ok(tokens.said, "--said is missing from :root: said words would not fade");
  assert.match(css, /::highlight\(said\)\s*\{\s*color:\s*var\(--said\);\s*\}/, "said words are drawn in --said");
  const [, , , alpha] = veil.slice(1).map(Number);
  const bg = gamma(tokens.bg);
  const faded = gamma(tokens["text-now"]).map((v, i) => v * (1 - alpha) + bg[i] * alpha);
  const read = (fromGamma(faded) + 0.05) / (luminance(tokens.bg) + 0.05);
  const said = contrast(tokens.said, tokens.bg);
  assert.ok(said < 2, `--said is ${said.toFixed(2)}:1 on --bg; said words stay faded below 2:1`);
  assert.ok(said > 1.05, `--said is ${said.toFixed(2)}:1; still faintly there`);
  assert.ok(Math.abs(said - read) < 0.1, `--said (${said.toFixed(2)}:1) is the read lines' fade (${read.toFixed(2)}:1)`);
});
