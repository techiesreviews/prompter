// The Techies Prompter helper's spotlight (TOOLS-491 step 5; Lex, 2026-12-03: "spotlight en zoom seems
// like the best way, make sure that the whole highlight is visible. So have some white space to the
// top, bottom, left and right"). The helper runs this in the main screen's tab for a page, only on a
// site the person allowed (screen.js), then calls techiesSpot.spot(words, on, until, turn). It finds the words in
// the page's text, dims the rest of the page and zooms in on them with room on every side, and goes
// back when turned off. It reads nothing else, sends nothing anywhere and keeps nothing.
// A plain script, run again on each spotlight: it sets itself up once.
if (!globalThis.techiesSpot) {
  const SPOT = 6; // the room around the words inside the bright box
  const ZMAX = 2.5; // never zoom in more than this
  const MATCHES_MAX = 50;
  const MOVE = "900ms cubic-bezier(0.65, 0, 0.35, 1)";
  const FADE = "260ms ease-out";
  const MOVE_MS = 900;
  const DIM = "0 0 0 300vmax oklch(12% 0.03 282 / 0.5)";
  const SKIP = "script, style, noscript, template, techies-spot";
  const HIDDEN = "[hidden]";
  const SET_ASIDE = '[aria-hidden="true"], [inert]';
  const TINY = 2; // a box this small (px) shows no words
  const ROOT_PROPS = ["transform", "transform-origin", "transition"];
  const NO_ZOOM = "translate(0px, 0px) scale(1)";

  // The zoom (z), the shift (tx, ty) and the bright box (x, y, w, h) for words at box b of a W x H view:
  // as close as fits with room P on every side, never past ZMAX, and never past the page's own edges
  // unless the room needs it. `room` is the space left on each side once zoomed.
  function frameFor(b, W, H) {
    const P = Math.max(24, Math.round(Math.min(W, H) * 0.1));
    const x = b.x - SPOT, y = b.y - SPOT, w = b.w + SPOT * 2, h = b.h + SPOT * 2;
    const z = Math.max(1, Math.min(ZMAX, (W - 2 * P) / w, (H - 2 * P) / h));
    const axis = (pos, size, view) => {
      if (z === 1) return 0;
      let t = view / 2 - (pos + size / 2) * z;
      if (view - size * z < 2 * P) return t;
      t = Math.min(0, Math.max(view - view * z, t));
      const before = pos * z + t, after = view - (pos + size) * z - t;
      if (before < P) t += P - before; else if (after < P) t -= P - after;
      return t;
    };
    const tx = axis(x, w, W), ty = axis(y, h, H);
    const room = { top: y * z + ty, right: W - (x + w) * z - tx, bottom: H - (y + h) * z - ty, left: x * z + tx };
    return { z, tx, ty, x, y, w, h, room, P };
  }

  const QUOTES = { "‘": "'", "’": "'", "‚": "'", "‛": "'", "“": "\"", "”": "\"", "„": "\"", "‟": "\"" };
  const fold = (c) => {
    if (QUOTES[c]) return QUOTES[c];
    const lower = c.toLowerCase();
    return lower.length === 1 ? lower : c;
  };

  // Where `words` are in the page's text pieces, as [{ start: [piece, offset], end: [piece, offset] }]
  // (end just past the last letter): any case, any spacing, curly or straight quotes, at most 50.
  function matchText(pieces, words) {
    const needle = String(words).trim().replace(/\s+/g, " ").split("").map(fold).join("");
    if (!needle) return [];
    let hay = "";
    const at = [];
    pieces.forEach((text, i) => {
      for (let off = 0; off < text.length; off++) {
        if (/\s/.test(text[off])) {
          if (hay.endsWith(" ")) continue;
          hay += " ";
        } else hay += fold(text[off]);
        at.push([i, off]);
      }
    });
    const found = [];
    for (let from = hay.indexOf(needle); from !== -1 && found.length < MATCHES_MAX; from = hay.indexOf(needle, from + needle.length)) {
      const [i, off] = at[from + needle.length - 1];
      found.push({ start: at[from], end: [i, off + 1] });
    }
    return found;
  }

  // Whether the text of `el` can show at all: not hidden, and not inside a box that clips it to (almost)
  // nothing, as screen-reader only copies and collapsed panels do. With `now`, also not see-through, aria-hidden
  // or inert: such a copy counts only when no other copy shows. A copy that fades in once scrolled to, or the
  // page behind an open dialog, is then still found; a closed menu pushed off screen never wins over the words
  // on screen. The cost: words only in a see-through tooltip that never fades in get a spotlight on empty space.
  function seen(el, now) {
    if (!el || el.closest(HIDDEN)) return false;
    if (now && el.closest(SET_ASIDE)) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: now, visibilityProperty: true })) return false;
    for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const b = a.getBoundingClientRect();
      if (b.width < TINY || b.height < TINY) return false;
    }
    return true;
  }

  // The first place on the page where the words show to a reader (a Range), or null. A copy that shows now
  // comes first; else the first copy that can show (see seen()).
  function find(words) {
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    let later = null;
    for (const m of matchText(nodes.map((n) => n.data), words)) {
      const range = document.createRange();
      range.setStart(nodes[m.start[0]], m.start[1]);
      range.setEnd(nodes[m.end[0]], m.end[1]);
      const r = range.getBoundingClientRect();
      if (r.width < TINY || r.height < TINY) continue;
      const shows = (now) => seen(range.startContainer.parentElement, now) && seen(range.endContainer.parentElement, now);
      if (shows(true)) return range;
      if (!later && shows(false)) later = range;
    }
    return later;
  }

  // Parts the page pins to the screen (position: fixed: headers, cookie bars, chat bubbles). The zoom is a
  // transform on the page's root, and a transformed root takes such parts along as if pinned to the top of
  // the page: scrolled down, they would jump out of sight while the zoom is on. So each one moves back by
  // the distance it jumped (its own `translate` kept), and the zoom then takes it along like the rest of
  // the screen, as a camera would. While moved, a part's own transitions are off, so it never slides in or
  // out, and moving on to other words never reads a move of ours halfway back as the part's own. A part held
  // by its bottom would move with the page's height, so when the page grows or shrinks while the zoom is on
  // (an image or a list loading), each part is measured again and moved back once more. The cost: a pinned
  // part sized to the screen (in %, or held by top and bottom) grows to the page's height while the zoom is
  // on (its top stays put), and a pinned part inside another one, inside a shadow root, or outside `<body>`
  // is not moved.
  // While moved, one per part: { el, translate, translatePriority, transition, transitionPriority } (its own
  // inline values), its own computed translate's parts x, y, z, our move dx, dy, and left, top: where it sits
  // inside the unzoomed root once moved.
  let pins = [];
  let watch = null; // made when a part is first moved
  function pinnedParts() {
    const found = [];
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (el) => {
        if (el.matches(SKIP)) return NodeFilter.FILTER_REJECT;
        if (getComputedStyle(el).position !== "fixed") return NodeFilter.FILTER_SKIP;
        found.push(el);
        return NodeFilter.FILTER_REJECT;
      },
    });
    while (walker.nextNode());
    return found;
  }
  const putBack = (el, prop, value, priority) => (value ? el.style.setProperty(prop, value, priority) : el.style.removeProperty(prop));
  // Its own translate back first, taken in by the browser with the transitions still off, then its transitions.
  function unpin() {
    watch?.disconnect();
    for (const p of pins) putBack(p.el, "translate", p.translate, p.translatePriority);
    for (const p of pins) void getComputedStyle(p.el).translate;
    for (const p of pins) putBack(p.el, "transition", p.transition, p.transitionPriority);
    pins = [];
  }
  const moveBy = (p) => set(p.el, "translate", `calc(${p.x} + ${p.dx}px) calc(${p.y} + ${p.dy}px)${p.z ? ` ${p.z}` : ""}`);
  // Where a part sits inside the root, unzoomed: the zoom is a translate and a scale, so the part's distance
  // from the root's corner on the screen, divided by the scale, at any moment of the zoom's move.
  function within(el, root) {
    const r = root.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return [(b.left - r.left) / (r.width / root.offsetWidth || 1), (b.top - r.top) / (r.height / root.offsetHeight || 1)];
  }
  // The page changed size while the zoom is on: a part that moved with it is moved back by as much.
  function repin() {
    const root = document.documentElement;
    for (const p of pins) {
      if (!p.el.isConnected) continue;
      const [left, top] = within(p.el, root);
      if (Math.abs(left - p.left) < 0.5 && Math.abs(top - p.top) < 0.5) continue;
      p.dx -= left - p.left;
      p.dy -= top - p.top;
      moveBy(p);
    }
  }
  // A computed translate's parts: split at the spaces outside brackets, so "calc(-50% + 8px) 0px" is two.
  function translateParts(value) {
    const parts = [""];
    let depth = 0;
    for (const ch of value) {
      if (ch === " " && !depth) parts.push("");
      else {
        depth += ch === "(" ? 1 : ch === ")" ? -1 : 0;
        parts[parts.length - 1] += ch;
      }
    }
    return parts.filter(Boolean);
  }
  // Called with the root unzoomed and no transform on it, then sets `zoomless` (a transform that zooms
  // nothing) on the root and moves each pinned part back to where it was on the screen.
  function pin(root, zoomless) {
    unpin();
    const parts = pinnedParts().map((el) => [el, el.getBoundingClientRect()]);
    set(root, "transform", zoomless);
    const moves = parts.map(([el, was]) => {
      const now = el.getBoundingClientRect();
      return [el, was.left - now.left, was.top - now.top];
    });
    for (const [el, dx, dy] of moves) {
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const own = getComputedStyle(el).translate;
      const [x = "0px", y = "0px", z] = own === "none" ? [] : translateParts(own);
      const p = { el, translate: el.style.getPropertyValue("translate"), translatePriority: el.style.getPropertyPriority("translate"),
        transition: el.style.getPropertyValue("transition"), transitionPriority: el.style.getPropertyPriority("transition"), x, y, z, dx, dy };
      pins.push(p);
      set(el, "transition", "none");
      moveBy(p);
    }
    for (const p of pins) [p.left, p.top] = within(p.el, root);
    if (pins.length) (watch ||= new ResizeObserver(repin)).observe(root);
  }

  let saved = null; // the page's own transform, origin and transition on its root, while a spotlight is on or leaving
  let shown = false;
  let lit = null; // the turn of the spotlight now on (its words, from a page that names no turn)
  let timer = 0;
  let box = null; // the bright box; its shadow dims the rest of the page
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const set = (el, prop, value) => el.style.setProperty(prop, value, "important");

  function overlay() {
    if (box?.isConnected) return box;
    box = document.createElement("techies-spot");
    box.setAttribute("aria-hidden", "true");
    const looks = {
      display: "block", position: "absolute", left: "0", top: "0", width: "0", height: "0", margin: "0", padding: "0",
      border: "0", background: "transparent", "box-sizing": "border-box", "min-width": "0", "min-height": "0",
      "max-width": "none", "max-height": "none", transform: "none", "pointer-events": "none",
      "z-index": "2147483647", "box-shadow": DIM, opacity: "0",
    };
    for (const [prop, value] of Object.entries(looks)) set(box, prop, value);
    document.documentElement.append(box);
    return box;
  }

  // The page as it was: its own root styles back, its pinned parts too, the box gone.
  function restore(root) {
    for (const [prop, value, priority] of saved || []) {
      if (value) root.style.setProperty(prop, value, priority);
      else root.style.removeProperty(prop);
    }
    saved = null;
    unpin();
    box?.remove();
    box = null;
  }

  // Back to the page: the dim fades, the zoom goes back, then the page's own styles return.
  function leave(root) {
    if (box) set(box, "opacity", "0");
    set(root, "transition", reduced() ? "none" : `transform ${MOVE}`);
    set(root, "transform", NO_ZOOM);
    shown = false;
    timer = setTimeout(() => restore(root), reduced() ? 0 : MOVE_MS);
  }

  function place(el, f, base, root) {
    set(el, "left", `${f.x - base.left - root.clientLeft}px`);
    set(el, "top", `${f.y - base.top - root.clientTop}px`);
    set(el, "width", `${f.w}px`);
    set(el, "height", `${f.h}px`);
    set(el, "border-radius", `${SPOT / f.z}px`);
  }

  // Turn the spotlight on the words (true when they were found and shown whole), or off (always true).
  // `turn` says which spotlight this is: an off for another turn than the one lit leaves it on, for it
  // came late, after a newer one, even one with the same words.
  // An on that arrives after its deadline `until` (ms since 1970) does nothing to the page.
  function spot(words, on, until, turn) {
    if (on && typeof until === "number" && Date.now() > until) return false;
    const root = document.documentElement;
    if (!on) {
      if (shown && (turn ?? words) === lit) leave(root);
      return true;
    }
    // Where the screen is now (a zoom on screen or on its way back), so a new spotlight moves on from there.
    const now = saved ? getComputedStyle(root).transform : "none";
    if (!saved) saved = ROOT_PROPS.map((prop) => [prop, root.style.getPropertyValue(prop), root.style.getPropertyPriority(prop)]);
    clearTimeout(timer);
    // Measure the page as it is, without the zoom (nothing is drawn in between).
    set(root, "transition", "none");
    set(root, "transform", "none");
    unpin();
    // Not found, or not whole in view: the page goes back as it was.
    const miss = () => {
      if (now === "none") restore(root);
      else {
        pin(root, NO_ZOOM);
        set(root, "transform", now);
        void root.offsetWidth;
        leave(root);
      }
      return false;
    };
    const range = find(words);
    if (!range) return miss();
    const W = root.clientWidth || innerWidth;
    const H = Math.min(root.clientHeight || innerHeight, innerHeight);
    const out = (b) => b.top < 0 || b.left < 0 || b.bottom > H || b.right > W;
    let r = range.getBoundingClientRect();
    if (out(r)) {
      range.startContainer.parentElement?.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      r = range.getBoundingClientRect();
    }
    // Words deep inside one tall block: centring the block is not enough, so the words themselves are centred.
    if (out(r)) {
      scrollBy({ top: r.top + r.height / 2 - H / 2, left: r.right > W || r.left < 0 ? r.left + r.width / 2 - W / 2 : 0, behavior: "instant" });
      r = range.getBoundingClientRect();
    }
    if (out(r)) return miss();
    const f = frameFor({ x: r.left, y: r.top, w: r.width, h: r.height }, W, H);
    const base = root.getBoundingClientRect();
    const still = reduced();
    const el = overlay();
    const moving = now !== "none" && !still;
    // Start from the screen as it is: the box jumps to the words first unless a spotlight moves on.
    set(root, "transform-origin", `${-base.left}px ${-base.top}px`);
    pin(root, NO_ZOOM);
    if (now !== "none") set(root, "transform", now);
    set(el, "transition", `opacity ${FADE}`);
    if (!moving) place(el, f, base, root);
    void root.offsetWidth;
    set(root, "transition", still ? "none" : `transform ${MOVE}`);
    set(el, "transition", still ? `opacity ${FADE}` : `opacity ${FADE}, left ${MOVE}, top ${MOVE}, width ${MOVE}, height ${MOVE}, border-radius ${MOVE}`);
    place(el, f, base, root);
    set(root, "transform", `translate(${f.tx}px, ${f.ty}px) scale(${f.z})`);
    set(el, "opacity", "1");
    shown = true;
    lit = turn ?? words;
    return true;
  }

  globalThis.techiesSpot = { find, frameFor, matchText, spot };
}
