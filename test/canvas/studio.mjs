// The test studio: made-up pages, large enough to break a careless layout. A shopping list with fifty features and 160
// questions, a door bell with no question files, a lamp with nothing but an overview, and what belongs to no product.
// Each kind of private file holds a word found nowhere else, so that a leak of it can be searched for.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRepo, requirementsIndex } from '../../src/docs/lib.mjs';
import { canvasMiddleware } from '../../src/site/canvas-route.mjs';
import { resultsMiddleware } from '../../src/site/results-route.mjs';

export const SECRETS = { question: 'zebrafish', proposal: 'quokka', research: 'narwhal', board: 'axolotl' };
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const pad = (n, w = 3) => String(n).padStart(w, '0');
const quote = (s) => JSON.stringify(s);

/** A page with requirements: each row of `reqs` is [text, way, check], the check made up where it is left out. */
export function page({ title, goal, key, kind = 'feature', front = {}, reqs = [], how = '', proof = [], play = [] }) {
  const yaml = Object.entries({ title: quote(title), description: quote(goal), key, kind, version: '1.0.0', ...front }).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`);
  const asks = (name, list) => (list.length ? [`${name}:`, ...list.flatMap((r) => [`  - id: ${r.id}`, `    subject: ${r.subject}`, `    show: ${r.show}`, name === 'proof' ? '    kind: still' : '    outcome: complete'])] : []);
  return `---\n${[...yaml, 'retired: []', ...asks('proof', proof), ...asks('play', play)].join('\n')}\n---\n
## Goal\n\n${goal}\n
## ${kind === 'strategy' ? 'Audience' : kind === 'module' ? 'Consumers' : 'Who uses it'}\n\nSomebody.\n
## ${kind === 'strategy' ? 'Approach' : kind === 'module' ? 'What it provides' : 'How it works'}\n\n${how || 'It works.'}\n
## Requirements\n\n${reqs.map(([text], i) => `- **${key}-R${i + 1}** (must · owner) ${text}`).join('\n') || 'None.'}\n
## Not part of it\n\nNone.\n
## Decisions\n\nNone.\n
## How it is validated\n
| Req | Way | Check |\n|---|---|---|
${reqs.map(([, way, check], i) => (way ? `| ${key}-R${i + 1} | ${way} | ${way === 'unit test' ? `\`${check}\`` : check} |` : null)).filter(Boolean).join('\n')}\n`;
}

export function writer(root) {
  return (rel, text) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
}
export const questionFile = (n, title, { answer = '', names = '', impact = 'medium' } = {}) => `# Q${n}. ${title}\n
**Impact:** ${impact}\n
## Question\n\nA ${SECRETS.question} asks: ${title}${names ? ` Holds up ${names}.` : ''}\n
## Recommendation\n\nChoose the first of the two, the ${SECRETS.question} way.\n
## Answer\n\n<!-- Write the answer under this line. -->\n${answer}\n`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const FEATURES = 50;
const keyOf = (i) => `SL${pad(i, 2)}X`;

export function makeStudio(root) {
  const write = writer(root);
  write('site.config.json', JSON.stringify({
    title: 'Test studio', groups: { apps: 'Apps', tools: 'Tools for the home' }, sold: ['apps'], studioWideAreas: ['house'],
    siteRoots: ['README.md', 'people', 'capabilities', 'products', 'strategy', 'brand', 'notes'],
  }, null, 2));
  write('README.md', '---\ntitle: Test studio\n---\n\nHome.\n');
  write('notes/README.md', '---\ntitle: Notes\n---\n\n## Unresolved\n\n- **Question.** Does the studio keep a cat?\n');
  write('validation/source.json', '{ "dir": ".results" }');
  for (const [id, title] of [['planner', 'The weekly planner'], ['shopper', 'Whoever is in the shop'], ['visitor', 'A visitor nobody names']]) write(`people/${id}.md`, `---\ntitle: ${title}\ndescription: ${title} wants it off their mind.\n---\n\nText.\n`);
  write('people/README.md', '---\ntitle: People\n---\n');

  // ---------- the shopping list ----------
  const sections = ['lists', 'sharing', 'shop'];
  const part = (i) => (i > 46 ? 'pantry' : null);
  for (let i = 1; i <= FEATURES; i++) {
    const key = keyOf(i);
    const proof = i <= 20 ? [{ id: `${key}-P1`, subject: 'screen:list', show: `The list number ${i}, on a phone` }] : [];
    const play = i <= 12 ? [{ id: `${key}-A1`, subject: 'flow:shop', show: `A trip to the shop, number ${i}` }] : [];
    const reqs = [
      [`Line ${i} is kept the moment it is typed.`, 'unit test', `Shop.F${pad(i, 2)}.Kept`],
      [`Line ${i} is read from an arm's length away.`, proof.length ? 'picture' : 'review', proof.length ? `${key}-P1` : `Someone reads line ${i} from the next aisle`],
      [`Line ${i} is found again on the next visit.`, play.length ? 'autoplay' : 'unit test', play.length ? `${key}-A1` : `Shop.F${pad(i, 2)}.Found`],
      ...(i % 3 === 0 ? [[`Line ${i} has a colour nobody has checked.`]] : []),
      ...(i % 10 === 0 ? Array.from({ length: 9 }, (_, n) => [`Line ${i} does thing ${n + 1} as well, which takes a sentence long enough to fill two lines of a card.`, 'playtest', `Five people do thing ${n + 1} of line ${i}`]) : []),
    ];
    const links = [i > 1 && i <= 5 ? `It needs [the one before](${`feature-${pad(i - 1, 2)}`}.md).` : '', i === 3 ? 'The [drawing](/shoplist/first-screen.html) shows it.' : ''].join(' ');
    write(`products/shoplist/${part(i) ? `${part(i)}/` : ''}feature-${pad(i, 2)}.md`, page({
      title: i % 7 === 0 ? `Number ${i}, a thing with a name that is a good deal longer than the others have` : `List feature ${i}`, goal: `The ${i}th thing a shopper needs, without a second look.`, key, how: links,
      front: { consumers: i % 2 ? '[planner]' : '[shopper, planner]', section: part(i) ? undefined : sections[i % 3] }, reqs, proof, play,
    }));
  }
  write('products/shoplist/modules/Shelf.md', page({ title: 'Shelf', goal: 'Keeps the lines in order.', key: 'SHELF', kind: 'module', front: { consumers: '[shoplist]', module: 'Shelf' }, reqs: [['A line is where it was put.', 'unit test', 'Shelf.Order']] }));
  write('products/shoplist/pantry/README.md', '---\ntitle: The pantry\ndescription: What is at home already.\nusers: [planner]\n---\n\nText.\n\n## Unresolved\n\n- **To confirm.** The pantry has one shelf.\n');
  const covered = Array.from({ length: 13 }, (_, i) => `- **Needed.** The width of shelf ${i + 1}, from the shop.`).join('\n');
  write('products/shoplist/README.md', `---\ntitle: Shopping list\ndescription: A list at home and in the shop.\ngroup: apps\nusers: [planner, shopper]\nversion: 1.0.0\nsections:\n  lists: Lists\n  sharing: Sharing\n  shop: In the shop\n---\n\nText.\n\n## Unresolved\n
- **Question.** Is a line that everybody forgot still a line? Nothing else asks this.
- **Question.** What does ${keyOf(1)}-R1 keep when the phone is off? Holds up ${keyOf(1)}-R1.
- **To confirm.** ${keyOf(2)}-R2 is about one arm, not two.
${covered}\n`);
  const levels = [['critical', 3], ['high', 12], ['medium', 50], ['low', 80], ['proposals', 13]];
  let n = 0;
  for (const [level, count] of levels) for (let i = 0; i < count; i++) {
    n += 1;
    const names = n <= FEATURES ? `${keyOf(n)}-R1${n === 2 ? ` and ${keyOf(2)}-R2` : ''}` : '';
    write(`questions/shoplist/${level}/q${pad(n)}-about-${n}.md`, questionFile(n, `What of thing ${n}?`, { names, impact: level === 'proposals' ? 'low' : level }));
  }
  write('questions/shoplist/low/q159-answered.md', questionFile(159, 'Is this one answered?', { answer: 'Yes.' }));
  write('questions/shoplist/low/q160-research.md', questionFile(160, 'Is there evidence?', { answer: 'research' }));
  write('questions/shoplist/README.md', '# The questions\n\nIn order.\n');
  write('proposals/shoplist/no-signal.md', `# The list with no signal\n\n## In short\n\nEvery line stays on the phone first, says the ${SECRETS.proposal}. It changes ${keyOf(1)} and ${keyOf(4)}-R2.\n\n## Answer\n\n`);
  write('proposals/shoplist/two-lists.md', `# Two lists at once\n\n## In short\n\nA second list, for the ${SECRETS.proposal}.\n\n## Answer\n\nThe first half, yes.\n`);
  write('research/shoplist/how-people-walk.md', `---\nquestion: How do people walk a shop?\nused_by: products/shoplist/feature-04.md\n---\n\n# How people walk a shop, and a ${SECRETS.research}\n\nThe ${SECRETS.research} goes round the outer wall. See [the first](../../products/shoplist/feature-01.md).\n`);
  write('research/shoplist/on-its-own.md', `# A note no page names\n\nA ${SECRETS.research} alone.\n`);
  write('mockups/shoplist/first-screen.html', '<!doctype html><title>The first screen</title><body style="background:#eef"><h1>Milk</h1><img src="inside.png" alt=""></body>');
  write('mockups/shoplist/inside.png', PNG);
  write('mockups/shoplist/on-its-own.png', PNG);
  for (let i = 1; i <= 3; i++) write(`strategy/shoplist/plan-${i}.md`, page({ title: `Way ${i} to be heard of`, goal: `People hear of it, way ${i}.`, key: `SP${i}X`, kind: 'strategy', front: { audience: '[planner]' }, reqs: [[`One in ${i + 2} who looks for a list finds it.`, 'metric', `store: Page / Visits >= ${i}00`]] }));
  write('strategy/shoplist/README.md', '---\ntitle: Shopping list strategy\n---\n');
  write('brand/shoplist.md', '---\ntitle: The look of the list\ndescription: A fridge door, not an office.\n---\n');
  write('capabilities/feed-a-home.md', page({ title: 'Feed a home', goal: 'A home is fed without anyone thinking of it.', key: 'FEEDX', kind: 'capability', front: { consumers: '[planner]', products: '[shoplist]' }, reqs: [['Nobody goes hungry.', 'customer', 'Ten homes say so']] }));

  // ---------- the door bell: no question files, a few open items ----------
  for (let i = 1; i <= 3; i++) write(`products/bell/ring-${i}.md`, page({ title: `Ring ${i}`, goal: `The ${i}th ring is heard.`, key: `BELL${i}`, front: { consumers: '[visitor2]' }, reqs: [['It rings.', 'unit test', `Bell.Ring${i}`], ['It stops.', 'unit test', `Bell.Stop${i}`]] }));
  write('products/bell/README.md', '---\ntitle: Door bell\ndescription: Somebody is at the door.\ngroup: tools\nusers: []\nversion: 1.0.0\n---\n\nText.\n\n## Unresolved\n\n- **Question.** How loud is loud? Holds up BELL1.\n- **Question.** Does it ring at night?\n- **To confirm.** One button is enough.\n- **Needed.** The length of the wire.\n- **Conflict.** Ring 1 is short on one page and long on another.\n\n```\n- **Question.** An example is no question.\n```\n');
  write('products/lamp/README.md', '---\ntitle: Lamp\ndescription: It is light.\ngroup: tools\nversion: 1.0.0\n---\n\nText.\n');
  write('products/README.md', '---\ntitle: Products\n---\n');

  // ---------- what belongs to no product ----------
  write('strategy/house/being-known.md', page({ title: 'Being known', goal: 'People know the house.', key: 'HOUSE', kind: 'strategy', front: { audience: '[visitor]' }, reqs: [['The house is known.', 'review', 'The owner asks ten people']] }));
  write('strategy/house/README.md', '---\ntitle: The house\n---\n');
  write('strategy/README.md', '---\ntitle: Strategy\n---\n');
  write('brand/house.md', '---\ntitle: The look of the house\ndescription: White walls.\n---\n');
  write('capabilities/keep-warm.md', page({ title: 'Keep warm', goal: 'Nobody is cold.', key: 'WARMX', kind: 'capability', front: { consumers: '[visitor]' }, reqs: [['It is warm.', 'review', 'Someone sits still for an hour']] }));
  write('capabilities/README.md', '---\ntitle: Capabilities\n---\n');
  write('questions/studio/high/q001-name.md', questionFile(1, 'What is the house called?', { impact: 'high' }));
  publish(root, 'run-1', '2026-03-01T10:00:00Z', FIRST_RUN);
  return root;
}

// ---------- runs ----------

/** What the first run says: most pass, some fail, one page's tests have not run. */
export const FIRST_RUN = (name, id) => (/Shop\.F(07|21)\.Kept/.test(name) || name === 'SL05X-P1' || name === 'SP2X' ? 'fail' : /Shop\.F(09|33)\./.test(name) || /^Bell\.Stop2/.test(name) || /BELL|review/.test(id) ? null : 'pass');

/** Publishes a run that gives every test, picture, run and metric of the studio the outcome `says` gives, or none. */
export function publish(root, run, date, says, suite = 'tests:all') {
  const { features } = requirementsIndex(loadRepo(root));
  const tests = [];
  for (const f of features) {
    const prints = new Map([...f.proof, ...f.play].map((p) => [p.id, p.fingerprint]));
    for (const v of f.validation) {
      if (['review', 'playtest', 'customer'].includes(v.way)) continue;
      const outcome = says(v.way === 'metric' ? f.key : v.check, v.reqs[0]);
      if (outcome) tests.push({ name: v.check, outcome, requirements: v.reqs, detail: '', ...(prints.has(v.check) ? { fingerprint: prints.get(v.check) } : {}) });
      if (outcome && v.way === 'picture') {
        const dir = path.join(root, '.results', run, 'artifacts', v.check);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'phone.png'), PNG);
        fs.writeFileSync(path.join(dir, 'record.json'), JSON.stringify({ proof: v.check, captures: [{ name: 'phone', screen: 'mobile', settings: {}, checks: [], files: [{ file: `artifacts/${v.check}/phone.png` }] }] }));
      }
    }
  }
  const dir = path.join(root, '.results', run);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'all.json'), JSON.stringify({ format: 'proofbook-test-report/v1', tests }));
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ run, date, commit: 'abc1234', dirty: false, reports: [{ suite, file: 'all.json' }] }));
  const latest = path.join(root, '.results', 'latest.json');
  const suites = fs.existsSync(latest) ? JSON.parse(fs.readFileSync(latest, 'utf8')).suites : {};
  fs.writeFileSync(latest, JSON.stringify({ suites: { ...suites, [suite]: run } }));
}

