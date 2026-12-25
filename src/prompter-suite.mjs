// Vendored from techies-suite/dist/prompter-suite.mjs. Prompter keeps the shared theme cookie only.
// One more difference: `techies:videoselect` is sent before the helper answers, not after. Keep it with the next
// copy until techies-suite does the same: a file dropped just after a choice would lose from it (test/browser/studio.mjs).

export const TECHIES_SUITE = (() => {
  const THEME_MODES = ['system', 'light', 'dark'];
  const THEME_COOKIE = 'techies_theme';
  const THEME_STORAGE_KEY = 'techies-suite-theme';

  /** Normalize any input into one of 'system' | 'light' | 'dark'. */
  function normalizeTheme(mode) {
    return THEME_MODES.includes(mode) ? mode : 'system';
  }

  /** Return '.techies.tools' on production/preview techies.tools subdomains, otherwise null. */
  function cookieDomainFor(hostname = '') {
    const host = String(hostname || '').toLowerCase();
    if (host === 'techies.tools' || host.endsWith('.techies.tools')) {
      return '.techies.tools';
    }
    return null;
  }

  /** Read a named cookie value from a cookie string. */
  function readCookieValue(cookieHeader = '', name = THEME_COOKIE) {
    if (!cookieHeader) return null;
    const parts = String(cookieHeader).split(';');
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      const key = part.slice(0, eq).trim();
      if (key === name) {
        try {
          return decodeURIComponent(part.slice(eq + 1).trim());
        } catch {
          return part.slice(eq + 1).trim();
        }
      }
    }
    return null;
  }

  /** Format the Set-Cookie / document.cookie assignment string. */
  function formatThemeCookie(mode, hostname = '') {
    const normalized = normalizeTheme(mode);
    const parts = [
      `${THEME_COOKIE}=${encodeURIComponent(normalized)}`,
      'Path=/',
      'Max-Age=31536000',
      'SameSite=Lax',
    ];
    const domain = cookieDomainFor(hostname);
    if (domain) parts.push(`Domain=${domain}`);
    return parts.join('; ');
  }

  // Device settings belong to Prompter's settings table.
  function getDefaultStorage() {
    return null;
  }

  function getTheme({
    documentObj = typeof document !== 'undefined' ? document : null,
    storage = getDefaultStorage(),
  } = {}) {
    const fromCookie = readCookieValue(documentObj?.cookie || '', THEME_COOKIE);
    if (fromCookie && THEME_MODES.includes(fromCookie)) {
      return fromCookie;
    }
    try {
      const fromStorage = storage?.getItem?.(THEME_STORAGE_KEY);
      if (fromStorage && THEME_MODES.includes(fromStorage)) {
        return fromStorage;
      }
    } catch {
      // Ignore restricted storage environments.
    }
    return 'system';
  }

  /** Resolve whether the UI is currently light or dark. */
  function resolveEffectiveTheme(
    mode = 'system',
    {
      forceDark = false,
      matchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? (q) => window.matchMedia(q)
        : null,
    } = {},
  ) {
    if (forceDark) return 'dark';
    const normalized = normalizeTheme(mode);
    if (normalized === 'light' || normalized === 'dark') return normalized;
    try {
      if (matchMedia?.('(prefers-color-scheme: dark)')?.matches) return 'dark';
    } catch {
      // Ignore missing matchMedia.
    }
    return 'light';
  }

  /** Apply theme preference to root element and emit techies:themechange. */
  function applyTheme(
    mode,
    {
      forceDark = false,
      documentObj = typeof document !== 'undefined' ? document : null,
      windowObj = typeof window !== 'undefined' ? window : null,
    } = {},
  ) {
    const normalized = normalizeTheme(mode);
    const root = documentObj?.documentElement;
    if (root) {
      if (forceDark) {
        root.dataset.theme = 'dark';
      } else if (normalized === 'light' || normalized === 'dark') {
        root.dataset.theme = normalized;
      } else {
        delete root.dataset.theme;
      }
    }
    const effective = resolveEffectiveTheme(normalized, {
      forceDark,
      matchMedia: windowObj?.matchMedia?.bind(windowObj),
    });
    const detail = { theme: normalized, effective, forceDark };
    const target = windowObj || documentObj;
    if (target && typeof target.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      target.dispatchEvent(new CustomEvent('techies:themechange', { detail }));
    }
    return detail;
  }

  /** Persist and apply a theme preference across *.techies.tools and local storage. */
  function setTheme(
    mode,
    {
      forceDark = false,
      documentObj = typeof document !== 'undefined' ? document : null,
      windowObj = typeof window !== 'undefined' ? window : null,
      storage = getDefaultStorage(),
      hostname = typeof location !== 'undefined' ? location.hostname : '',
    } = {},
  ) {
    const normalized = normalizeTheme(mode);
    if (documentObj) {
      try {
        documentObj.cookie = formatThemeCookie(normalized, hostname);
      } catch {
        // Ignore read-only document stubs.
      }
    }
    try {
      storage?.setItem?.(THEME_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or private mode errors.
    }
    return applyTheme(normalized, { forceDark, documentObj, windowObj });
  }

  /** Initialize theme on load and listen for cross-tab storage updates. */
  function initTheme(options = {}) {
    const mode = getTheme(options);
    applyTheme(mode, options);
    const windowObj = options.windowObj ?? (typeof window !== 'undefined' ? window : null);
    if (windowObj && typeof windowObj.addEventListener === 'function') {
      windowObj.addEventListener('storage', (event) => {
        if (event?.key === THEME_STORAGE_KEY) {
          applyTheme(event.newValue || 'system', options);
        }
      });
    }
    return mode;
  }

  const LAYOUT_SIX = 'six-folder';
  const LAYOUT_FLAT = 'flat';
  const MANIFEST_FILE = 'video.json';

  const SIX_DIRS = Object.freeze({
    final: '01 Final',
    publishing: '02 Publishing',
    thumbnails: '03 Thumbnails',
    edit: '04 Edit project',
    script: '05 Script and notes',
    recordings: '06 Source recordings',
  });

  const SIX_ROLE_PATHS = Object.freeze({
    manifest: MANIFEST_FILE,
    thumbnailBoard: `${SIX_DIRS.thumbnails}/thumbnail-board.json`,
    thumbnailUnreadable: `${SIX_DIRS.thumbnails}/thumbnail-board.unreadable.json`,
    thumbnailPhotosDir: `${SIX_DIRS.thumbnails}/photos`,
    script: `${SIX_DIRS.script}/script.md`,
    prompter: `${SIX_DIRS.script}/prompter.md`,
    recordingNotes: `${SIX_DIRS.script}/recording-notes.md`,
    brollMd: `${SIX_DIRS.script}/b-roll.md`,
    brollJson: `${SIX_DIRS.script}/b-roll.json`,
    brollPicturesDir: `${SIX_DIRS.script}/pictures`,
    prompterLink: `${SIX_DIRS.script}/prompter-link.txt`,
    runningOrder: `${SIX_DIRS.script}/running-order.md`,
    producerReport: `${SIX_DIRS.script}/producer-report.md`,
    editDir: SIX_DIRS.edit,
    finalDir: SIX_DIRS.final,
    publishingDir: SIX_DIRS.publishing,
    recordingsDir: SIX_DIRS.recordings,
  });

  const FLAT_ROLE_PATHS = Object.freeze({
    manifest: MANIFEST_FILE,
    thumbnailBoard: 'thumbnail-board.json',
    thumbnailUnreadable: 'thumbnail-board.unreadable.json',
    thumbnailPhotosDir: 'photos',
    script: 'script.md',
    prompter: 'prompter.md',
    recordingNotes: 'recording-notes.md',
    brollMd: 'b-roll.md',
    brollJson: 'b-roll.json',
    brollPicturesDir: 'pictures',
    prompterLink: 'prompter-link.txt',
    runningOrder: 'running-order.md',
    producerReport: 'producer-report.md',
    editDir: '.',
    finalDir: '.',
    publishingDir: '.',
    recordingsDir: '.',
  });

  const KNOWN_ROLES = new Set(Object.keys(SIX_ROLE_PATHS));
  const SIX_DIR_SET = new Set(Object.values(SIX_DIRS));

  /** Validate and normalize a folder-relative path, rejecting traversal or absolute paths. */
  function sanitizeRelativePath(rel, { allowDot = false } = {}) {
    if (typeof rel !== 'string') {
      throw new Error('Relative path must be a string.');
    }
    const trimmed = rel.trim();
    if (!trimmed || trimmed.includes('\0') || /[\x00-\x1f]/.test(trimmed)) {
      throw new Error('Invalid relative path.');
    }
    if (allowDot && trimmed === '.') return '.';
    if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/.test(trimmed)) {
      throw new Error('Absolute paths are not allowed.');
    }
    const rawParts = trimmed.split(/[/\\]+/);
    if (rawParts.some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new Error('Path traversal is not allowed.');
    }
    return rawParts.join('/');
  }

  /** Split a sanitized relative path into directory segments and optional file name. */
  function splitRelativePath(rel) {
    const clean = sanitizeRelativePath(rel, { allowDot: true });
    if (clean === '.') return { dirs: [], file: '' };
    const parts = clean.split('/');
    return { dirs: parts.slice(0, -1), file: parts[parts.length - 1] };
  }

  /** Detect whether a folder uses LexTop's 6-folder layout or a flat folder layout. */
  function detectLayout(entryNames = []) {
    for (const name of entryNames) {
      if (SIX_DIR_SET.has(name)) return LAYOUT_SIX;
    }
    return LAYOUT_FLAT;
  }

  /** Normalize optional video.json contents with sensible defaults. */
  function normalizeManifest(raw = {}, meta = {}) {
    const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const layout = data.layout === LAYOUT_SIX || data.layout === LAYOUT_FLAT
      ? data.layout
      : (meta.layout === LAYOUT_SIX ? LAYOUT_SIX : LAYOUT_FLAT);
    const paths = {};
    if (data.paths && typeof data.paths === 'object' && !Array.isArray(data.paths)) {
      for (const [role, value] of Object.entries(data.paths)) {
        if (!KNOWN_ROLES.has(role) || typeof value !== 'string') continue;
        try {
          paths[role] = sanitizeRelativePath(value, { allowDot: role.endsWith('Dir') });
        } catch {
          // Ignore unsafe custom path overrides in manifest.
        }
      }
    }
    return {
      version: 1,
      id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : (meta.id || ''),
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : (meta.title || meta.id || ''),
      series: typeof data.series === 'string' ? data.series.trim() : (meta.series || ''),
      episode: typeof data.episode === 'string' ? data.episode.trim() : (meta.episode || ''),
      layout,
      paths,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : (meta.updatedAt || ''),
    };
  }

  /** Resolve every known role to a safe folder-relative path. */
  function resolvePaths(detectedLayout = LAYOUT_FLAT, manifest = null) {
    const layout = detectedLayout === LAYOUT_SIX || manifest?.layout === LAYOUT_SIX
      ? LAYOUT_SIX
      : LAYOUT_FLAT;
    const base = layout === LAYOUT_SIX ? SIX_ROLE_PATHS : FLAT_ROLE_PATHS;
    const overrides = normalizeManifest(manifest || {}, { layout }).paths;
    return { ...base, ...overrides };
  }

  function isNotFound(err) {
    return err?.name === 'NotFoundError' || err?.code === 'ENOENT';
  }

  async function resolveDir(rootHandle, dirParts, { create = false } = {}) {
    let cur = rootHandle;
    for (const part of dirParts) {
      cur = await cur.getDirectoryHandle(part, { create });
    }
    return cur;
  }

  async function resolveFile(rootHandle, relPath, { create = false } = {}) {
    const { dirs, file } = splitRelativePath(relPath);
    if (!file) throw new Error(`Expected file path, got directory "${relPath}".`);
    const dir = await resolveDir(rootHandle, dirs, { create });
    return dir.getFileHandle(file, { create });
  }

  async function writeHandle(fileHandle, content) {
    const payload = typeof content === 'string'
      || content instanceof Uint8Array
      || content instanceof ArrayBuffer
      || (typeof Blob !== 'undefined' && content instanceof Blob)
      ? content
      : JSON.stringify(content, null, 2);
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(payload);
      await writable.close();
    } catch (err) {
      try {
        await writable.abort?.();
      } catch {
        // Ignore abort errors after write failure.
      }
      throw err;
    }
  }

  /** Wrap a FileSystemDirectoryHandle using the shared video-folder contract. */
  async function openBrowserVideoFolder(rootHandle) {
    if (!rootHandle || typeof rootHandle.getDirectoryHandle !== 'function') {
      throw new Error('A valid FileSystemDirectoryHandle is required.');
    }
    const entryNames = [];
    for await (const entry of rootHandle.values()) {
      if (entry?.kind === 'directory' || entry?.name) {
        entryNames.push(entry.name);
      }
    }
    const layout = detectLayout(entryNames);
    let manifest = null;
    try {
      const mf = await rootHandle.getFileHandle(MANIFEST_FILE);
      const file = await mf.getFile();
      manifest = normalizeManifest(JSON.parse(await file.text()), { layout, id: rootHandle.name });
    } catch (err) {
      if (!isNotFound(err)) manifest = normalizeManifest({}, { layout, id: rootHandle.name });
    }
    const paths = resolvePaths(layout, manifest);

    function rolePath(role) {
      const rel = paths[role];
      if (!rel) throw new Error(`Unknown video folder role "${role}".`);
      return rel;
    }

    async function readSubfile(relPath, { as = 'text' } = {}) {
      const clean = sanitizeRelativePath(relPath);
      try {
        const fh = await resolveFile(rootHandle, clean, { create: false });
        const file = await fh.getFile();
        if (as === 'file') return file;
        if (as === 'bytes') return new Uint8Array(await file.arrayBuffer());
        return await file.text();
      } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
      }
    }

    async function writeSubfile(relPath, content) {
      const clean = sanitizeRelativePath(relPath);
      const fh = await resolveFile(rootHandle, clean, { create: true });
      await writeHandle(fh, content);
      return clean;
    }

    async function getSubdirHandle(dirRole, { create = false } = {}) {
      const rel = rolePath(dirRole);
      const { dirs, file } = splitRelativePath(rel);
      const all = file ? [...dirs, file] : dirs;
      if (!all.length) return rootHandle;
      return resolveDir(rootHandle, all, { create });
    }

    async function listSubfiles(dirRole, { maxDepth = 2 } = {}) {
      const rel = rolePath(dirRole);
      let dir;
      try {
        dir = await getSubdirHandle(dirRole, { create: false });
      } catch (err) {
        if (isNotFound(err)) return [];
        throw err;
      }
      const prefix = rel === '.' ? '' : `${rel}/`;
      const out = [];
      async function walk(handle, relPrefix, depth) {
        for await (const entry of handle.values()) {
          if (entry.kind === 'file') {
            const f = await entry.getFile();
            out.push({
              name: entry.name,
              relPath: `${relPrefix}${entry.name}`,
              size: f.size,
              lastModified: f.lastModified,
            });
          } else if (entry.kind === 'directory' && depth < maxDepth) {
            await walk(entry, `${relPrefix}${entry.name}/`, depth + 1);
          }
        }
      }
      await walk(dir, prefix, 0);
      return out;
    }

    return {
      kind: 'browser',
      name: rootHandle.name || '',
      layout,
      manifest,
      paths,
      rootHandle,
      rolePath,
      async readRole(role) {
        return readSubfile(rolePath(role), { as: 'text' });
      },
      async readRoleJson(role) {
        const text = await readSubfile(rolePath(role), { as: 'text' });
        if (text == null) return null;
        return JSON.parse(text);
      },
      async writeRole(role, content) {
        return writeSubfile(rolePath(role), content);
      },
      async existsRole(role) {
        const rel = rolePath(role);
        try {
          if (role.endsWith('Dir')) {
            await getSubdirHandle(role, { create: false });
          } else {
            await resolveFile(rootHandle, rel, { create: false });
          }
          return true;
        } catch (err) {
          if (isNotFound(err)) return false;
          throw err;
        }
      },
      getSubdirHandle,
      readSubfile,
      writeSubfile,
      listSubfiles,
    };
  }

  const DEFAULT_HELPER_URL = 'http://127.0.0.1:47830';

  /** Create a client for the optional LexTop Studio Helper daemon on 127.0.0.1:47830. */
  function createHelperClient({
    baseUrl = DEFAULT_HELPER_URL,
    fetchImpl = globalThis.fetch,
    probeTimeoutMs = 450,
  } = {}) {
    const root = String(baseUrl || DEFAULT_HELPER_URL).replace(/\/+$/, '');

    async function req(path, options = {}) {
      if (typeof fetchImpl !== 'function') {
        throw new Error('Fetch API is unavailable.');
      }
      return fetchImpl(`${root}${path}`, options);
    }

    async function reqJson(path, options = {}) {
      const res = await req(path, options);
      if (!res.ok) {
        const msg = await res.text().catch(() => res.statusText);
        const err = new Error(msg || `Studio helper HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }

    return {
      baseUrl: root,

      async probe() {
        if (typeof fetchImpl !== 'function') return { ok: false };
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ac ? setTimeout(() => ac.abort(), probeTimeoutMs) : null;
        try {
          const res = await req('/api/health', { signal: ac?.signal });
          if (!res.ok) return { ok: false };
          const data = await res.json();
          return data?.ok ? data : { ok: false };
        } catch {
          return { ok: false };
        } finally {
          if (timer) clearTimeout(timer);
        }
      },

      listVideos() {
        return reqJson('/api/videos');
      },

      getActiveVideo() {
        return reqJson('/api/active');
      },

      setActiveVideo(id) {
        return reqJson('/api/active', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        });
      },

      async readRole(id, role) {
        const res = await req(
          `/api/videos/${encodeURIComponent(id)}/role/${encodeURIComponent(role)}`,
        );
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Failed reading role ${role}: HTTP ${res.status}`);
        return res.json();
      },

      /**
       * `base`: the `version` a readRole gave, or 'none' when the file was missing. When the file changed since, the
       * save is refused with an error whose status is 409. It travels in the address: an older helper ignores it there.
       */
      writeRole(id, role, content, { base = '' } = {}) {
        const isObj = typeof content !== 'string';
        const query = base ? `?base=${encodeURIComponent(base)}` : '';
        return reqJson(
          `/api/videos/${encodeURIComponent(id)}/role/${encodeURIComponent(role)}${query}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8' },
            body: isObj ? JSON.stringify(content, null, 2) : content,
          },
        );
      },

      async readSubfile(id, rel, { as = 'text' } = {}) {
        const res = await req(
          `/api/videos/${encodeURIComponent(id)}/file?rel=${encodeURIComponent(rel)}`,
        );
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Failed reading ${rel}: HTTP ${res.status}`);
        if (as === 'bytes') return new Uint8Array(await res.arrayBuffer());
        if (as === 'blob') return res.blob();
        return res.text();
      },

      writeSubfile(id, rel, content) {
        const isBinary = content instanceof Uint8Array
          || content instanceof ArrayBuffer
          || (typeof Blob !== 'undefined' && content instanceof Blob);
        const isText = typeof content === 'string';
        const body = isBinary || isText ? content : JSON.stringify(content, null, 2);
        const contentType = isBinary
          ? 'application/octet-stream'
          : isText
            ? 'text/plain; charset=utf-8'
            : 'application/json';
        return reqJson(
          `/api/videos/${encodeURIComponent(id)}/file?rel=${encodeURIComponent(rel)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body,
          },
        );
      },

      listMedia(id) {
        return reqJson(`/api/videos/${encodeURIComponent(id)}/media`);
      },

      mediaStreamUrl(id, rel) {
        return `${root}/api/videos/${encodeURIComponent(id)}/media-stream?rel=${encodeURIComponent(rel)}`;
      },

      subscribe(onEvent, { since = 0, timeoutMs = 25000 } = {}) {
        let stopped = false;
        let cursor = since;
        let activeAbort = null;

        (async () => {
          while (!stopped) {
            activeAbort = typeof AbortController === 'function' ? new AbortController() : null;
            try {
              const data = await reqJson('/api/events/poll', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ since: cursor, timeoutMs }),
                signal: activeAbort?.signal,
              });
              if (typeof data?.seq === 'number') cursor = data.seq;
              const events = Array.isArray(data?.events) ? data.events : [];
              for (const ev of events) {
                onEvent?.(ev);
              }
            } catch {
              if (stopped) return;
              await new Promise((r) => setTimeout(r, 1000));
            }
          }
        })();

        return () => {
          stopped = true;
          activeAbort?.abort();
        };
      },
    };
  }

  const SUITE_APPS = [
    { id: 'thumbnail', label: 'Plan & Thumbnail', href: 'https://thumbnail.techies.tools' },
    { id: 'script', label: 'Script', href: 'https://script.techies.tools' },
    { id: 'prompter', label: 'Prompter', href: 'https://prompter.techies.tools' },
    { id: 'producer', label: 'Producer', href: 'https://producer.techies.tools' },
    { id: 'video', label: 'Video Review', href: 'https://video.techies.tools' },
  ];

  const DEFAULT_SUITE_HELPER_URL = 'http://127.0.0.1:47830';
  const HELPER_HELLO_MS = 2000;
  const HELPER_PAUSE_MS = 1000;
  const HELPER_MAX_PAUSE_MS = 30000;

  /** Wait until `start`'s callback runs or the signal stops it. `start` gives back its own cleanup. */
  function waitFor(signal, start) {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        signal.removeEventListener('abort', done);
        cleanUp();
        resolve();
      };
      const cleanUp = start(done);
      signal.addEventListener('abort', done);
    });
  }

  /** Rewrite suite app URLs to preview-*.techies.tools when opened on a preview host. */
  function resolveSuiteHref(
    href,
    hostname = typeof location !== 'undefined' ? location.hostname : '',
  ) {
    if (/^preview[-.]/i.test(hostname || '')) {
      return href.replace(
        /^https:\/\/([a-z0-9-]+)\.techies\.tools(\/|$)/i,
        'https://preview-$1.techies.tools$2',
      );
    }
    return href;
  }

  /** Return the ordered pipeline items, marking active and new-tab behavior. */
  function buildAppEntries({ currentApp = '', activeVideo = null, hostname } = {}) {
    const stayOpen = currentApp === 'prompter' || currentApp === 'producer';
    const stages = activeVideo?.stages || null;
    return SUITE_APPS.map((item) => {
      const active = item.id === currentApp;
      return {
        ...item,
        href: resolveSuiteHref(item.href, hostname),
        active,
        newTab: !active && stayOpen,
        ready: Boolean(stages && stages[item.id]),
      };
    });
  }

  const SHEET_CSS = `
  :host {
    display: inline-flex;
    align-items: center;
    position: relative;
    font-family: var(--font-ui, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
    color: var(--text, light-dark(oklch(22% 0 none), oklch(95% 0.012 280)));
  }
  :host([surface="dark"]) {
    color-scheme: dark;
    color: oklch(95% 0.012 280);
  }
  :host([placement="floating"]) {
    position: fixed;
    inset-block-start: 12px;
    inset-inline-start: 12px;
    z-index: 40;
  }
  *, *::before, *::after { box-sizing: border-box; }
  .wrap { position: relative; display: inline-flex; align-items: center; }
  .trigger {
    position: relative;
    display: inline-grid;
    place-items: center;
    inline-size: 28px;
    block-size: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius, 6px);
    background: transparent;
    color: var(--muted, currentColor);
    cursor: pointer;
  }
  :host([placement="floating"]) .trigger {
    background: var(--surface, light-dark(#fff, oklch(19.5% 0.06 280)));
    box-shadow: var(--shadow-small, 0 1px 3px oklch(0% 0 none / 0.16));
  }
  :host([placement="dock"]) .trigger {
    inline-size: 34px;
    block-size: 34px;
    border-radius: 8px;
  }
  .trigger[aria-expanded="true"] {
    background: var(--pressed, color-mix(in oklch, currentColor 12%, transparent));
    color: var(--text, currentColor);
  }
  .trigger:focus-visible,
  .app:focus-visible,
  .theme-btn:focus-visible,
  .apps-link:focus-visible,
  .video-select:focus-visible {
    outline: 2px solid var(--accent-ink, var(--accent, oklch(70.4% 0.1915 37.1)));
    outline-offset: 2px;
  }
  .helper-dot {
    position: absolute;
    inset-block-start: 4px;
    inset-inline-end: 4px;
    inline-size: 6px;
    block-size: 6px;
    border-radius: 999px;
    background: var(--agent, oklch(53% 0.1 155));
  }
  .helper-dot[hidden] { display: none; }
  .pop {
    position: absolute;
    inset-block-start: calc(100% + 6px);
    inset-inline-start: 0;
    z-index: 60;
    inline-size: 232px;
    padding: 6px;
    border: 0;
    border-radius: var(--radius-panel, 10px);
    background: var(--surface, light-dark(#fff, oklch(19.5% 0.06 280)));
    color: var(--text, light-dark(#1d1d22, #f1f1f7));
    box-shadow: var(--shadow, 0 8px 28px oklch(0% 0 none / 0.22));
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  :host([placement="dock"]) .pop {
    inset-block-start: auto;
    inset-block-end: calc(100% + 8px);
  }
  .pop[hidden] { display: none !important; }
  .video-row {
    padding: 2px 2px 4px;
    border-block-end: 1px solid var(--line, color-mix(in oklch, currentColor 14%, transparent));
    margin-block-end: 2px;
  }
  .video-row[hidden] { display: none; }
  .video-select {
    inline-size: 100%;
    block-size: 30px;
    padding-inline: 8px;
    border: 0;
    border-radius: var(--radius, 6px);
    background: var(--raised, color-mix(in oklch, currentColor 7%, transparent));
    color: inherit;
    font: 500 12px/1 var(--font-ui, inherit);
    cursor: pointer;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .app {
    display: flex;
    align-items: center;
    gap: 8px;
    block-size: 32px;
    padding-inline: 9px;
    border-radius: var(--radius, 6px);
    color: inherit;
    text-decoration: none;
    font-size: 13px;
    font-weight: 500;
  }
  .app[aria-current="page"] {
    background: var(--accent-soft, color-mix(in oklch, oklch(70.4% 0.1915 37.1) 15%, transparent));
    color: var(--accent-ink, oklch(70.4% 0.1915 37.1));
    font-weight: 600;
  }
  .app__name {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .app__dot {
    inline-size: 6px;
    block-size: 6px;
    border-radius: 999px;
    background: var(--agent, oklch(53% 0.1 155));
    flex: none;
  }
  .app__dot[hidden] { display: none; }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-block-start: 6px;
    margin-block-start: 4px;
    border-block-start: 1px solid var(--line, color-mix(in oklch, currentColor 14%, transparent));
  }
  .themes {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius, 6px);
    background: var(--raised, color-mix(in oklch, currentColor 7%, transparent));
  }
  .theme-btn,
  .apps-link {
    display: inline-grid;
    place-items: center;
    inline-size: 26px;
    block-size: 24px;
    border: 0;
    border-radius: var(--radius-small, 4px);
    background: transparent;
    color: var(--muted, currentColor);
    text-decoration: none;
    cursor: pointer;
  }
  .theme-btn[aria-pressed="true"] {
    background: var(--surface, light-dark(#fff, oklch(19.5% 0.06 280)));
    color: var(--text, currentColor);
    box-shadow: var(--shadow-small, 0 1px 2px oklch(0% 0 none / 0.14));
  }
  svg { inline-size: 16px; block-size: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  @media (hover: hover) and (pointer: fine) {
    .trigger:hover { background: var(--hover, color-mix(in oklch, currentColor 7%, transparent)); color: var(--text, currentColor); }
    .app:not([aria-current="page"]):hover { background: var(--hover, color-mix(in oklch, currentColor 7%, transparent)); }
    .theme-btn:not([aria-pressed="true"]):hover,
    .apps-link:hover { color: var(--text, currentColor); background: var(--hover, color-mix(in oklch, currentColor 7%, transparent)); }
  }
  @media (prefers-reduced-motion: no-preference) {
    .trigger, .app, .theme-btn, .apps-link { transition: background-color 120ms var(--ease-out, ease), color 120ms var(--ease-out, ease); }
  }
  `;

  const ICONS = {
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
    thumbnail: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-6 6"/>',
    script: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    prompter: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h10M7 14h6"/>',
    producer: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    video: '<rect x="2.5" y="5.5" width="14" height="13" rx="2"/><path d="m16.5 10.5 5-3v9l-5-3Z"/>',
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    dark: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
    apps: '<path d="M7 17 17 7M9 7h8v8"/>',
  };

  const BaseElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
  let cachedSheet = null;
  function attachSuiteStyles(root) {
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root) {
      if (!cachedSheet) {
        cachedSheet = new CSSStyleSheet();
        cachedSheet.replaceSync(SHEET_CSS);
      }
      root.adoptedStyleSheets = [cachedSheet];
      return '';
    }
    return `<style>${SHEET_CSS}</style>`;
  }

  class TechiesSuiteElement extends BaseElement {
    static get observedAttributes() {
      return ['app', 'placement', 'surface', 'enable-helper', 'helper-url'];
    }

    constructor() {
      super();
      this._videos = [];
      this._activeId = '';
      this._helperConnected = false;
      this._helperAbort = null;
      this._helperActiveId = ''; // the active video as the helper last told it, not a pick made here
      this._mounted = false;
      this._onDocPointerDown = (e) => {
        if (!this._open) return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (!path.includes(this)) this.close();
      };
      this._onDocKeyDown = (e) => {
        if (this._open && e.key === 'Escape') {
          e.stopPropagation();
          this.close({ restoreFocus: true });
        }
      };
      this._onThemeChange = () => this._syncThemeButtons();
    }

    get _open() {
      return Boolean(this._pop && !this._pop.hidden);
    }

    connectedCallback() {
      if (!this.shadowRoot && typeof this.attachShadow === 'function') {
        this.attachShadow({ mode: 'open' });
      }
      this._render();
      const forceDark = this.getAttribute('surface') === 'dark';
      initTheme({ forceDark });
      this._syncThemeButtons();
      if (!this._mounted) {
        this._mounted = true;
        document.addEventListener('pointerdown', this._onDocPointerDown);
        document.addEventListener('keydown', this._onDocKeyDown);
        window.addEventListener('techies:themechange', this._onThemeChange);
      }
      if (this.hasAttribute('enable-helper')) {
        this._connectHelper();
      }
    }

    disconnectedCallback() {
      if (this._mounted) {
        this._mounted = false;
        document.removeEventListener('pointerdown', this._onDocPointerDown);
        document.removeEventListener('keydown', this._onDocKeyDown);
        window.removeEventListener('techies:themechange', this._onThemeChange);
      }
      this._stopHelper();
    }

    attributeChangedCallback(name) {
      if (!this.shadowRoot) return;
      if (name === 'surface') {
        applyTheme(getTheme(), { forceDark: this.getAttribute('surface') === 'dark' });
        this._syncThemeButtons();
        return;
      }
      if (name === 'app') {
        this._renderApps();
        return;
      }
      if (name === 'enable-helper' || name === 'helper-url') {
        this._stopHelper();
        if (this.isConnected && this.hasAttribute('enable-helper')) {
          this._connectHelper();
        } else {
          this._setHelperState(false);
        }
      }
    }

    setVideos(videos = [], activeId = this._activeId) {
      this._videos = Array.isArray(videos) ? videos : [];
      if (activeId !== undefined) this._activeId = activeId || '';
      this._renderVideos();
      this._renderApps();
    }

    setActiveVideo(videoOrId) {
      if (!videoOrId) {
        this._activeId = '';
      } else if (typeof videoOrId === 'string') {
        this._activeId = videoOrId;
      } else {
        this._activeId = videoOrId.id || '';
        if (this._activeId && !this._videos.some((v) => v.id === this._activeId)) {
          this._videos = [videoOrId, ...this._videos];
        }
      }
      this._renderVideos();
      this._renderApps();
    }

    open() {
      if (!this._pop) return;
      this._pop.hidden = false;
      this._trigger?.setAttribute('aria-expanded', 'true');
      this._syncThemeButtons();
    }

    close({ restoreFocus = false } = {}) {
      if (!this._pop) return;
      this._pop.hidden = true;
      this._trigger?.setAttribute('aria-expanded', 'false');
      if (restoreFocus) this._trigger?.focus();
    }

    toggle() {
      if (this._open) this.close();
      else this.open();
    }

    _helperBaseUrl() {
      return (this.getAttribute('helper-url') || DEFAULT_SUITE_HELPER_URL).replace(/\/+$/, '');
    }

    _setHelperState(connected) {
      this._helperConnected = Boolean(connected);
      if (this._helperDot) {
        this._helperDot.hidden = !this._helperConnected;
      }
      if (this._trigger) {
        this._trigger.title = this._helperConnected ? 'Studio helper connected' : 'Techies apps';
      }
    }

    // Follows the helper for as long as the page is open, also after it restarts.
    async _connectHelper() {
      if (typeof fetch !== 'function') return;
      this._stopHelper();
      const ac = new AbortController();
      this._helperAbort = ac;
      const { signal } = ac;
      let met = false;
      let pause = HELPER_PAUSE_MS;
      while (!signal.aborted) {
        const since = await this._helperEventNumber(signal);
        if (signal.aborted) return;
        if (since !== null) {
          this._setHelperState(true);
          if (await this._refreshHelperLibrary({ signal, reconnected: met })) {
            met = true;
            if (await this._pollHelper(since, signal)) pause = HELPER_PAUSE_MS;
          }
          if (signal.aborted) return;
        }
        this._setHelperState(false);
        if (met) {
          await waitFor(signal, (done) => {
            const timer = setTimeout(done, pause);
            return () => clearTimeout(timer);
          });
          pause = Math.min(pause * 2, HELPER_MAX_PAUSE_MS);
        } else {
          // Most visitors have no helper. Look again only when they come back to this tab.
          await waitFor(signal, (done) => {
            const look = () => { if (document.visibilityState === 'visible') done(); };
            document.addEventListener('visibilitychange', look);
            return () => document.removeEventListener('visibilitychange', look);
          });
        }
      }
    }

    // The number of the newest event, or null without a helper. Starting there keeps a fresh page from
    // taking an old "active video changed" for a new one.
    async _helperEventNumber(signal) {
      const base = this._helperBaseUrl();
      try {
        const limit = AbortSignal.any([signal, AbortSignal.timeout(HELPER_HELLO_MS)]);
        const res = await fetch(`${base}/api/health`, { signal: limit });
        if (!res.ok || !(await res.json())?.ok) return null;
        const events = await this._fetchEvents(0, 50, limit);
        return typeof events?.seq === 'number' ? events.seq : null;
      } catch {
        return null;
      }
    }

    async _fetchEvents(since, timeoutMs, signal) {
      const base = this._helperBaseUrl();
      const res = await fetch(`${base}/api/events/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ since, timeoutMs }),
        signal,
      });
      return res.ok ? res.json() : null;
    }

    // Tells whether the list came in.
    async _refreshHelperLibrary({ signal, reconnected = false }) {
      const base = this._helperBaseUrl();
      try {
        const [listRes, activeRes] = await Promise.all([
          fetch(`${base}/api/videos`, { signal }),
          fetch(`${base}/api/active`, { signal }),
        ]);
        if (listRes.ok) {
          const data = await listRes.json();
          const videos = Array.isArray(data?.videos) ? data.videos : [];
          const active = activeRes.ok ? await activeRes.json() : null;
          if (signal.aborted) return false;
          const before = this._helperActiveId;
          this._helperActiveId = active?.id || data?.activeId || '';
          this.setVideos(videos, this._helperActiveId);
          this.dispatchEvent(new CustomEvent('techies:helperready', {
            bubbles: true,
            composed: true,
            detail: { videos, activeId: this._activeId, reconnected },
          }));
          // The event for a video picked while this page was cut off never came.
          if (reconnected && this._helperActiveId !== before) {
            this._sendHelperEvent({ type: 'active-changed', videoId: this._helperActiveId });
          }
          return true;
        }
      } catch {
        // Silent fallback when helper drops.
      }
      return false;
    }

    _sendHelperEvent(detail) {
      this.dispatchEvent(new CustomEvent('techies:helperevent', { bubbles: true, composed: true, detail }));
    }

    // Passes events on until the helper stops answering. Tells whether it answered at all.
    async _pollHelper(since, signal) {
      let answered = false;
      try {
        while (!signal.aborted) {
          const data = await this._fetchEvents(since, 25000, signal);
          if (!data) break;
          answered = true;
          if (typeof data.seq === 'number') since = data.seq;
          const events = Array.isArray(data.events) ? data.events : [];
          if (events.some((ev) => ev.type === 'active-changed' || ev.type === 'file-changed')) {
            await this._refreshHelperLibrary({ signal });
          }
          if (signal.aborted) break;
          for (const ev of events) this._sendHelperEvent(ev);
        }
      } catch {
        // The helper stopped, or this page did.
      }
      return answered;
    }

    _stopHelper() {
      this._helperAbort?.abort();
      this._helperAbort = null;
    }

    _render() {
      if (!this.shadowRoot || this._rendered) return;
      this._rendered = true;
      const root = this.shadowRoot;
      const styleFallback = attachSuiteStyles(root);
      root.innerHTML = `
        ${styleFallback}
        <div class="wrap">
          <button class="trigger" type="button" aria-label="Techies apps" aria-haspopup="dialog" aria-expanded="false" title="Techies apps">
            <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.grid}</svg>
            <span class="helper-dot" hidden></span>
          </button>
          <div class="pop" role="dialog" aria-label="Techies suite" hidden>
            <div class="video-row" hidden>
              <select class="video-select" aria-label="Active video"></select>
            </div>
            <nav class="list" aria-label="Techies creator apps"></nav>
            <div class="foot">
              <div class="themes" role="group" aria-label="Theme">
                <button class="theme-btn" type="button" data-theme="system" aria-label="System theme" title="System theme" aria-pressed="false">
                  <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.system}</svg>
                </button>
                <button class="theme-btn" type="button" data-theme="light" aria-label="Light theme" title="Light theme" aria-pressed="false">
                  <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.light}</svg>
                </button>
                <button class="theme-btn" type="button" data-theme="dark" aria-label="Dark theme" title="Dark theme" aria-pressed="false">
                  <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.dark}</svg>
                </button>
              </div>
              <a class="apps-link" href="https://techies.tools/apps" target="_blank" rel="noopener" aria-label="All Techies apps" title="All Techies apps">
                <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.apps}</svg>
              </a>
            </div>
          </div>
        </div>
      `;
      this._trigger = root.querySelector('.trigger');
      this._helperDot = root.querySelector('.helper-dot');
      this._pop = root.querySelector('.pop');
      this._videoRow = root.querySelector('.video-row');
      this._videoSelect = root.querySelector('.video-select');
      this._list = root.querySelector('.list');
      this._themeBtns = Array.from(root.querySelectorAll('.theme-btn'));

      this._trigger.addEventListener('click', () => this.toggle());
      this._pop.addEventListener('keydown', (e) => this._handleNavKey(e));

      this._videoSelect.addEventListener('change', async () => {
        const id = this._videoSelect.value;
        const video = this._videos.find((v) => v.id === id) || null;
        this._activeId = id;
        this._renderApps();
        // Told before the helper answers: what the person does next counts as newer than this choice.
        this.dispatchEvent(new CustomEvent('techies:videoselect', {
          bubbles: true,
          composed: true,
          detail: { id, video },
        }));
        if (this._helperConnected && this.hasAttribute('enable-helper') && id) {
          try {
            await fetch(`${this._helperBaseUrl()}/api/active`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id }),
            });
          } catch {
            // Helper offline fallback.
          }
        }
      });

      for (const btn of this._themeBtns) {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.theme;
          if (!THEME_MODES.includes(mode)) return;
          setTheme(mode, { forceDark: this.getAttribute('surface') === 'dark' });
          this._syncThemeButtons();
        });
      }

      this._renderVideos();
      this._renderApps();
      this._syncThemeButtons();
    }

    _handleNavKey(e) {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const focusables = Array.from(
        this._pop.querySelectorAll('.video-select:not([hidden]), .app, .theme-btn, .apps-link'),
      ).filter((el) => !el.closest('[hidden]'));
      if (!focusables.length) return;
      const active = this.shadowRoot.activeElement;
      const idx = focusables.indexOf(active);
      if (e.key === 'ArrowDown' && active?.tagName === 'SELECT') return;
      if (e.key === 'ArrowUp' && active?.tagName === 'SELECT') return;
      e.preventDefault();
      let nextIdx = 0;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = focusables.length - 1;
      else if (e.key === 'ArrowDown') nextIdx = idx >= 0 ? (idx + 1) % focusables.length : 0;
      else if (e.key === 'ArrowUp') nextIdx = idx > 0 ? idx - 1 : focusables.length - 1;
      focusables[nextIdx]?.focus();
    }

    _renderVideos() {
      if (!this._videoRow || !this._videoSelect) return;
      if (!this._videos.length) {
        this._videoRow.hidden = true;
        this._videoSelect.innerHTML = '';
        return;
      }
      this._videoRow.hidden = false;
      this._videoSelect.innerHTML = '';
      for (const v of this._videos) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = v.title || v.name || v.id;
        if (v.id === this._activeId) opt.selected = true;
        this._videoSelect.appendChild(opt);
      }
      if (!this._activeId && this._videos[0]) {
        this._activeId = this._videos[0].id;
      }
    }

    _renderApps() {
      if (!this._list) return;
      const currentApp = this.getAttribute('app') || '';
      const activeVideo = this._videos.find((v) => v.id === this._activeId) || null;
      const entries = buildAppEntries({ currentApp, activeVideo });
      this._list.innerHTML = '';
      for (const entry of entries) {
        const link = document.createElement('a');
        link.className = 'app';
        link.href = entry.href;
        if (entry.active) link.setAttribute('aria-current', 'page');
        if (entry.newTab) {
          link.target = '_blank';
          link.rel = 'noopener';
        }
        link.innerHTML = `
          <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[entry.id] || ICONS.grid}</svg>
          <span class="app__name"></span>
          <span class="app__dot"${entry.ready ? '' : ' hidden'} title="Files ready"></span>
        `;
        link.querySelector('.app__name').textContent = entry.label;
        this._list.appendChild(link);
      }
    }

    _syncThemeButtons() {
      if (!this._themeBtns) return;
      const current = getTheme();
      for (const btn of this._themeBtns) {
        btn.setAttribute('aria-pressed', String(btn.dataset.theme === current));
      }
    }
  }

  function registerSuiteElement() {
    if (
      typeof HTMLElement !== 'undefined'
      && typeof customElements !== 'undefined'
      && !customElements.get('techies-suite')
    ) {
      customElements.define('techies-suite', TechiesSuiteElement);
    }
  }
  return {
    THEME_MODES,
    SUITE_APPS,
    DEFAULT_HELPER_URL,
    getTheme,
    setTheme,
    applyTheme,
    initTheme,
    openBrowserVideoFolder,
    createHelperClient,
    registerSuiteElement,
  };
})();

export function suiteGetTheme(opts) { return TECHIES_SUITE.getTheme(opts); }
export function suiteSetTheme(mode, opts) { return TECHIES_SUITE.setTheme(mode, opts); }
export function suiteInitTheme(opts) { return TECHIES_SUITE.initTheme(opts); }
export function suiteOpenBrowserVideoFolder(handle) { return TECHIES_SUITE.openBrowserVideoFolder(handle); }
export function suiteCreateHelperClient(opts) { return TECHIES_SUITE.createHelperClient(opts); }
export function suiteRegisterElement() { TECHIES_SUITE.registerSuiteElement(); return true; }
export const SUITE_ELEMENT_READY = suiteRegisterElement();
