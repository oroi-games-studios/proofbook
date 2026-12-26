// The file of a board: an open format, which others write as well. Nothing in it is dropped, nothing a card says is in
// it, and when two change it at once neither is lost.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { boardFile, card, cards, done, drag, near, openBoard, pointOn, press, readBoardFile, saved, studio, until } from './browser.mjs';

const put = (root, id, doc) => { fs.mkdirSync(path.dirname(boardFile(root, id)), { recursive: true }); fs.writeFileSync(boardFile(root, id), typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2)); };
const node = (id, more, x = 0, y = 0) => ({ id, x, y, width: 280, height: 200, ...more });

// As an agent or another tool may write one: every kind of node and field of the format, and some that are in no format.
const BY_HAND = {
  nodes: [
    { ...node('g1', { type: 'group', label: 'This week', background: 'paper.png', backgroundStyle: 'cover', color: '4' }, -40, -40), width: 700, height: 500, 'x-tool': { kept: true } },
    node('n1', { type: 'text', text: '**Bold** thoughts & <b>signs</b>', color: '#ff0000', mood: 'hopeful' }),
    node('c1', { type: 'file', file: 'products/shoplist/feature-04.md', subpath: '#Goal', color: '2' }, 320, 0),
    node('c2', { type: 'file', file: 'an/old/path.md', ref: 'SL08X-R2' }, 0, 240),
    node('p1', { type: 'file', file: 'products/shoplist/feature-05.md', ref: 'SL05X-P1' }, 320, 240),
    node('l1', { type: 'link', url: 'https://example.com/a?b=1' }, 700, 0),
    node('odd', { type: 'poem', lines: ['one', 'two'] }, 700, 240),
  ],
  edges: [
    { id: 'e1', fromNode: 'n1', fromSide: 'bottom', fromEnd: 'arrow', toNode: 'c1', toSide: 'left', toEnd: 'none', color: '1', label: 'leads to', weight: 3 },
    { id: 'e2', fromNode: 'n1', toNode: 'nowhere' },
  ],
  viewport: { zoom: 0.4 },
};