/** Commits what is there as of a day, so that the pages have a history. */
export function commit(root, day, words = 'pages') {
  const git = (...a) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...a], { cwd: root, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_DATE: `${day}T12:00:00Z`, GIT_COMMITTER_DATE: `${day}T12:00:00Z` } });
  if (!fs.existsSync(path.join(root, '.git'))) { git('init', '-q'); fs.writeFileSync(path.join(root, '.gitignore'), '.results/\n'); }
  git('add', '-A');
  git('commit', '-qm', words);
}

export const newFolder = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-canvas-')));

// ---------- a site to look at it on ----------

const TYPES = { html: 'text/html; charset=utf-8', png: 'image/png', js: 'text/javascript', json: 'application/json', css: 'text/css' };

/**
 * The studio on a small server of its own: the canvas and the results as the dev server serves them, the mockups, and
 * a page for every route, drawn by the site's own reader of a page and filled in by its own script. /every-page is all
 * of them in one, to compare the states of many at once.
 */
export async function serve(root, { history = false, port = 0, before = null } = {}) {
  process.env.PROOFBOOK_ROOT = root;
  const lib = pathToFileURL(path.join(SRC, 'site/remark-features.mjs')).href;
  const canvas = canvasMiddleware(root, { history });
  let results = resultsMiddleware(root);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type }); res.end(body); };
    if (before?.(req, res)) return;
    try {
      await canvas(req, res, () => results(req, res, async () => {
        if (url.pathname === '/requirements.json') { send(200, TYPES.json, JSON.stringify(requirementsIndex(loadRepo(root)))); return; }
        if (/^\/scripts\/[\w-]+\.js$/.test(url.pathname)) {
          const name = path.basename(url.pathname, '.js');
          const file = [path.join(SRC, 'site', `${name}.mjs`), path.join(SRC, 'docs', `${name}.mjs`)].find((f) => fs.existsSync(f));
          send(200, TYPES.js, fs.readFileSync(file, 'utf8').replace(/from '[^']*\/([\w-]+)\.mjs'/g, "from './$1.js'"));
          return;
        }
        const mockup = path.join(root, 'mockups', ...url.pathname.split('/').map(decodeURIComponent));
        if (fs.existsSync(mockup) && fs.statSync(mockup).isFile()) { send(200, TYPES[path.extname(mockup).slice(1)] ?? 'text/plain', fs.readFileSync(mockup)); return; }
        send(200, TYPES.html, `<!doctype html><meta name="proofbook-prefix" content="proofbook"><title>${url.pathname}</title><body data-route="${url.pathname}">${drawn(root, url.pathname === '/every-page' ? loadRepo(root).features.map((f) => f.path) : [fileOf(root, url.pathname)], lib)}<script type="module" src="/scripts/validation-states.js"></script></body>`);
      }));
    } catch (e) { send(500, 'text/plain', e.stack); }
  });
  await new Promise((done) => { server.listen(port, '127.0.0.1', done); });
  const address = `http://localhost:${server.address().port}`;
  return {
    address,
    root,
    /** Restarts the site: a new reader of the pages and of the results, as after a crash. */
    freshResults() { results = resultsMiddleware(root); },
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}

