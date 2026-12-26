// /canvas/: every design, its proof and what is on the way to it, laid out as cards on boards that pan and zoom.
//
// The canvas is a page of its own beside the site's: one document, its scripts and what it shows, served by the dev
// server from here and written into a built site by the same functions. What a reader is sent depends on where they
// are. On the computer the pages are kept on, the canvas also shows the questions, the proposals, the research notes
// and the boards, and saves the boards. There is no sign-in here to check, so nobody else is sent any of them, nor
// told that they exist: for them the files are not even read.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSiteConfig, settingsOf, subdirs, tokensCss } from '../docs/lib.mjs';
import { PRIVATE_DIRS, STUDIO, readCards } from '../docs/cards.mjs';
import { firstDays, headOf, itemKey } from '../docs/history.mjs';
import { privateFiles } from './private-files.mjs';
import { BoardError, deleteBoard, listBoards, readBoard, renameBoard, writeBoard } from '../docs/boards.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 8 * 1024 * 1024;

// ---------- the canvas's own files ----------

/** The scripts the canvas runs, by the name each is served under. They are written as modules and are sent as they are. */
const SCRIPTS = {
  'app.js': 'canvas/app.mjs', 'faces.js': 'canvas/faces.mjs', 'arrange.js': 'canvas/arrange.mjs', 'board.js': 'canvas/board.mjs',
  'states.js': 'states.mjs', 'pictures.js': 'pictures.mjs', 'match.js': '../docs/match.mjs',
};
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The canvas's document, scripts and styles, by their path under /canvas/. */
export function canvasFiles(root) {
  const config = readSiteConfig(root);
  const { prefix } = settingsOf(config);
  const own = path.join(root, 'brand', 'tokens.json');
  const tokens = JSON.parse(fs.readFileSync(fs.existsSync(own) ? own : path.join(HERE, 'tokens.json'), 'utf8'));
  const css = `${tokensCss(tokens, prefix)}\n${fs.readFileSync(path.join(HERE, 'canvas', 'canvas.css'), 'utf8').replaceAll('proofbook-', `${prefix}-`)}`;
  const files = {
    // The scripts are all asked for at once, and the fonts, which may come from far away, are not waited for.
    'index.html': ['text/html; charset=utf-8', `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The canvas · ${escapeHtml(config.title)}</title>
<link rel="icon" href="data:,">
${config.fonts ? `<link rel="stylesheet" href="${escapeHtml(config.fonts)}" media="print" onload="this.media='all'">\n` : ''}<link rel="stylesheet" href="/canvas/app/canvas.css">
${Object.keys(SCRIPTS).map((name) => `<link rel="modulepreload" href="/canvas/app/${name}">\n`).join('')}<script type="module" src="/canvas/app/app.js"></script>
</head>
<body><noscript>The canvas is drawn by a script, and scripts are turned off here. Every page it shows is on <a href="/">the site</a>.</noscript></body>
</html>
`],
    'app/canvas.css': ['text/css; charset=utf-8', css],
  };
  for (const [name, from] of Object.entries(SCRIPTS)) {
    const text = fs.readFileSync(path.join(HERE, from), 'utf8').replace(/(from ')(?:\.\.?\/)+(?:[\w-]+\/)*([\w-]+)\.mjs'/g, "$1./$2.js'");
    files[`app/${name}`] = ['text/javascript; charset=utf-8', text];
  }
  return files;
}

// ---------- who is asking ----------

const LOOPBACK = /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/;
const hostOf = (value) => { try { return new URL(`http://${value}`); } catch { return null; } };

/**
 * Whether a request comes from the site's own page, or the reader's own hand, on the computer the pages are kept on.
 * The address alone does not say so: a tunnel or a proxy on this computer passes on what others ask, and a page of
 * another site, open in the reader's browser, asks from here too.
 */
export function isOwnComputer(req) {
  const h = req.headers;
  if (!LOOPBACK.test(req.socket?.remoteAddress ?? '')) return false;
  if (['forwarded', 'via', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'cf-connecting-ip'].some((k) => h[k] !== undefined)) return false;
  const host = hostOf(h.host);
  if (!host || !['localhost', '127.0.0.1', '[::1]'].includes(host.hostname)) return false;
  if (h.origin !== undefined && !sameOrigin(h.origin, host)) return false;
  return h['sec-fetch-site'] === undefined || ['same-origin', 'none'].includes(h['sec-fetch-site']);
}
function sameOrigin(origin, host) {
  try { const o = new URL(origin); return o.host === host.host && /^https?:$/.test(o.protocol); } catch { return false; }
}
/** Whether a request may change a board: it says which page sends it, and that page is the site's own. */
export const mayWrite = (req) => isOwnComputer(req) && req.headers.origin !== undefined && /^application\/json\b/i.test(req.headers['content-type'] ?? '');

// ---------- what the canvas shows ----------

const short = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** What a built site is given: the cards of its pages, and nothing of what is on the way beside them. */
export function publicData(root, now = new Date()) {
  return { version: 'built', local: false, built: true, readAt: now.toISOString(), own: [], ...readCards(root, { priv: false }) };
}

/** What a file looks like from outside. One put in the place of another tells itself apart even with its size and its time. */
const lookOf = (s) => `${s.size} ${s.mtimeMs} ${s.ctimeMs} ${s.ino}`;
/** The texts of files, each read again only when the file looks another: to open a file is the slow part. */
class Texts {
  constructor() { this.kept = new Map(); this.made = new Map(); }

  read(file) {
    const s = fs.statSync(file);
    const was = this.kept.get(file);
    if (was?.look === lookOf(s)) return was.text;
    const text = fs.readFileSync(file, 'utf8');
    this.kept.set(file, { look: lookOf(s), text });
    return text;
  }

  /** What is made of a file's text, made again only when the text is another. */
  once(file, text, make) {
    if (this.made.get(file)?.text !== text) this.made.set(file, { text, value: make(text) });
    return this.made.get(file).value;
  }

  /** Reads many ahead of their being asked for, a few at a time, while the server goes on answering. */
  async ahead(files) {
    const left = files.filter((f) => !this.kept.has(f));
    await Promise.all(Array.from({ length: 12 }, async () => {
      for (let file = left.pop(); file; file = left.pop()) {
        try {
          const s = await fs.promises.stat(file);
          const text = await fs.promises.readFile(file, 'utf8');
          if (!this.kept.has(file)) this.kept.set(file, { look: lookOf(s), text });
        } catch { /* gone meanwhile, and not asked for */ }
      }
    }));
  }
}

/** Reads the pages for the canvas, and again only when one of the files they are in has changed. */
class Reader {
  constructor(root, { history = true } = {}) {
    this.root = root;
    this.useHistory = history;
    this.days = null; // {files, items}: when each first appeared
    this.head = null;
    this.seen = { at: -1e9, sum: { true: '', false: '' } };
    this.kept = new Map();
    this.texts = new Texts();
  }

  /** Reads ahead what a reader who has just come is about to ask for; the private folders only for the owner. */
  ahead(priv) {
    if (this.kept.has(priv)) return;
    this.texts.ahead(this.files(priv).map((f) => f.file).filter((f) => /\.(md|html?|css)$/i.test(f)));
  }

  folders(priv) {
    const s = settingsOf(readSiteConfig(this.root));
    const pages = [...new Set(['people', 'capabilities', 'strategy', 'brand', 'mockups', s.P.dir, ...s.SITE_ROOTS])].filter((d) => !PRIVATE_DIRS.includes(d));
    return priv ? [...pages, ...PRIVATE_DIRS.filter((d) => d !== 'boards')] : pages;
  }

  /** Every file the cards are read from, with its size and time: [{file, s}]. */
  files(priv) {
    const found = [];
    const add = (file) => { try { const s = fs.statSync(file); if (s.isFile()) found.push({ file, s }); } catch { /* none, or gone meanwhile */ } };
    const walk = (dir) => {
      let list;
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (!e.isDirectory()) add(full); else if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(full);
      }
    };
    for (const name of [...this.folders(priv), 'site.config.json']) (/\.\w+$/.test(name) ? add : walk)(path.join(this.root, name));
    return found;
  }

  /** A sum of their names, sizes and times: another one when any of them has changed. */
  sum(priv) {
    if (Date.now() - this.seen.at > 700) this.seen = { at: Date.now(), sum: {} };
    if (this.seen.sum[priv]) return this.seen.sum[priv];
    const hash = createHash('sha256');
    for (const { file, s } of this.files(priv)) hash.update(`${file}\0${lookOf(s)}\n`);
    this.seen.sum[priv] = `${hash.digest('hex').slice(0, 16)}${priv && this.days ? `-${this.head?.slice(0, 8)}` : ''}`;
    return this.seen.sum[priv];
  }

  /** Reads the days from the history in the background: the canvas opens without them, and has them when they are read. */
  async readHistory() {
    if (!this.useHistory || this.reading) return;
    this.reading = true;
    try {
      const head = await headOf(this.root);
      if (head === this.head) return;
      const s = settingsOf(readSiteConfig(this.root));
      const days = await firstDays(this.root, { folders: ['questions', 'proposals'], pages: [...new Set([s.P.dir, 'people', 'capabilities', 'strategy', ...s.SITE_ROOTS.filter((d) => !PRIVATE_DIRS.includes(d))])] });
      this.days = days;
      this.head = head;
      this.seen.at = -1e9;
    } finally { this.reading = false; }
  }

  own() {
    const own = listBoards(this.root);
    return { own, sum: short(JSON.stringify(own.map((b) => b.name))) };
  }

  version(priv) { return priv ? `${this.sum(true)}.${this.own().sum}` : this.sum(false); }

  cards(priv, since) {
    const { texts } = this;
    // How a page is read depends on the settings, so with other settings every page is made anew.
    const settings = JSON.stringify(readSiteConfig(this.root));
    if (settings !== this.settings) { texts.made.clear(); this.settings = settings; }
    return readCards(this.root, { priv, since, read: (file) => texts.read(file), once: (...of) => texts.once(...of) });
  }

  data(priv) {
    const version = this.version(priv);
    if (this.kept.get(priv)?.version === version) return this.kept.get(priv);
    const since = (file, item) => (item === undefined ? this.days?.files.get(file) : this.days?.items.get(`${file}\n${itemKey(item)}`)) ?? null;
    const data = { version, local: priv, readAt: new Date().toISOString(), own: priv ? this.own().own : [], ...this.cards(priv, since) };
    this.kept.set(priv, data);
    return data;
  }
}

