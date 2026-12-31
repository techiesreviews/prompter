// Runs one Steps file at each width and keeps its pictures the way `kit ux` reads them (index.json and contact sheets).
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

/** Returns what went wrong, one line per width. */
export async function takePictures({ browser, base, steps, out, widths }) {
  const { default: run } = await import(pathToFileURL(steps));
  const screen = basename(steps).replace(/\..*$/, "");
  const screens = [], layoutFindings = [], sheets = [];
  mkdirSync(out, { recursive: true });
  for (const width of widths) {
    const phone = width <= 640, files = [], failures = [];
    const device = phone ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width, height: 800 } };
    const shot = async (page, name) => {
      const path = `${screen}-${width}-${files.length + 1}-${name}.png`;
      await page.screenshot({ path: join(out, path), animations: "disabled" });
      files.push({ path, bytes: statSync(join(out, path)).size });
      for (const finding of await page.evaluate(measure, phone)) layoutFindings.push({ screen, width, theme: "dark", finding });
    };
    try { await run({ browser, base, device, phone, shot }); } catch (error) { failures.push({ step: files.length + 1, error: String(error) }); }
    screens.push({ screen, width, theme: "dark", files, failures, ok: files.length > 0 && !failures.length });
    if (files.length) sheets.push(await contactSheet(browser, out, files, sheets.length + 1, phone));
    await Promise.all(browser.contexts().map((context) => context.close()));
  }
  writeFileSync(join(out, "index.json"), JSON.stringify({ version: 1, screens, files: [...screens.flatMap((s) => s.files), ...sheets], layoutFindings }, null, 1));
  return screens.filter((s) => !s.ok).map((s) => `${s.screen} ${s.width}: ${s.failures[0]?.error ?? "no picture"}`);
}

// In the page: what sticks out sideways and, on a phone, controls in reach that are smaller than a finger.
// It looks inside open shadow roots too (the Studio menu), each with its own hit test.
export function measure(phone) {
  const found = [], say = (kind, el, detail) => found.push({ kind, selector: [el.localName, ...el.classList].slice(0, 3).join("."), detail });
  const { scrollWidth } = document.documentElement;
  if (scrollWidth > innerWidth) say("overflow", document.documentElement, `${scrollWidth} wide on a ${innerWidth} screen`);
  const roots = [document];
  for (const root of roots) for (const el of root.querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  if (phone) for (const el of roots.flatMap((root) => [...root.querySelectorAll("button, a[href], select, input")])) {
    const r = el.getBoundingClientRect();
    if (r.width && Math.min(r.width, r.height) < 43.5 && el.contains(el.getRootNode().elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) say("tap-target", el, `${el.ariaLabel ?? el.textContent.trim().slice(0, 30)}: ${Math.round(r.width)} x ${Math.round(r.height)}`);
  }
  return found;
}

// All pictures of one width side by side, each named, under kit ux's limit of 300 KB.
async function contactSheet(browser, out, files, n, phone) {
  const page = await browser.newPage();
  const data = await page.evaluate(async ([all, columns, W]) => {
    const pictures = await Promise.all(all.map(async ([name, src]) => { const p = new Image(); p.src = src; await p.decode(); return [name, p]; }));
    const H = Math.max(...pictures.map(([, p]) => (p.height * W) / p.width)) + 28;
    const c = Object.assign(document.createElement("canvas"), { width: columns * (W + 8), height: Math.ceil(pictures.length / columns) * H }), g = c.getContext("2d");
    Object.assign(g, { fillStyle: "#777", font: "16px sans-serif" }).fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#fff";
    pictures.forEach(([name, p], i) => { const x = (i % columns) * (W + 8), y = Math.floor(i / columns) * H; g.fillText(name, x + 4, y + 19); g.drawImage(p, x, y + 26, W, (p.height * W) / p.width); });
    for (let q = 0.85; ; q -= 0.1) { const url = c.toDataURL("image/webp", q); if (url.length * 0.75 < 290_000 || q < 0.3) return url.split(",")[1]; }
  }, [files.map((f) => [f.path, `data:image/png;base64,${readFileSync(join(out, f.path)).toString("base64")}`]), phone ? 4 : 2, phone ? 390 : 900]);
  await page.close();
  const path = `contact-${n}.webp`;
  writeFileSync(join(out, path), Buffer.from(data, "base64"));
  return { path, bytes: statSync(join(out, path)).size };
}
