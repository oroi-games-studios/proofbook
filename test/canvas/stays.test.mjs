// Places are kept: what a page says may change, and pages may come, go and take other names, and no card that is left
// moves.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { page as pageText, questionFile, serve, writer } from './studio.mjs';
import { areas, boardFile, card, cards, cover, covering, done, drag, inside, openBoard, pointOn, press, readBoardFile, saved, studio, until } from './browser.mjs';

const places = async (page) => Object.fromEntries((await cards(page)).filter((c) => c.kind !== 'stack').map((c) => [c.card, [c.x, c.y, c.w, c.h]]));
const feature = (key, title, section, more = {}) => pageText({ title, goal: 'Something more.', key, front: { consumers: '[planner]', section }, reqs: [['It is there.', 'unit test', `Shop.${key}`]], ...more });
const said = async (page, id) => (await card(page, id))?.text;

/** The studio on a new server, as after the site restarts. */
async function restarted(site) {
  const again = await serve(site.root);
  return { ...again, close: again.close };
}

test('Site.Canvas.Stays: no card that is left moves when pages are added, changed, renamed and removed and the site restarts [PSCANVAS-R15, PSCANVAS-R16]', async () => {
  const site = await studio();
  const { root } = site;
  const write = writer(root);
  let page = await openBoard(site, '?product=shoplist');
  await saved(page);
  // The owner has put one card elsewhere.
  await page.keyboard.press('Shift+Digit1');
  await drag(page, await pointOn(page, 'SL03X'), { x: 1010, y: 760 });
  await saved(page);
  const before = await places(page);
  assert.deepEqual(covering(await cards(page)), []);
  const boxes = (await areas(page)).boxes;
  await done(page);

  const move = (a, b) => fs.renameSync(path.join(root, a), path.join(root, b));
  move('products/shoplist/feature-09.md', 'products/shoplist/pantry/another-name.md'); // another name, in another folder
  fs.rmSync(path.join(root, 'products/shoplist/feature-12.md'));
  const file = path.join(root, 'products/shoplist/feature-15.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('List feature 15', 'Something else altogether'));
  move('questions/shoplist/high/q005-about-5.md', 'questions/shoplist/critical/q005-now-critical.md');
  for (let i = 1; i <= 9; i++) write(`products/shoplist/added-${i}.md`, feature(`NEW${i}X`, `Added ${i}`, i < 8 ? 'lists' : 'sharing'));
  write('products/shoplist/modules/Till.md', pageText({ title: 'Till', goal: 'Adds up.', key: 'TILL', kind: 'module', front: { consumers: '[shoplist]' }, reqs: [['It adds up.', 'playtest', 'Someone adds']] }));
  write('proposals/shoplist/third.md', '# A third\n\nWords.\n');

  const again = await restarted(site);
  try {
    page = await openBoard(again, '?product=shoplist');
    const after = await places(page);
    const gone = ['SL12X', 'SL12X-P1', 'SL12X-A1', 'SL12X/unit test'];
    for (const [id, r] of Object.entries(before)) if (!gone.includes(id)) assert.deepEqual(after[id], r, `${id} stays where it was`);
    assert.match(await said(page, 'SL15X'), /Something else altogether/);
    assert.deepEqual(covering(await cards(page)), [], 'none covers another');

    // The new ones: in their group, marked new, in a free place.
    const now = await cards(page);
    const added = now.filter((c) => c.isNew && c.kind !== 'stack').map((c) => c.card).sort();
    assert.deepEqual(added, [...Array.from({ length: 9 }, (_, i) => `NEW${i + 1}X`), 'TILL', 'TILL/playtest', 'proposals/shoplist/third.md'].sort());
    const { boxes: at } = await areas(page);
    const lies = (id, group) => Object.entries(at).some(([k, b]) => k.replace(/\+\d+$/, '') === group && inside(now.find((c) => c.card === id), b));
    for (let i = 1; i <= 9; i++) assert.ok(lies(`NEW${i}X`, i < 8 ? 'what//lists' : 'what//sharing'), `NEW${i}X lies in its group`);
    assert.ok(lies('TILL', 'what/modules') && lies('TILL/playtest', 'know/playtest') && lies('proposals/shoplist/third.md', 'way/proposals'));
    for (const [id, b] of Object.entries(boxes)) assert.deepEqual([at[id].x, at[id].y], [b.x, b.y], `the box ${id} stays`);

    // Choosing one takes the mark off it, and only off it.
    await page.locator('.card[data-card=NEW1X]').focus();
    await page.keyboard.press('Space');
    assert.ok(!(await card(page, 'NEW1X')).isNew && (await card(page, 'NEW2X')).isNew);
    await saved(page);
    await done(page);
    page = await openBoard(again, '?product=shoplist');
    assert.ok(!(await card(page, 'NEW1X')).isNew && (await card(page, 'NEW2X')).isNew, 'it is known the next time as well');
    assert.deepEqual(await places(page), after, 'and nothing has moved');
    await done(page);
  } finally { await again.close(); }
});

test('Site.Canvas.Stays: a card that comes while the board is open is kept where it was put, one after another [PSCANVAS-R15, PSCANVAS-R16]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await page.keyboard.press('Shift+Digit1');
  await saved(page);
  for (const n of [203, 201, 202]) {
    fs.writeFileSync(path.join(site.root, `questions/shoplist/high/q${n}-more.md`), questionFile(n, `One more that matters, ${n}?`, { impact: 'high' }));
    await page.waitForSelector(`.card[data-card="shoplist/Q${n}"]`);
    await until(() => readBoardFile(site.root, 'products/shoplist').nodes.some((x) => x.ref === `shoplist/Q${n}`), Boolean, `the board's file holds the place of ${n}`);
  }
  await saved(page);
  const signs = await page.evaluate(() => [...document.querySelectorAll('.card .new')].map((e) => e.closest('.card').getBoundingClientRect().bottom - e.getBoundingClientRect().bottom));
  assert.ok(signs.length === 3 && signs.every((left) => left > 1), `the sign that a card is new lies whole on it: ${signs}`);
  const at = await places(page);
  await done(page);
  const again = await openBoard(site, '?product=shoplist');
  assert.deepEqual(await places(again), at);
  await done(again);
});

