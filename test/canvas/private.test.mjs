// What the canvas writes, and who is sent what: boards alone are written, by the site's own page on this computer
// alone; and nobody away from it is sent a word of what is not on the pages, nor told that it is there.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { canvasRoute } from '../../src/site/canvas-route.mjs';
import { privateFiles } from '../../src/site/private-files.mjs';
import { SECRETS, makeStudio, newFolder } from './studio.mjs';
import { boardFile, cards, done, drag, files, openBoard, pointOn, press, studio } from './browser.mjs';

const EMPTY = { nodes: [], edges: [] };
/** Asks the site for something with the headers a caller chooses, which a browser would not let a page do. */
function ask(site, target, { method = 'GET', headers = {}, body = null } = {}) {
  const { port, host } = new URL(site.address);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method, headers: { Host: host, ...headers } }, (res) => {
      const parts = [];
      res.on('data', (p) => parts.push(p));
      res.on('end', () => { const text = Buffer.concat(parts).toString('utf8'); resolve({ status: res.statusCode, headers: res.headers, text }); });
    });
    req.on('error', reject);
    req.end(body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}
const own = (site) => ({ Origin: site.address, 'Content-Type': 'application/json' });

test('Site.Canvas.WritesOnlyBoards: a save goes into boards/ and nowhere else, whatever it is named [PSCANVAS-R26]', async () => {
  const outside = newFolder();
  const site = await studio({ make(root) { fs.mkdirSync(path.join(root, 'boards')); fs.symlinkSync(outside, path.join(root, 'boards', 'products'), 'junction'); } });
  const before = files(site.root);
  const names = [
    '../people/planner.md', '../README', '..', '.', '', ' ', 'a/b', 'a\\b', '..\\..\\x', 'products/../../x', 'products/..', 'products/nobody', 'products/shoplist/x', 'products/', '/etc/x', 'C:\\x', 'C:x', 'x\u0000', 'x\ny', 'con', 'nul.txt', 'x.', '.hidden', 'x'.repeat(200), 'x:stream', 'x?', 'x*',
  ];
  for (const name of names) {
    for (const [method, body] of [['PUT', { base: null, doc: EMPTY }], ['POST', { name: 'Fine' }], ['DELETE', { base: 'x' }]]) {
      const r = await ask(site, `/canvas/board.json?id=${encodeURIComponent(name)}`, { method, headers: own(site), body });
      assert.ok(r.status >= 400, `${method} ${JSON.stringify(name)} is refused, not ${r.status}`);
    }
  }
  // A folder in boards/ that is a link to another place is not followed, for a product's board or any other.
  assert.equal((await ask(site, '/canvas/board.json?id=products/bell', { method: 'PUT', headers: own(site), body: { base: null, doc: EMPTY } })).status, 400);
  assert.deepEqual(fs.readdirSync(outside), []);
  // A name to rename to is held to the same.
  assert.equal((await ask(site, '/canvas/board.json?id=Good', { method: 'PUT', headers: own(site), body: { base: null, doc: EMPTY } })).status, 200);
  for (const to of ['../out', 'products/bell', 'a/b', '..', null, 7]) assert.ok((await ask(site, '/canvas/board.json?id=Good', { method: 'POST', headers: own(site), body: { name: to } })).status >= 400, `renamed to ${to}`);
  for (const body of ['', '{', '[]', 'null', '{"base":null}', '{"base":null,"doc":[]}', '{"base":null,"doc":{"nodes":{}}}']) assert.ok((await ask(site, '/canvas/board.json?id=Bad', { method: 'PUT', headers: own(site), body })).status >= 400, `${body} is no board`);
  // A name with odd letters in it that is no path is a name like another, and is not decoded into one.
  assert.equal((await ask(site, `/canvas/board.json?id=${encodeURIComponent('%2e%2e%2fx')}`, { method: 'PUT', headers: own(site), body: { base: null, doc: EMPTY } })).status, 200);
  const { 'boards/Good.canvas': good, 'boards/%2e%2e%2fx.canvas': odd, ...rest } = files(site.root);
  assert.ok(good && odd);
  assert.deepEqual(rest, before, 'nothing else has come, gone or changed');
  fs.rmSync(outside, { recursive: true });
});