test('Site.Canvas.File: a board written by hand opens as one\'s own do, and nothing in it is dropped by a save [PSCANVAS-R23]', async () => {
  const site = await studio({ make: (root) => put(root, 'By hand', BY_HAND) });
  const page = await openBoard(site, '?board=By%20hand');
  const now = await cards(page);
  assert.deepEqual(now.map((c) => [c.key, c.kind, c.card]).sort(), [['c1', 'feature', 'SL04X'], ['c2', 'requirement', 'SL08X-R2'], ['l1', 'link', null], ['n1', 'note', null], ['odd', 'other', null], ['p1', 'picture', 'SL05X-P1']]);
  assert.equal(await page.inputValue('.card[data-key=n1] textarea'), '**Bold** thoughts & <b>signs</b>');
  assert.equal(await page.locator('g.hand').count(), 1);
  assert.equal(await page.textContent('.frame.own > b'), 'This week');
  const text = fs.readFileSync(boardFile(site.root, 'By hand'), 'utf8');
  assert.equal(await page.textContent('#saved'), 'Saved');
  await page.waitForTimeout(700);
  assert.equal(fs.readFileSync(boardFile(site.root, 'By hand'), 'utf8'), text, 'looking at it writes nothing');

  await press(page, 'c1');
  await page.keyboard.press('ArrowRight');
  await saved(page);
  const wanted = structuredClone(BY_HAND);
  wanted.nodes[2].x += 20;
  await until(() => readBoardFile(site.root, 'By hand'), (d) => d.nodes[2].x === 340, 'the move is saved');
  assert.deepEqual(readBoardFile(site.root, 'By hand'), wanted, 'only the place of the card that moved has changed');
  assert.match(fs.readFileSync(boardFile(site.root, 'By hand'), 'utf8'), /^\{\n {2}"nodes"/, 'and it is written as it was, with its indentation');
  await done(page);
});

/** Every field of the format, and those the canvas adds: anything else would be a copy of what a card says. */
const FIELDS = {
  file: ['id', 'type', 'x', 'y', 'width', 'height', 'file', 'ref', 'new'],
  text: ['id', 'type', 'x', 'y', 'width', 'height', 'text', 'changed'],
  group: ['id', 'type', 'x', 'y', 'width', 'height', 'label', 'band', 'under', 'stack', 'stackSize', 'new'],
};

test('Site.Canvas.File: a board is JSON Canvas, with places, notes, frames, arrows and references, and no words of a card [PSCANVAS-R22]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await saved(page);
  await page.click('text=Add a note');
  await page.keyboard.type('A thought');
  await page.keyboard.press('Escape');
  await page.click('text=Arrow to…');
  await press(page, 'SL08X');
  await saved(page);
  assert.deepEqual(fs.readdirSync(path.join(site.root, 'boards'), { recursive: true }).map(String).sort(), ['products', path.join('products', 'shoplist.canvas')]);
  const file = boardFile(site.root, 'products/shoplist');
  const doc = readBoardFile(site.root, 'products/shoplist');
  assert.deepEqual(Object.keys(doc).sort(), ['edges', 'nodes']);
  assert.equal(new Set(doc.nodes.map((n) => n.id)).size, doc.nodes.length);
  for (const n of doc.nodes) {
    assert.ok(FIELDS[n.type], `${n.type} is a kind of node`);
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Number.isInteger(n[k]), `${n.id} has a whole number for ${k}`);
    for (const k of Object.keys(n)) assert.ok(FIELDS[n.type].includes(k), `${n.id} has no ${k}`);
  }
  for (const e of doc.edges) assert.ok(e.id && doc.nodes.some((n) => n.id === e.fromNode) && doc.nodes.some((n) => n.id === e.toNode));
  // The references are those the design gives each kind of card.
  const at = (ref) => { const n = doc.nodes.find((x) => (x.ref ?? x.file) === ref); return n && [n.file, n.ref ?? null]; };
  assert.deepEqual(at('SL08X'), ['products/shoplist/feature-08.md', 'SL08X']);
  assert.deepEqual(at('SL08X-A1'), ['products/shoplist/feature-08.md', 'SL08X-A1']);
  assert.deepEqual(at('SL10X/playtest'), ['products/shoplist/feature-10.md', 'SL10X/playtest']);
  assert.deepEqual(at('shoplist/Q4'), ['questions/shoplist/high/q004-about-4.md', 'shoplist/Q4']);
  for (const plain of ['people/planner.md', 'proposals/shoplist/two-lists.md', 'research/shoplist/on-its-own.md', 'mockups/shoplist/first-screen.html']) assert.deepEqual(at(plain), [plain, null]);
  const text = fs.readFileSync(file, 'utf8');
  for (const words of ['List feature', 'shopper needs', 'What of thing', 'narwhal', 'weekly planner', 'pass', 'not run', 'run-1', 'waits']) assert.ok(!text.includes(words), `the file does not hold "${words}"`);
  await done(page);
});

