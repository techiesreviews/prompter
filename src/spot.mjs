// The spotlight's rules for the page: which spotlight is on at the reading line, and which web sites a
// script's spotlights need the person's yes for. Inlined into the page; import-free and uses only
// `export function` / `export const`.

/** At most this many sites are asked about for one script. */
export const SPOT_SITES_MAX = 50;

/**
 * The spotlight that is on when the reading line is at spoken line `k`: the latest one whose lines
 * (`start`..`end`, both included) hold it, or -1.
 */
export function activeSpot(spots, k) {
  for (let i = spots.length - 1; i >= 0; i--) if (spots[i].start <= k && k <= spots[i].end) return i;
  return -1;
}

/**
 * The pages on the main screen while the spotlight at item `k` of a section is on, as indexes in
 * `sec.links`: the last own-line or in-text link above its spoken block (-1 when none is: the page
 * carried in from before the section), then each in-text link inside the block. Its block is the run
 * of items from the first spoken one after `k` while `kind(item)` stays the same ("para", "points";
 * null for an item that is not spoken), up to an own-line link. Empty when no spoken block follows it
 * in the section (it never goes on).
 */
export function spotLinks(sec, k, kind) {
  const { items, links } = sec;
  const from = items.findIndex((it, n) => n > k && kind(it));
  if (from < 0) return [];
  let to = from;
  while (to + 1 < items.length && kind(items[to + 1]) === kind(items[from]) && !links.some((l) => l.inline && !l.inText && l.at === to + 1)) to++;
  const before = links.findLastIndex((l) => l.inline && (l.inText ? l.at < from : l.at <= from));
  const inside = links.flatMap((l, n) => (l.inText && l.at >= from && l.at <= to ? [n] : []));
  return [before, ...inside];
}

/**
 * The sites (as "https://host/*") the pages at `urls` are on, each once and at most 50: web pages
 * only, never the Prompter's own address (`own`, an origin).
 */
export function spotSites(urls, own) {
  const sites = [];
  for (const url of urls) {
    let u;
    try { u = new URL(url); } catch { continue; }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.origin === own) continue;
    const site = `${u.protocol}//${u.hostname}/*`;
    if (!sites.includes(site)) sites.push(site);
    if (sites.length === SPOT_SITES_MAX) break;
  }
  return sites;
}