/** As a request looks that comes from elsewhere: from another computer, through a tunnel, or from another site's page. */
const STRANGERS = {
  "another site's page": { headers: { Origin: 'https://evil.example' } },
  'a page on another port': { headers: { Origin: 'http://localhost:1' } },
  'a page with no name of its own': { headers: { Origin: 'null' } },
  'a request another site makes': { headers: { 'Sec-Fetch-Site': 'cross-site' } },
  'a name that leads here': { headers: { Host: 'evil.example' } },
  // The site of that name is this one: its pages ask with a name and an origin that agree.
  'a page under a name that leads here': { headers: { Host: 'evil.example', Origin: 'http://evil.example', 'Sec-Fetch-Site': 'same-origin' } },
  'a tunnel': { headers: { 'X-Forwarded-For': '203.0.113.9' } },
  'a proxy': { headers: { Forwarded: 'for=203.0.113.9' } },
  'another computer': { headers: { 'X-Test-From': '192.168.1.20' } },
  'another computer, by IPv6': { headers: { 'X-Test-From': '::ffff:192.168.1.20' } },
};
/** The address a request comes from is the socket's: a test says which, since it cannot come from another computer. */
const from = (req) => { const at = req.headers['x-test-from']; if (at) Object.defineProperty(req.socket, 'remoteAddress', { value: at, configurable: true }); return false; };

test('Site.Canvas.WritesOnlyBoards: a save from another site, another computer or no page at all is refused [PSCANVAS-R26]', async () => {
  const site = await studio({ before: from });
  const save = (headers) => ask(site, '/canvas/board.json?id=Plan', { method: 'PUT', headers: { ...own(site), Connection: 'close', ...headers }, body: { base: null, doc: EMPTY } });
  for (const [who, { headers }] of Object.entries(STRANGERS)) {
    assert.ok([403, 404].includes((await save(headers)).status), `${who} may not save`);
    assert.ok(!fs.existsSync(path.join(site.root, 'boards')), `${who} has saved nothing`);
  }
  const { Origin, ...none } = own(site);
  assert.equal((await ask(site, '/canvas/board.json?id=Plan', { method: 'PUT', headers: none, body: { base: null, doc: EMPTY } })).status, 403, 'a request that names no page');
  assert.equal((await save({ 'Content-Type': 'text/plain' })).status, 403, 'a form of another site can send this without being asked first');
  assert.equal((await save({})).status, 200, "the site's own page may");
  const { version } = JSON.parse((await ask(site, '/canvas/board.json?id=Plan')).text);
  for (const [who, { headers }] of Object.entries(STRANGERS)) {
    for (const [method, body] of [['DELETE', { base: version }], ['POST', { name: 'Taken' }]]) assert.ok([403, 404].includes((await ask(site, '/canvas/board.json?id=Plan', { method, headers: { ...own(site), Connection: 'close', ...headers }, body })).status), `${who}: ${method}`);
  }
  assert.ok(fs.existsSync(boardFile(site.root, 'Plan')));
});

test('Site.Canvas.WritesOnlyBoards: away from the computer the pages are on, the canvas is for looking and says so [PSCANVAS-R26]', async () => {
  const site = await studio({ before: (req) => { req.headers['x-test-from'] = '192.168.1.20'; return from(req); } });
  for (const query of ['', '?product=shoplist']) {
    const page = await openBoard(site, query);
    assert.match(await page.textContent('#looking'), /For looking only\. The pages were read on \d+ \w+ \d{4}/);
    for (const words of ['New board', 'Add a note', 'Tidy…', 'Copy to a board of my own', 'Undo', 'Move']) assert.equal(await page.locator(`#tools >> text="${words}"`).filter({ visible: true }).count(), 0, `there is no ${words}`);
    if (query) {
      const before = await cards(page);
      const p = await pointOn(page, 'SL08X');
      await drag(page, p, { x: p.x + 200, y: p.y + 100 });
      await press(page, 'SL08X');
      await page.keyboard.press('ArrowRight');
      assert.deepEqual((await cards(page)).map((c) => [c.key, c.x, c.y]), before.map((c) => [c.key, c.x, c.y]));
    }
    await done(page);
  }
  assert.ok(!fs.existsSync(path.join(site.root, 'boards')));
});