test('Site.Canvas.File: a card whose page, file or requirement is gone keeps its place and names what is missing [PSCANVAS-R27]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', { nodes: [
    node('a', { type: 'file', file: 'products/shoplist/feature-04.md', ref: 'SL04X' }, 10, 20), node('b', { type: 'file', file: 'products/shoplist/feature-05.md', ref: 'SL05X-R3' }, 310, 20),
    node('c', { type: 'file', file: 'research/shoplist/on-its-own.md' }, 610, 20), node('d', { type: 'file', file: 'questions/shoplist/high/q004-about-4.md', ref: 'shoplist/Q4' }, 910, 20), node('e', { type: 'file', file: 'products/shoplist/feature-06.md', ref: 'SL06X-P1' }, 1210, 20),
  ], edges: [] }) });
  const page = await openBoard(site, '?board=Mine');
  assert.deepEqual((await cards(page)).map((c) => c.kind), ['feature', 'requirement', 'research', 'question', 'picture']);
  const text = fs.readFileSync(boardFile(site.root, 'Mine'), 'utf8');
  const at = (rel) => path.join(site.root, rel);
  const edit = (rel, a, b) => fs.writeFileSync(at(rel), fs.readFileSync(at(rel), 'utf8').replaceAll(a, b));
  fs.rmSync(at('products/shoplist/feature-04.md'));
  edit('products/shoplist/feature-05.md', 'SL05X-R3', 'SL05X-R33');
  fs.rmSync(at('research/shoplist/on-its-own.md'));
  fs.rmSync(at('questions/shoplist/high/q004-about-4.md'));
  edit('products/shoplist/feature-06.md', 'SL06X-P1', 'SL06X-P2');
  await until(async () => (await cards(page)).map((c) => c.kind), (k) => k.every((x) => x === 'gone'), 'all five say so');
  for (const [key, x, missing] of [['a', 10, 'SL04X'], ['b', 310, 'SL05X-R3'], ['c', 610, 'research/shoplist/on-its-own.md'], ['d', 910, 'shoplist/Q4'], ['e', 1210, 'SL06X-P1']]) {
    const c = await card(page, key);
    assert.deepEqual([c.x, c.y], [x, 20]);
    assert.ok(c.text.includes(`missing: ${missing}`), `${key} names ${missing}: ${c.text}`);
  }
  await press(page, 'a');
  await page.keyboard.press('ArrowDown');
  await saved(page);
  const wanted = JSON.parse(text);
  wanted.nodes[0].y += 20;
  assert.deepEqual(readBoardFile(site.root, 'Mine'), wanted, 'and a save keeps every one of them');
  await done(page);
});

test('Site.Canvas.File: a file that is no board is shown as such, and never written over [PSCANVAS-R23]', async () => {
  const site = await studio({ make(root) { put(root, 'products/bell', '{ "nodes": [ half a file'); put(root, 'Broken', '{"nodes":{"a":1}}'); put(root, 'Empty', ''); } });
  for (const [query, id] of [['?product=bell', 'products/bell'], ['?board=Broken', 'Broken']]) {
    const text = fs.readFileSync(boardFile(site.root, id), 'utf8');
    const page = await openBoard(site, query);
    assert.match(await page.textContent('#locked'), /cannot be changed here: its file cannot be read/);
    assert.equal(await page.locator('text=Add a note').count(), 0);
    await page.waitForTimeout(600);
    assert.equal(fs.readFileSync(boardFile(site.root, id), 'utf8'), text);
    await done(page);
  }
  const page = await openBoard(site, '?board=Empty');
  await page.click('text=Add a note');
  await saved(page);
  assert.equal(readBoardFile(site.root, 'Empty').nodes.length, 1);
  await done(page);
});

const MINE = { nodes: [node('a', { type: 'text', text: 'mine', changed: '2026-01-01' }), node('b', { type: 'text', text: 'the other', changed: '2026-01-01' }, 400, 0)], edges: [] };
const place = async (page, key) => { const c = await card(page, key); return c && [c.x, c.y]; };