/** What the site adds to these pages, by its own code, in a process that has this studio as its folder. */
function drawn(root, files, lib) {
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { default: plugin } = await import(${JSON.stringify(lib)});
    for (const file of ${JSON.stringify(files.filter(Boolean).map((f) => path.join(root, f)))}) {
      const tree = { type: 'root', children: ['Goal', 'How it is validated'].map((value) => ({ type: 'heading', depth: 2, children: [{ type: 'text', value }] })) };
      plugin()(tree, { path: file });
      process.stdout.write(tree.children.filter((n) => n.type === 'html').map((n) => n.value).join(' '));
    }`], { env: { ...process.env, PROOFBOOK_ROOT: root }, encoding: 'utf8', maxBuffer: 1e8 });
}
/** The page a route shows. A route is in small letters, whatever its file is called. */
function fileOf(root, route) {
  const plain = decodeURIComponent(route).replace(/^\/|\/$/g, '').toLowerCase();
  return fs.readdirSync(root, { recursive: true }).map((f) => String(f).split(path.sep).join('/')).find((f) => [`${plain}.md`, `${plain}/readme.md`].includes(f.toLowerCase()));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : makeStudio(newFolder());
  const { address } = await serve(root, { port: Number(process.env.PORT ?? 0), history: true });
  console.log(`${address}/canvas/ shows ${root}`);
}