const words = Object.values(SECRETS);
/** That a text holds none of the private words, and no path or kind of what they lie in. */
function holdsNothing(text, what) {
  for (const w of words) assert.ok(!text.toLowerCase().includes(w), `${what} holds "${w}"`);
  for (const w of ['questions/', 'proposals/', 'research/', 'boards/', 'shoplist/Q']) assert.ok(!text.includes(w), `${what} holds "${w}"`);
}
const makeBoards = (root) => {
  fs.mkdirSync(path.join(root, 'boards/products'), { recursive: true });
  fs.writeFileSync(boardFile(root, `The ${SECRETS.board}`), JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: `an ${SECRETS.board}`, x: 0, y: 0, width: 200, height: 200 }], edges: [] }));
  fs.writeFileSync(boardFile(root, 'products/bell'), JSON.stringify({ nodes: [{ id: SECRETS.board, type: 'text', text: SECRETS.board, x: 0, y: 0, width: 200, height: 200 }], edges: [] }));
};
const bare = (root) => { for (const dir of ['questions', 'proposals', 'research', 'boards']) fs.rmSync(path.join(root, dir), { recursive: true, force: true }); };
/** What does not differ by the time it was read. */
const timeless = (text) => { const { readAt, version, ...rest } = JSON.parse(text); return rest; };

test('Site.Canvas.Private: a reader away from the computer is sent no word and no count of what is not on the pages [PSCANVAS-R40]', async () => {
  const site = await studio({ make: makeBoards, before: from });
  const without = await studio({ make: bare, before: from });
  const paths = [
    '/canvas/', '/canvas/app/app.js', '/canvas/data.json', '/canvas/now.json', '/canvas/now.json?board=products/bell', `/canvas/now.json?board=The%20${SECRETS.board}`,
    '/canvas/board.json?id=products/bell', `/canvas/board.json?id=The%20${SECRETS.board}`, '/canvas/file.json?path=questions/shoplist/high/q004-about-4.md', '/canvas/file.json?path=research/shoplist/on-its-own.md',
  ];
  // On the computer itself they are all there, or this would prove nothing.
  const mine = (await Promise.all(paths.map((p) => ask(site, p)))).map((r) => r.text).join('\n').toLowerCase();
  for (const w of words) assert.ok(mine.includes(w), `the owner is shown "${w}"`);
  for (const [who, { headers }] of Object.entries(STRANGERS)) {
    for (const p of paths) {
      const r = await ask(site, p, { headers: { Connection: 'close', ...headers } });
      // The canvas's own script names the folders, as it does on every site.
      if (!p.includes('/app/')) holdsNothing(r.text, `${p} for ${who}`);
      if (/board\.json|file\.json/.test(p)) assert.deepEqual([r.status, r.text], [404, '{"error":"no such file"}'], `${who}: ${p}`);
    }
    const there = await ask(site, '/canvas/data.json', { headers: { Connection: 'close', ...headers } });
    const none = await ask(without, '/canvas/data.json', { headers: { Connection: 'close', ...headers, ...(headers.Host ? {} : {}) } });
    assert.deepEqual(timeless(there.text), timeless(none.text), `${who} is sent just what a site with none of them sends`);
  }
  // Nor does anything they are sent change when one of them does.
  const stranger = { headers: { Connection: 'close', ...STRANGERS['another computer'].headers } };
  const now = async () => (await ask(site, '/canvas/now.json?board=products/bell', stranger)).text;
  const was = await now();
  fs.writeFileSync(path.join(site.root, 'questions/shoplist/high/q300-new.md'), '# Q300. One more?\n\n## Answer\n');
  const board = path.join(site.root, 'boards/products/bell.canvas');
  assert.ok(fs.existsSync(board));
  fs.appendFileSync(board, '\n');
  await new Promise((r) => { setTimeout(r, 900); });
  assert.equal(await now(), was);
  assert.deepEqual(Object.keys(JSON.parse(was)), ['version'], 'nor that there is a board to ask about');
});