test('Site.Canvas.KeepsBoth: a change is in the file within 2 seconds, and one that cannot be saved is said so until it is [PSCANVAS-R24]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  const x = () => readBoardFile(site.root, 'Mine').nodes[0].x;
  const from = Date.now();
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  await until(x, (v) => v === 20, 'it is saved', 2000);
  assert.ok(Date.now() - from < 2000);
  // Several changes in a row are all there at the end.
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await until(x, (v) => v === 260, 'all of them are saved', 2000);

  let down = true;
  await page.route('**/canvas/board.json*', (route) => (down && route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await page.keyboard.press('ArrowRight');
  await until(() => page.locator('#unsaved').count(), Boolean, 'it says so');
  assert.match(await page.textContent('#unsaved'), /not saved/i);
  assert.equal(await page.textContent('#saved'), 'Not saved');
  await page.waitForTimeout(1800);
  assert.equal(await page.locator('#unsaved').count(), 1, 'and goes on saying so');
  assert.equal(x(), 260);
  down = false;
  await until(x, (v) => v === 280, 'it is saved as soon as it can be');
  await saved(page);
  assert.equal(await page.locator('#unsaved').count(), 0);
  await done(page);
});

for (const [choice, button] of [['mine', '#keep-mine'], ['theirs', '#keep-theirs']]) {
  test(`Site.Canvas.KeepsBoth: when the file has changed meanwhile nothing is overwritten, and keeping ${choice} loses neither [PSCANVAS-R25]`, async () => {
    const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
    const page = await openBoard(site, '?board=Mine');
    let down = true;
    await page.route('**/canvas/board.json*', (route) => (down && route.request().method() === 'PUT' ? route.abort() : route.continue()));
    await press(page, 'a');
    await page.keyboard.press('ArrowRight');
    const agent = structuredClone(MINE);
    agent.nodes[1].x = 900;
    agent.nodes.push(node('c', { type: 'text', text: 'from the agent' }, 0, 500));
    put(site.root, 'Mine', agent);
    down = false;
    await page.waitForSelector('#conflict');
    assert.match(await page.textContent('#conflict'), /changed somewhere else/);
    assert.deepEqual(readBoardFile(site.root, 'Mine'), agent, 'nothing is written over it');
    assert.deepEqual(await place(page, 'a'), [20, 0], 'and the change is still on the board');
    await page.waitForTimeout(1700);
    assert.deepEqual(readBoardFile(site.root, 'Mine'), agent, 'also when nobody answers');
    await page.click(button);
    const mine = structuredClone(MINE);
    mine.nodes[0].x = 20;
    const [kept, other] = choice === 'mine' ? [mine, agent] : [agent, mine];
    await saved(page);
    assert.deepEqual(readBoardFile(site.root, 'Mine'), kept);
    assert.equal((await cards(page)).length, kept.nodes.length);
    // The one not kept is one step back.
    await page.keyboard.press('Control+KeyZ');
    await until(() => readBoardFile(site.root, 'Mine'), (d) => { try { assert.deepEqual(d, other); return true; } catch { return false; } }, 'undo brings back the other');
    await done(page);
  });
}

test('Site.Canvas.KeepsBoth: a file changed while nothing waits to be saved is shown as it is, and undo goes back [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  const agent = structuredClone(MINE);
  agent.nodes[1].x = 900;
  put(site.root, 'Mine', agent);
  await until(() => place(page, 'b'), (p) => p[0] === 900, "the agent's place is on the board");
  assert.equal(await page.locator('#conflict').count(), 0);
  // The same while a card is held: the change waits until it is let go, and then both are asked about.
  await page.keyboard.press('Shift+Digit1');
  const from = await pointOn(page, 'a');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 60, { steps: 4 });
  agent.nodes[1].x = 1200;
  put(site.root, 'Mine', agent);
  await page.waitForTimeout(1800);
  assert.equal((await place(page, 'b'))[0], 900, 'nothing moves under the hand');
  await page.mouse.up();
  await page.waitForSelector('#conflict');
  assert.deepEqual(readBoardFile(site.root, 'Mine'), agent);
  await page.click('#keep-mine');
  await saved(page);
  assert.ok(readBoardFile(site.root, 'Mine').nodes[0].x > 0 && readBoardFile(site.root, 'Mine').nodes[1].x === 900);
  await done(page);
});

