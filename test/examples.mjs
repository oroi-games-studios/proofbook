// The tool is built here, and each extension lives in the repository of its product. This shows that the two work
// apart: the tool is packed as it would be published, each example is copied into a repository of its own, installs
// the pack, and proves its product. Then each product is broken on purpose, and its proof has to notice.
//
//   node test/examples.mjs [--site]     --site also builds the pages of one example as a site

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-examples-'));
const shell = process.platform === 'win32'; // npm is a script there, which only a shell starts
const playwright = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules/playwright/package.json'), 'utf8')).version;

execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: HERE, shell });
const pack = path.join(work, fs.readdirSync(work).find((f) => f.endsWith('.tgz')));

/** Copies an example out, pins what it installs, and commits it as a repository of its own. */
function repository(name) {
  const dir = path.join(work, name);
  fs.cpSync(path.join(HERE, 'examples', name), dir, { recursive: true, filter: (f) => !/node_modules|\.results|__pycache__/.test(f) });
  const file = path.join(dir, 'package.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.devDependencies['@oroi-games-studios/proofbook'] = `file:${pack}`;
  if (json.devDependencies.playwright) json.devDependencies.playwright = playwright;
  fs.writeFileSync(file, JSON.stringify(json, null, 2));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n.results/\n__pycache__/\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...a], { cwd: dir, stdio: 'ignore' });
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--silent'], { cwd: dir, stdio: 'inherit', shell });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'the product');
  return dir;
}
function proofbook(cwd, ...args) {
  const r = spawnSync(path.join(cwd, 'node_modules/.bin/proofbook'), args, { cwd, encoding: 'utf8', shell });
  return { code: r.status, out: r.stdout + r.stderr };
}
/** Runs a folder of pages as a site on this computer, for as long as `use` takes. */
async function onDevServer(cwd, use) {
  const port = 20_000 + (process.pid % 20_000);
  const astro = path.join(cwd, 'node_modules/astro');
  const { bin } = JSON.parse(fs.readFileSync(path.join(astro, 'package.json'), 'utf8'));
  const server = spawn(process.execPath, [path.join(astro, bin.astro ?? bin), 'dev', '--port', String(port)], { cwd });
  let said = '';
  let ended = false;
  for (const out of [server.stdout, server.stderr]) out.on('data', (d) => { said += d; });
  const end = new Promise((r) => { server.on('exit', () => { ended = true; r(); }); });
  const get = (at, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: 'localhost', port, path: at, headers }, (res) => { let text = ''; res.setEncoding('utf8'); res.on('data', (d) => { text += d; }); res.on('end', () => resolve(text)); }).on('error', reject);
  });
  try {
    for (let i = 0; ; i++) {
      assert.ok(!ended && i < 120, `the dev server is not up: ${said}`);
      try { await get('/canvas/'); break; } catch { await new Promise((r) => { setTimeout(r, 500); }); }
    }
    await use(get);
  } finally {
    server.kill();
    await end;
  }
}
function passes(cwd, args, pattern) {
  const r = proofbook(cwd, ...args);
  assert.equal(r.code, 0, r.out);
  if (pattern) assert.match(r.out, pattern);
  console.log(`ok   ${path.basename(cwd)}: ${args.join(' ')}`);
  return r.out;
}
function breaks(cwd, what, file, from, to, id, pattern) {
  const full = path.join(cwd, file);
  const good = fs.readFileSync(full, 'utf8');
  assert.ok(good.includes(from), `${file} has ${from}`);
  fs.writeFileSync(full, good.replace(from, to));
  const r = proofbook(cwd, 'prove', id, '--dry');
  fs.writeFileSync(full, good);
  assert.equal(r.code, 1, `${what}, and the proof did not notice: ${r.out}`);
  assert.match(r.out, pattern);
  console.log(`ok   ${path.basename(cwd)}: ${what}, and ${id} fails`);
}