test('Site.Canvas.Stays: a frame is laid out afresh only when asked, and no other with it [PSCANVAS-R17]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await page.keyboard.press('Shift+Digit1');
  const first = await places(page);
  for (const [id, dx, dy] of [['SL03X', 30, 620], ['SL01X', 500, 300], ['SP1X', 10, 400]]) {
    const from = await pointOn(page, id);
    await drag(page, from, { x: from.x + dx, y: from.y + dy });
  }
  const moved = await places(page);
  for (const id of ['SL03X', 'SL01X', 'SP1X']) assert.notDeepEqual(moved[id], first[id]);
  await page.click('text=Tidy…');
  assert.deepEqual(await places(page), moved, 'asking which frame moves nothing');
  await page.click('dialog button[data-frame=what]');
  const tidied = await places(page);
  const features = Object.keys(first).filter((id) => /^SL\d\dX$/.test(id));
  const { frames, boxes } = await areas(page);
  for (const id of features) assert.ok(inside(await card(page, id), frames.what), `${id} is back in its frame`);
  assert.ok(inside(await card(page, 'SL03X'), boxes['what//lists']) && inside(await card(page, 'SL01X'), boxes['what//sharing']));
  assert.deepEqual(covering(await cards(page)), []);
  for (const id of Object.keys(first)) if (!features.includes(id) && !['SHELF', 'FEEDX'].includes(id)) assert.deepEqual(tidied[id], moved[id], `${id} is in another frame, and stays`);
  await page.keyboard.press('Control+KeyZ');
  assert.deepEqual(await places(page), moved, 'and undo puts them back');
  await done(page);
});