test('Site.Canvas.KeepsBoth: a change taken back before it was saved is no change to ask about [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+KeyZ');
  await page.waitForTimeout(1200);
  assert.deepEqual(readBoardFile(site.root, 'Mine'), MINE);
  const agent = structuredClone(MINE);
  agent.nodes[1].x = 900;
  put(site.root, 'Mine', agent);
  await until(() => place(page, 'b'), (p) => p[0] === 900, "the agent's place is on the board");
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('#conflict').count(), 0, 'nothing is asked');
  assert.deepEqual(readBoardFile(site.root, 'Mine'), agent);
  await done(page);
});

test('Site.Canvas.KeepsBoth: a change that could not be saved and was taken back is warned of no longer [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  await page.route('**/canvas/board.json*', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('#unsaved');
  await page.keyboard.press('Control+KeyZ');
  await saved(page);
  assert.deepEqual(readBoardFile(site.root, 'Mine'), MINE);
  await done(page);
});

test('Site.Canvas.KeepsBoth: a board whose file is deleted meanwhile is not lost without a word [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  let down = true;
  await page.route('**/canvas/board.json*', (route) => (down && route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  fs.rmSync(boardFile(site.root, 'Mine'));
  down = false;
  await page.waitForSelector('#conflict');
  assert.match(await page.textContent('#conflict'), /Its file is gone/);
  await page.click('#keep-mine');
  await saved(page);
  assert.equal(readBoardFile(site.root, 'Mine').nodes[0].x, 20);
  assert.ok(near((await place(page, 'a'))[0], 20));
  await drag(page, await pointOn(page, 'b'), { x: 900, y: 700 });
  await done(page);
});

/** The words of a note as its field shows them. */
const wordsIn = (page, key) => page.inputValue(`.card[data-key="${key}"] textarea`);
const NOTED = { nodes: [node('n', { type: 'text', text: 'buy milk' }), node('f', { type: 'group', label: 'Week one' }, 0, 700)], edges: [] };

test('Site.Canvas.KeepsBoth: what goes on without a pause is saved while it goes on [PSCANVAS-R24]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', NOTED) });
  const page = await openBoard(site, '?board=Mine');
  const x = () => readBoardFile(site.root, 'Mine').nodes[0].x;
  await press(page, 'n');
  // A key held down: the browser says it again and again, with never a pause as long as a save waits for.
  let held = true;
  const holding = (async () => { while (held) { await page.keyboard.down('ArrowRight'); await page.waitForTimeout(60); } await page.keyboard.up('ArrowRight'); })();
  const from = Date.now();
  await until(x, (v) => v > 0, 'it is saved while the key is down', 2000);
  assert.ok(Date.now() - from < 2000);
  held = false;
  await holding;
  await page.dblclick('.card[data-key="n"]');
  const start = Date.now();
  let typed = 0;
  while (Date.now() - start < 1900) { await page.keyboard.type('a'); typed += 1; await page.waitForTimeout(50); }
  assert.match(readBoardFile(site.root, 'Mine').nodes[0].text, /a{6}/, `after two seconds of typing ${typed} letters, some are in the file`);
  await done(page);
});

test('Site.Canvas.KeepsBoth: a note that is changed in the file while the caret is in it shows what the file says [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', NOTED) });
  const page = await openBoard(site, '?board=Mine');
  await page.dblclick('.card[data-key="n"]');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('!');
  await saved(page);
  const agent = readBoardFile(site.root, 'Mine');
  agent.nodes[0].text = 'buy milk! And from the agent: bread';
  agent.nodes[1].label = 'Week two';
  put(site.root, 'Mine', agent);
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await until(() => wordsIn(page, 'n'), (t) => t === agent.nodes[0].text, "the agent's words are in the field");
  assert.equal(await page.evaluate(() => document.activeElement.selectionStart), 4, 'and the caret is where it was');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(', and eggs');
  await saved(page);
  assert.equal(readBoardFile(site.root, 'Mine').nodes[0].text, 'buy milk! And from the agent: bread, and eggs', 'the next letter follows them, and writes over none');
  // The same for the name of a frame, and for what undo brings back.
  await page.keyboard.press('Escape');
  await page.focus('.frame.own');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#name'), 'Week two');
  await page.fill('#name', 'Week three');
  await page.click('#undo');
  assert.equal(await page.inputValue('#name'), 'Week two');
  await page.click('#redo');
  await saved(page);
  const more = readBoardFile(site.root, 'Mine');
  more.nodes[1].label = 'Week nine';
  put(site.root, 'Mine', more);
  await until(() => page.inputValue('#name'), (t) => t === 'Week nine', 'the name in the file is in the field');
  await done(page);
});