// ---------- the dev server ----------

/** A connect middleware for /canvas/. */
export function canvasMiddleware(root, options = {}) {
  const reader = new Reader(root, options);
  // The products' folders say their names: no page is read for them, since every save and every look at a board asks.
  const productIds = () => {
    const ids = subdirs(path.join(root, settingsOf(readSiteConfig(root)).P.dir));
    return [...ids, ids.includes(STUDIO) ? `the-${STUDIO}` : STUDIO];
  };
  reader.readHistory();
  reader.ahead(false);
  let checked = Date.now();

  return async (req, res, next) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return next(); }
    if (url.pathname === '/canvas') { res.statusCode = 302; res.setHeader('Location', `/canvas/${url.search}`); return res.end(); }
    if (!url.pathname.startsWith('/canvas/')) return next();
    const send = (status, type, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // No other site may hold the canvas in a frame, where a press meant for that site would land on a board.
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.end(body);
    };
    const json = (status, body) => send(status, 'application/json; charset=utf-8', JSON.stringify(body));
    const file = url.pathname.slice('/canvas/'.length);
    try {
      const mine = isOwnComputer(req);
      const read = req.method === 'GET' || req.method === 'HEAD';
      if (read && (file === '' || file.startsWith('app/'))) {
        if (file === '' && mine) reader.ahead(true);
        const found = canvasFiles(root)[file || 'index.html'];
        return found ? send(200, ...found) : json(404, { error: 'no such file' });
      }
      if (read && file === 'now.json') {
        if (Date.now() - checked > 30_000) { checked = Date.now(); reader.readHistory(); }
        const id = url.searchParams.get('board');
        return json(200, { version: reader.version(mine), ...(mine && id ? { board: readBoard(root, id, productIds())?.version ?? null } : {}) });
      }
      if (read && file === 'data.json') return json(200, reader.data(mine));
      // What follows is there for the owner's own computer alone, and nobody else is told that it is there.
      if (!mine) return json(404, { error: 'no such file' });
      if (read && file === 'file.json') {
        const asked = url.searchParams.get('path');
        const card = Object.values(reader.data(true).cards).find((c) => c.file === asked && ['question', 'proposal', 'research'].includes(c.kind));
        return card ? json(200, { path: asked, text: fs.readFileSync(path.join(root, asked), 'utf8') }) : json(404, { error: 'no card stands for that file' });
      }
      if (file === 'board.json') {
        const id = url.searchParams.get('id') ?? '';
        if (read) {
          const board = readBoard(root, id, productIds());
          return json(200, board ? { version: board.version, changed: board.changed, ...(board.error ? { error: board.error } : { doc: board.doc }) } : { version: null });
        }
        if (!mayWrite(req)) return json(403, { error: "a board is saved only by the site's own page, on the computer where the pages are kept" });
        const body = JSON.parse(await bodyOf(req) || '{}');
        if (req.method === 'PUT') return json(200, writeBoard(root, id, body, productIds()));
        if (req.method === 'POST') { renameBoard(root, id, body.name, productIds()); return json(200, { name: body.name }); }
        if (req.method === 'DELETE') { deleteBoard(root, id, body.base, productIds()); return json(200, {}); }
      }
      return json(404, { error: 'no such file' });
    } catch (e) {
      if (e instanceof BoardError) {
        const at = e.more.board;
        return json(e.status, { error: e.message, ...('board' in e.more ? { board: at ? { version: at.version, changed: at.changed, error: at.error, doc: at.doc } : { version: null } } : {}) });
      }
      return json(e instanceof SyntaxError ? 400 : 500, { error: e.message.split('\n')[0] });
    }
  };
}

function bodyOf(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (part) => {
      size += part.length;
      if (size > MAX_BODY) { reject(new BoardError(413, 'a board is at most 8 MB')); req.destroy(); return; }
      parts.push(part);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------- the site ----------

/** The Astro integration: the canvas on the dev server, and in a built site for looking at. */
export function canvasRoute(root) {
  return {
    name: 'proofbook-canvas',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => updateConfig({ vite: { plugins: [privateFiles(root)] } }),
      'astro:server:setup': ({ server }) => server.middlewares.use(canvasMiddleware(root)),
      'astro:build:done': ({ dir }) => {
        const to = path.join(fileURLToPath(dir), 'canvas');
        for (const [name, [, body]] of Object.entries(canvasFiles(root))) {
          fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
          fs.writeFileSync(path.join(to, name), body);
        }
        fs.writeFileSync(path.join(to, 'data.json'), JSON.stringify(publicData(root)));
      },
    },
  };
}