test('Site.Canvas.Stays: a frame laid out afresh keeps every arrow and every field there was, on its cards and around them [PSCANVAS-R17, PSCANVAS-R23]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await saved(page);
  await done(page);
  // An agent has drawn on the board since: arrows between cards, one of them taken out of a stack, and fields of its own.
  const drawn = readBoardFile(site.root, 'products/shoplist');
  const node = (id) => drawn.nodes.find((n) => n.id === id);
  const at = node('site:way');
  Object.assign(node('SL03X'), { color: '4', mine: { why: ['kept'] } });
  Object.assign(node('site:what//lists'), { color: '2' });
  drawn.nodes.push(
    { id: 'low-one', type: 'file', file: 'questions/shoplist/low/q090-about-90.md', ref: 'shoplist/Q90', x: at.x + 40, y: at.y + at.height - 240, width: 280, height: 200 },
    { id: 'low-two', type: 'file', file: 'questions/shoplist/low/q091-about-91.md', ref: 'shoplist/Q91', x: at.x + 340, y: at.y + at.height - 240, width: 280, height: 200, color: '5' },
    { id: 'low-three', type: 'file', file: 'questions/shoplist/low/q092-about-92.md', ref: 'shoplist/Q92', x: at.x + 640, y: at.y + at.height - 240, width: 280, height: 200 },
    { id: 'past', type: 'file', file: 'questions/shoplist/low/q999-gone.md', ref: 'shoplist/Q999', x: at.x + 940, y: at.y + at.height - 240, width: 280, height: 200 },
  );
  drawn.edges.push(
    { id: 'e1', fromNode: 'SL03X', toNode: 'low-one', label: 'waits for', color: '1' }, { id: 'e2', fromNode: 'SL01X', toNode: 'SL03X', toEnd: 'none' },
    { id: 'e3', fromNode: 'past', toNode: 'shoplist/Q1' }, { id: 'e4', fromNode: 'site:way/low', toNode: 'site:what' },
  );
  fs.writeFileSync(boardFile(site.root, 'products/shoplist'), JSON.stringify(drawn));
  const again = await openBoard(site, '?product=shoplist');
  for (const frame of ['what', 'way']) {
    await again.click('text=Tidy…');
    await again.click(`dialog button[data-frame=${frame}]`);
  }
  assert.deepEqual(covering(await cards(again)), []);
  const { boxes } = await areas(again);
  assert.ok(inside(await card(again, 'shoplist/Q90'), boxes['way/low']) && inside(await card(again, 'stack:way/low'), boxes['way/low']), 'a card an arrow ends at lies beside its stack');
  assert.match((await card(again, 'stack:way/low')).text, /78 cards/, 'and one with nothing on it goes back in');
  assert.equal((await cards(again)).filter((c) => c.isNew).length, 0, 'nothing is new for having been laid out afresh');
  await saved(again);
  await done(again);
  const now = readBoardFile(site.root, 'products/shoplist');
  assert.deepEqual(now.edges, drawn.edges, 'every arrow is as it was');
  for (const e of now.edges) for (const end of [e.fromNode, e.toNode]) assert.ok(now.nodes.some((n) => n.id === end), `${end}, where ${e.id} ends, is there`);
  const kept = ({ x, y, width, height, ...rest }) => rest;
  for (const id of ['SL03X', 'SL01X', 'low-one', 'low-two', 'past']) assert.deepEqual(kept(now.nodes.find((n) => n.id === id)), kept(node(id)), `${id} holds what it held`);
  assert.equal(now.nodes.find((n) => n.id === 'site:what//lists').color, '2');
  assert.ok(!now.nodes.some((n) => n.id === 'low-three'));
});

test('Site.Canvas.Stays: a frame laid out afresh again and again stays as it is, however far out a card of it lay [PSCANVAS-R17]', async () => {
  const site = await studio();
  const first = await openBoard(site, '?product=shoplist');
  await saved(first);
  await done(first);
  const board = readBoardFile(site.root, 'products/shoplist');
  /** How large a board is seen whole on the screen, by its frames. */
  const seen = (list) => Math.min(1640 / (Math.max(...list.map((f) => f.x + f.w)) - Math.min(...list.map((f) => f.x))), 750 / Math.max(...list.map((f) => f.h)));
  const before = seen(board.nodes.filter((n) => /^site:\w+$/.test(n.id)).map((n) => ({ x: n.x, w: n.width, h: n.height })));
  board.nodes.find((n) => n.ref === 'shoplist/Q1').y += 4000;
  board.nodes.find((n) => n.ref === 'SL01X').y += 4000;
  fs.writeFileSync(boardFile(site.root, 'products/shoplist'), JSON.stringify(board));
  const page = await openBoard(site, '?product=shoplist');
  let last = null;
  for (const frame of ['way', 'way', 'way', 'what', 'what', 'what', 'way', 'what', 'way']) {
    await page.click('text=Tidy…');
    await page.click(`dialog button[data-frame=${frame}]`);
    await saved(page);
    const now = (await areas(page)).frames;
    if (last?.id === frame) assert.deepEqual(now[frame], last.at, `${frame} is laid out as it was the time before`);
    last = { id: frame, at: now[frame] };
    // A card that lay far out makes a frame no larger: the board is seen as large as when it was first laid out.
    assert.ok(seen(Object.values(now)) >= before * 0.97, `the board is seen at ${seen(Object.values(now))}, and was at ${before}`);
    for (const other of Object.keys(now)) for (const o of Object.keys(now)) if (o < other) assert.ok(!cover(now[o], now[other]), `${o} lies beside ${other}`);
  }
  await done(page);
});