try {
  const maze = repository('maze');
  passes(maze, ['check'], /0 error\(s\), 0 other warning/);
  passes(maze, ['conformance', 'maze'], /conforms/);
  passes(maze, ['prove', 'maze'], /4 passed, 0 failed/);
  passes(maze, ['status'], /MZLEVEL-R1 pass[\s\S]*MZLEVEL-R4 pass/);
  passes(maze, ['prove', 'maze', '--stale'], /nothing to make/);
  const record = JSON.parse(fs.readFileSync(path.join(maze, '.results', fs.readdirSync(path.join(maze, '.results')).find((f) => f.endsWith('-maze')), 'artifacts/MZLEVEL-A1/record.json'), 'utf8'));
  assert.equal(record.build.version, '1.0.0');
  assert.match(record.build.commit, /^[0-9a-f]{40}$/);
  assert.equal(record.build.dirty, false);
  breaks(maze, 'a level is walled shut', 'game/maze.py', '"#.#...#.#"', '"#.##..#.#"', 'MZLEVEL-A1', /1 of 3 failed: level:two-rooms: no way to win/);
  breaks(maze, 'the player can walk into walls', 'game/maze.py', 'if t != "#" and (t != "D" or self.has_key):', 'if t != "D" or self.has_key:', 'MZLEVEL-A3', /"in-a-wall" must never hold/);
  breaks(maze, 'the player is drawn in another red', 'game/maze.py', '"@": (255, 0, 77)', '"@": (255, 80, 77)', 'MZLEVEL-P1', /outside the palette/);

  // The pages may live in another repository than the product, or be read from the file a site serves.
  fs.renameSync(path.join(maze, 'design'), path.join(work, 'maze-design'));
  const config = path.join(maze, 'proofbook.config.json');
  const named = (pages) => fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), pages }));
  named('../maze-design');
  passes(maze, ['prove', 'MZLEVEL-A2'], /1 passed/);
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { loadRepo, readSiteConfig, requirementsIndex } from '@oroi-games-studios/proofbook/docs';
    const root = ${JSON.stringify(path.join(work, 'maze-design'))};
    fs.writeFileSync('requirements.json', JSON.stringify(requirementsIndex(loadRepo(root, readSiteConfig(root)))));`], { cwd: maze });
  named('requirements.json');
  passes(maze, ['prove', 'MZLEVEL-A2'], /1 passed/);

  const shop = repository('shoplist');
  passes(shop, ['check'], /0 error\(s\), 0 other warning/);
  passes(shop, ['conformance', 'shoplist'], /conforms/);
  passes(shop, ['prove', 'shoplist'], /5 passed, 0 failed/);
  breaks(shop, 'the list is no longer kept', 'app/app.js', "localStorage.setItem('items', JSON.stringify(items));", '', 'SHLIST-A1', /opens it again: did not see "milk-listed"/);
  breaks(shop, 'a tick does nothing', 'app/app.js', 'tick.onchange = () => { item.done = tick.checked; draw(); };', 'tick.onchange = () => {};', 'SHLIST-A2', /Ticks it: did not see "milk-ticked"/);
  breaks(shop, 'an empty line can be added', 'app/app.js', 'if (!name) return;', '', 'SHLIST-A3', /"an-empty-line" must never hold/);
  breaks(shop, 'the French is forgotten', 'app/app.js', "WORDS[navigator.language.slice(0, 2)] ?? WORDS.en", 'WORDS.en', 'SHLIST-P2', /shows "Rien à acheter": not on screen/);
  breaks(shop, 'the list runs off a phone', 'app/app.css', 'li { display: flex;', 'li { display: flex; width: 500px;', 'SHLIST-P1', /mobile: off screen/);

  fs.writeFileSync(path.join(shop, 'junit.xml'), '<testsuite><testcase classname="List" name="keeps [SHLIST-R1]"/></testsuite>');
  passes(shop, ['import', 'junit', 'junit.xml', '--product', 'shoplist'], /1 tests, 1 name a requirement/);

  const fresh = path.join(work, 'fresh');
  fs.mkdirSync(fresh);
  fs.cpSync(path.join(maze, 'node_modules'), path.join(fresh, 'node_modules'), { recursive: true });
  passes(fresh, ['init'], /wrote proofbook\.config\.json/);
  passes(fresh, ['check'], /0 error\(s\)/);

  if (process.argv.includes('--site')) {
    passes(shop, ['init', '--site'], /npm run dev/);
    const site = path.join(shop, 'design');
    const file = path.join(site, 'package.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.dependencies['@oroi-games-studios/proofbook'] = `file:${pack}`;
    fs.writeFileSync(file, JSON.stringify(json));
    const astro = path.join(site, 'astro.config.mjs');
    fs.writeFileSync(astro, fs.readFileSync(astro, 'utf8').replace('results: false', 'results: true'));
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--silent'], { cwd: site, stdio: 'inherit', shell });
    // A question to the owner lies beside the pages. The canvas shows it on this computer, and the built site holds no word of it.
    const question = path.join(site, 'questions/shoplist/high/q001-a-word.md');
    fs.mkdirSync(path.dirname(question), { recursive: true });
    fs.writeFileSync(question, '# Q1. What of the zebrafish?\n\n## Answer\n');
    execFileSync('npm', ['run', 'build'], { cwd: site, stdio: 'inherit', shell });
    for (const f of fs.readdirSync(path.join(site, 'dist'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())) assert.ok(!fs.readFileSync(path.join(f.parentPath, f.name)).includes('zebrafish'), `${f.name} holds no word of a question`);
    assert.match(fs.readFileSync(path.join(site, 'dist/products/shoplist/the-list/index.html'), 'utf8'), /href="\/canvas\/\?product=shoplist&(?:amp;|#x26;|#38;)?card=SHLIST"/, 'a page links to its card');
    await onDevServer(site, async (get) => {
      assert.match(await get('/canvas/data.json'), /zebrafish/);
      const by = question.split(path.sep).join('/');
      for (const at of ['/questions/shoplist/high/q001-a-word.md', `/@fs/${by}`]) {
        for (const end of ['', '?raw', '?url', '?import', '?import&raw', '?html-proxy', '?.css', '?lang.css']) assert.doesNotMatch(await get(at + end), /zebrafish/, `the dev server hands out no question: ${at}${end}`);
        for (const as of ['script', 'style', 'image', 'document']) assert.doesNotMatch(await get(at, { 'Sec-Fetch-Dest': as }), /zebrafish/, `nor to one who asks for it as a ${as}`);
      }
      assert.match(await get('/products/shoplist/the-list/'), /SHLIST-R1/, 'and serves the pages as ever');
    });
    for (const f of ['canvas/index.html', 'canvas/data.json', 'index.html', 'products/shoplist/the-list/index.html', 'requirements.json', 'results/latest.json']) assert.ok(fs.existsSync(path.join(site, 'dist', f)), `the site has ${f}`);
    console.log('ok   shoplist: the pages build as a site, with their results');
  }
  console.log('every example works in a repository of its own');
} finally {
  if (process.env.KEEP) console.log(work); else fs.rmSync(work, { recursive: true, force: true });
}