test('Site.Canvas.Private: the canvas gives its own reader the files its cards stand for, and no other file [PSCANVAS-R40]', async () => {
  const site = await studio({ make: makeBoards });
  const read = (p) => ask(site, `/canvas/file.json?path=${encodeURIComponent(p)}`);
  assert.match(JSON.parse((await read('questions/shoplist/high/q004-about-4.md')).text).text, /^# /);
  fs.writeFileSync(path.join(site.root, '.env'), 'KEY=secret');
  fs.writeFileSync(path.join(site.root, 'questions/shoplist/keys.txt'), 'secret');
  for (const p of ['.env', 'site.config.json', 'products/shoplist/README.md', 'boards/products/bell.canvas', 'questions/shoplist/keys.txt', 'questions/../.env', path.join(site.root, '.env'), '', 'questions']) assert.equal((await read(p)).status, 404, `${p} is not given`);
});

test('Site.Canvas.Private: a built site holds none of them, in any of its files [PSCANVAS-R40]', async () => {
  const build = (root) => {
    const dir = newFolder();
    canvasRoute(root).hooks['astro:build:done']({ dir: pathToFileURL(`${dir}${path.sep}`) });
    return dir;
  };
  const root = makeStudio(newFolder());
  makeBoards(root);
  const with_ = build(root);
  assert.deepEqual(Object.keys(files(with_)).filter((f) => !f.startsWith('canvas/app/')), ['canvas/data.json', 'canvas/index.html']);
  for (const f of ['canvas/data.json', 'canvas/index.html']) holdsNothing(fs.readFileSync(path.join(with_, f), 'utf8'), f);
  for (const f of Object.keys(files(with_))) for (const w of words) assert.ok(!fs.readFileSync(path.join(with_, f), 'utf8').includes(w), `${f} holds "${w}"`);
  const data = fs.readFileSync(path.join(with_, 'canvas/data.json'), 'utf8');
  assert.equal(timeless(data).local, false);
  bare(root);
  const none = build(root);
  assert.deepEqual(timeless(data), timeless(fs.readFileSync(path.join(none, 'canvas/data.json'), 'utf8')), 'nor anything that says they are there');
  for (const d of [root, with_, none]) fs.rmSync(d, { recursive: true, force: true });
});

test('Site.Canvas.Private: the dev server hands none of them out by its path, in whatever form it is asked [PSCANVAS-R40]', async () => {
  const root = makeStudio(newFolder());
  makeBoards(root);
  fs.mkdirSync(path.join(root, 'mockups/research'), { recursive: true });
  fs.writeFileSync(path.join(root, 'mockups/research/drawn.html'), '<title>Drawn</title>');
  fs.symlinkSync(path.join(root, 'research'), path.join(root, 'products/way-in'), 'junction');
  const plugin = privateFiles(root);
  let guard = null;
  plugin.configureServer({ middlewares: { use(f) { guard = f; } } });
  /** Whether the dev server goes on to look for what is asked. */
  const passes = (url) => { let on = false; const res = { setHeader() {}, end() {} }; guard({ url, headers: {} }, res, () => { on = true; }); assert.ok(on || res.statusCode === 404); return on; };
  const full = root.split(path.sep).join('/').replace(/^\//, '');
  const q = 'questions/shoplist/high/q004-about-4.md';
  assert.ok(fs.existsSync(path.join(root, q)));
  const forms = [
    ...['', '?import', '?raw', '?url', '?html-proxy', '?.css', '?lang.css&inline', '?import&t=1', '#x'].map((end) => `/${q}${end}`),
    `/@fs/${full}/${q}?import`, `/@fs//${full}/${q}`, `/@id/${full}/${q}`, `/@id/__x00__/${full}/${q}`, `/${full}/${q}`, `/products/../${q}`, `/canvas/../${q}?import`, `//${q}`, `/./${q}`, `/products/%2e%2e/${q}`,
    `/${q.replace('questions', '%71uestions')}`, `/${q.replace('questions', '%2571uestions')}`, `/${q.replaceAll('/', '%2F')}`, `/${q.replaceAll('/', '\\')}`,
    `/_image?href=${encodeURIComponent(`/@fs/${full}/${q}`)}&f=webp`, `/_image?href=${encodeURIComponent(`http://localhost/${q}`)}`,
    '/products/way-in/shoplist/on-its-own.md?import', '/research/shoplist/on-its-own.md', '/proposals/shoplist/x.md?import', '/boards/products/bell.canvas?import', '/boards', '/questions/',
    ...(process.platform === 'win32' ? [`/${q.toUpperCase()}`, `/${q}::$DATA`, `/questions::$INDEX_ALLOCATION/${q.slice(10)}?import`, `/@fs//localhost/C$/${full.slice(3)}/${q}`] : []),
  ];
  for (const url of forms) assert.ok(!passes(url), `${url} is not handed out`);
  // One that is not there is answered the same, so that nobody learns which are.
  for (const url of ['/questions/nobody/q1.md', '/research/none.md?import']) assert.ok(!passes(url), `${url} tells nothing`);
  // Nor is a copy of the pages handed out, inside the site's folder or beside it, nor a page of nobody's.
  const beside = newFolder();
  const copies = [path.join(root, '.agents/copy'), path.join(root, 'tools/copy'), beside];
  for (const at of copies) {
    fs.mkdirSync(path.join(at, 'questions/bell'), { recursive: true });
    fs.writeFileSync(path.join(at, 'site.config.json'), '{}');
    fs.writeFileSync(path.join(at, 'questions/bell/q901.md'), '# Q901');
    fs.writeFileSync(path.join(at, 'notes.md'), 'notes');
  }
  const asPath = (p) => `/@fs/${p.split(path.sep).join('/').replace(/^\//, '')}`;
  for (const at of copies) for (const end of ['', '?import']) assert.ok(!passes(`${asPath(path.join(at, 'questions/bell/q901.md'))}${end}`), `${at}${end}`);
  for (const url of ['/.agents/copy/questions/bell/q901.md', '/.agents/copy/notes.md', '/tools/copy/questions/bell/q901.md?import', `${asPath(path.join(beside, 'notes.md'))}?import`]) assert.ok(!passes(url), `${url} is not handed out`);
  assert.throws(() => plugin.load(path.join(beside, 'notes.md')), /canvas alone/);
  // Nor one of these folders alone, with nothing to say what it is a copy of.
  for (const dir of ['tools/old/questions/bell', 'node_modules/copy/proposals', 'tools/boards/products']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    const file = dir.includes('boards') ? 'bell.canvas' : 'one.md';
    fs.writeFileSync(path.join(root, dir, file), 'words');
    for (const url of [`/${dir}/${file}`, `/${dir}/${file}?import`, `${asPath(path.join(root, dir, file))}?import`]) assert.ok(!passes(url), `${url} is not handed out`);
  }
  for (const url of ['/tools/copy/notes.md', '/products/shoplist/?q=.agents', asPath(path.resolve('package.json')), asPath(path.resolve('src/site/canvas/app.mjs')), `${asPath(path.join(root, 'node_modules/.vite/deps/x.js'))}?v=1`]) assert.ok(passes(url), `${url} is served`);
  fs.rmSync(beside, { recursive: true });
  // However a file is asked for, no plugin is given one of these to read.
  for (const id of [path.join(root, q), `${full.replace(/^(?![a-z]:)/i, '/')}/${q}?import`, `/${q}`, path.join(root, 'products/way-in/shoplist/on-its-own.md'), path.join(root, 'boards/products/bell.canvas')]) assert.throws(() => plugin.load(id), /canvas alone/, id);
  // And all else is served as ever: the pages, the canvas, and a mockup in a folder of the same name.
  for (const url of ['/', '/products/shoplist/', '/products/shoplist/README.md?import', '/@vite/client', `/@fs/${full}/products/shoplist/README.md`, '/questions-asked/', '/canvas/', `/canvas/file.json?path=${q}`, '/research/drawn.html', '/%']) assert.ok(passes(url), `${url} is served`);
  assert.equal(plugin.load(path.join(root, 'products/shoplist/README.md')), null);
  const { deny } = plugin.config().server.fs;
  for (const dir of ['questions', 'proposals', 'research', 'boards']) assert.ok(deny.some((p) => p.endsWith(`/${dir}/**`)));
  assert.ok(deny.includes('.env'), 'and what Vite keeps back on its own is still kept back');
  fs.rmSync(root, { recursive: true, force: true });
});