test('Site.Canvas.Stays: a frame laid out afresh still says what in its stacks is new [PSCANVAS-R16, PSCANVAS-R17]', async () => {
  const site = await studio();
  const first = await openBoard(site, '?product=shoplist');
  await saved(first);
  await done(first);
  fs.writeFileSync(path.join(site.root, 'questions/shoplist/low/q202-more.md'), questionFile(202, 'One more that came since?', { impact: 'low' }));
  const page = await openBoard(site, '?product=shoplist');
  await until(async () => (await card(page, 'stack:way/low')).text, (t) => /1 new/.test(t), 'the stack says that it has a new card');
  await page.click('text=Tidy…');
  await page.click('dialog button[data-frame=way]');
  await saved(page);
  assert.match((await card(page, 'stack:way/low')).text, /1 new/);
  await done(page);
});

test('Site.Canvas.Stays: a board whose groups grow and grow again has no card over another [PSCANVAS-R16]', async () => {
  const site = await studio();
  const write = writer(site.root);
  const page = await openBoard(site, '?product=shoplist');
  await saved(page);
  let n = 0;
  let before = await places(page);
  for (const [section, many] of [['lists', 17], ['shop', 9], ['pantry', 14], ['sharing', 30]]) {
    for (let i = 0; i < many; i++) { n += 1; write(`products/shoplist/${section === 'pantry' ? 'pantry/' : ''}more-${n}.md`, feature(`M${n}X`, `More ${n}`, section === 'pantry' ? undefined : section, i % 4 ? {} : { proof: [{ id: `M${n}X-P1`, subject: 'screen:x', show: `More ${n}` }] })); }
    await until(() => card(page, `M${n}X`), Boolean, 'the last of them is there');
    const now = await cards(page);
    assert.deepEqual(covering(now), [], `none covers another after ${n} more`);
    const after = await places(page);
    for (const [id, r] of Object.entries(before)) assert.deepEqual(after[id], r, `${id} stays`);
    const { frames } = await areas(page);
    assert.deepEqual(covering(Object.entries(frames).map(([key, f]) => ({ key, ...f }))), [], 'nor a frame another');
    for (const c of now) assert.ok(Object.values(frames).some((f) => inside(c, f)), `${c.key} is in a frame`);
    before = after;
  }
  await done(page);
});

test('Site.Canvas.Stays: a file laid out by hand is kept as it is, and only what it lacks is added [PSCANVAS-R15]', async () => {
  const site = await studio();
  fs.mkdirSync(path.join(site.root, 'boards/products'), { recursive: true });
  // An agent has given two cards a place, one by its path alone, and nothing else.
  fs.writeFileSync(boardFile(site.root, 'products/bell'), JSON.stringify({ nodes: [
    { id: 'a', type: 'file', file: 'products/bell/ring-1.md', x: -900, y: 40, width: 500, height: 300 },
    { id: 'b', type: 'file', file: 'products/bell/moved-long-ago.md', ref: 'BELL2', x: 300, y: 2000, width: 320, height: 280 },
  ], edges: [] }));
  const page = await openBoard(site, '?product=bell');
  assert.deepEqual([(await card(page, 'BELL1')).x, (await card(page, 'BELL1')).w, (await card(page, 'BELL2')).y], [-900, 500, 2000]);
  assert.deepEqual(covering(await cards(page)), []);
  assert.equal((await cards(page)).filter((c) => c.card === 'BELL3').length, 1);
  await saved(page);
  const ids = readBoardFile(site.root, 'products/bell').nodes.map((n) => n.id);
  assert.ok(ids.includes('a') && ids.includes('b') && ids.includes('BELL3'));
  await press(page, 'a');
  await done(page);
});