test('Site.Canvas.KeepsBoth: what is being typed as the question comes up does not answer it [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', NOTED) });
  const page = await openBoard(site, '?board=Mine');
  let down = true;
  await page.route('**/canvas/board.json*', (route) => (down && route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await page.dblclick('.card[data-key="n"]');
  await page.keyboard.type('and ');
  const agent = structuredClone(NOTED);
  agent.nodes[0].text = 'the agent was here';
  put(site.root, 'Mine', agent);
  down = false;
  await page.waitForSelector('#conflict');
  for (const key of ['e', 'g', 'Space', 'g', 'Enter', 's', 'Escape', 'Escape']) await page.keyboard.press(key);
  assert.equal(await page.locator('#conflict').count(), 1, 'it is still asked');
  assert.deepEqual(readBoardFile(site.root, 'Mine'), agent);
  // It is answered by keyboard all the same, once one goes to an answer.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#conflict', { state: 'detached' });
  assert.deepEqual(readBoardFile(site.root, 'Mine'), agent);
  await done(page);
});

test('Site.Canvas.KeepsBoth: a file that cannot be read meanwhile is asked about once, left alone, and taken when it is mended [PSCANVAS-R25]', async () => {
  const site = await studio({ make: (root) => put(root, 'Mine', MINE) });
  const page = await openBoard(site, '?board=Mine');
  let down = true;
  await page.route('**/canvas/board.json*', (route) => (down && route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  const broken = '{ "nodes": [ { "id": "a", ';
  fs.writeFileSync(boardFile(site.root, 'Mine'), broken);
  down = false;
  await page.waitForSelector('#conflict');
  assert.match(await page.textContent('#conflict'), /cannot be read as a board.*writes over what the file holds/s);
  await page.click('#keep-theirs');
  await page.waitForSelector('#locked');
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('#conflict').count(), 0, 'it is not asked again');
  assert.equal(fs.readFileSync(boardFile(site.root, 'Mine'), 'utf8'), broken);
  // The agent finishes what it was writing.
  const agent = structuredClone(MINE);
  agent.nodes[1].x = 900;
  put(site.root, 'Mine', agent);
  await until(() => place(page, 'b'), (p) => p[0] === 900, 'what the file says is on the board');
  assert.equal(await page.locator('#locked').count(), 0);
  await press(page, 'a');
  await page.keyboard.press('ArrowRight');
  await until(() => readBoardFile(site.root, 'Mine').nodes[0].x, (v) => v === 20, 'and the board can be changed again');
  await done(page);

  // Broken before it is opened, the same: and there is no step back to a board with nothing on it.
  fs.writeFileSync(boardFile(site.root, 'Mine'), broken);
  const later = await openBoard(site, '?board=Mine');
  await later.waitForSelector('#locked');
  put(site.root, 'Mine', agent);
  await until(async () => (await cards(later)).length, (n) => n === agent.nodes.length, 'it is there without being opened again');
  assert.ok(await later.locator('#undo').isDisabled());
  // And one that is taken away and put back.
  fs.rmSync(boardFile(site.root, 'Mine'));
  await until(() => later.textContent('#locked').catch(() => ''), (t) => /its file is gone/.test(t), 'it says that the file is gone');
  put(site.root, 'Mine', agent);
  await later.waitForSelector('#locked', { state: 'detached' });
  await done(later);
});
