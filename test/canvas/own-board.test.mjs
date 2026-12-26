// A board of one's own: made, named, filled, copied, undone, opened again and deleted, and as it was left at every step.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { deleteBoard, listBoards, nameProblem, readBoard, renameBoard, writeBoard } from '../../src/docs/boards.mjs';
import { newFolder } from './studio.mjs';
import { areas, boardFile, card, cards, covering, done, drag, inside, openBoard, pointOn, press, readBoardFile, saved, studio, until } from './browser.mjs';

const ready = (page) => page.waitForSelector('html[data-ready=all]');
const click = (page, words) => page.click(`#tools >> text="${words}"`);
/** What is on the board as it is seen: every card, note, frame and arrow, with its place. */
const seen = (page) => page.evaluate(() => ({
  items: [...document.querySelectorAll('.card, .frame.own')].map((e) => [e.dataset.key, e.dataset.kind, e.dataset.card ?? null, e.style.left, e.style.top, e.style.width, e.style.height, e.querySelector('textarea')?.value ?? e.querySelector(':scope > b')?.textContent ?? null]).sort(),
  arrows: [...document.querySelectorAll('g.hand')].map((g) => [g.dataset.edge, g.getAttribute('aria-label')]).sort(),
}));
async function newBoard(site, name) {
  const page = await openBoard(site);
  await page.click('#new-board');
  await page.fill('dialog input', name);
  await Promise.all([page.waitForURL(/board=/), page.click('#yes')]);
  await ready(page);
  return page;
}
async function add(page, words, wanted) {
  await click(page, 'Add a card');
  await page.fill('#adding input', words);
  await page.click(`#adding [data-id="${wanted}"]`);
  return until(() => card(page, wanted), Boolean, `${wanted} is on the board`);
}

test('Site.Canvas.OwnBoard: a board is made and filled, every change is undone and done again, and it opens as it was left [PSCANVAS-R18, PSCANVAS-R19, PSCANVAS-R20, PSCANVAS-R21]', async () => {
  const site = await studio();
  const page = await newBoard(site, 'Næsta vika');
  assert.equal(await page.textContent('h1'), 'Næsta vika');
  const steps = [await seen(page)];
  assert.deepEqual(steps[0], { items: [], arrows: [] });
  const step = async () => { steps.push(await seen(page)); assert.notDeepEqual(steps.at(-1), steps.at(-2)); };

  // Cards of two products, a single requirement, a question, a person and a check, found by id or by title.
  for (const [words, id] of [['SL07X', 'SL07X'], ['Ring 2', 'BELL2'], ['SL10X-R5', 'SL10X-R5'], ['Q33', 'shoplist/Q33'], ['weekly planner', 'people/planner.md'], ['SP2X/metric', 'SP2X/metric'], ['Two lists at once', 'proposals/shoplist/two-lists.md']]) { await add(page, words, id); await step(); }
  assert.deepEqual(covering(await cards(page)), []);
  assert.match((await card(page, 'SL07X')).text, /1 fail/, 'it is the card itself, with its states');
  assert.match((await card(page, 'SL10X-R5')).text, /requirement SL10X-R5\. Line 10 does thing 2/);
  // An open item has no reference, so it is not offered.
  await click(page, 'Add a card');
  await page.fill('#adding input', 'a line that everybody forgot');
  assert.match(await page.textContent('#adding .found'), /Nothing has that name/);
  await page.keyboard.press('Escape');

  await click(page, 'Add a note');
  await page.keyboard.type('Ask the shop first');
  await page.keyboard.press('Escape');
  await step();
  steps.splice(-1, 0, await page.evaluate(() => null)); // making a note and writing in it are two steps
  const note = (await cards(page)).find((c) => c.kind === 'note').key;
  await click(page, 'Arrow to…');
  await press(page, 'SL07X');
  steps.push(null);
  await page.fill('#name', 'before');
  await page.keyboard.press('Enter');
  await step();
  assert.match((await seen(page)).arrows[0][1], /arrow from Ask the shop first to Number 7, .*: before/);

  await click(page, 'Add a picture');
  await page.click('#adding [data-id="mockups/shoplist/on-its-own.png"]');
  await step();
  await until(() => page.evaluate(() => document.querySelector('.card.mockup img')?.naturalWidth), (w) => w > 0, 'the picture is shown');

  // A frame carries what is in it, and nothing else.
  await click(page, 'Add a frame');
  steps.push(null);
  await page.fill('#name', 'First');
  await page.keyboard.press('Enter');
  await step();
  const frame = await page.evaluate(() => document.querySelector('.frame.own').dataset.key);
  await page.keyboard.press('Shift+Digit1');
  const frameAt = async () => page.evaluate((k) => { const e = document.querySelector(`[data-key="${k}"]`); return { x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) }; }, frame);
  const f = await frameAt();
  const box = await page.locator('.frame.own').boundingBox();
  await page.waitForTimeout(100);
  for (const id of ['SL07X', 'BELL2']) {
    const n = id === 'SL07X' ? 0.27 : 0.74;
    await drag(page, await pointOn(page, id), { x: box.x + box.width * n, y: box.y + box.height * 0.5 });
    await step();
  }
  const inFrame = (await cards(page)).filter((c) => inside(c, f)).map((c) => c.key);
  assert.ok(inFrame.includes('SL07X') || inFrame.length >= 2);
  const before = await cards(page);
  const corner = await page.evaluate((k) => { const r = document.querySelector(`[data-key="${k}"]`).getBoundingClientRect(); for (let x = r.x + 4; x < r.right; x += 6) for (let y = r.y + 4; y < r.bottom; y += 6) if (document.elementFromPoint(x, y)?.dataset.key === k) return { x, y }; return null; }, frame);
  await drag(page, corner, { x: corner.x + 130, y: corner.y + 90 });
  await step();
  const [to, after] = [await frameAt(), await cards(page)];
  assert.ok(to.x > f.x && to.y > f.y);
  for (const c of before) {
    const now = after.find((x) => x.key === c.key);
    const carried = inFrame.includes(c.key);
    assert.deepEqual([now.x - c.x, now.y - c.y], carried ? [to.x - f.x, to.y - f.y] : [0, 0], `${c.key} ${carried ? 'goes with the frame' : 'stays'}`);
  }
  await press(page, note);
  await page.click('#tools >> text="Remove"');
  await step();
  assert.equal((await seen(page)).arrows.length, 0, 'an arrow goes with what it is tied to');

  // All the way back to when it was opened, and forward again, one step at a time.
  for (let i = steps.length - 2; i >= 0; i--) { await page.keyboard.press('Control+KeyZ'); if (steps[i]) assert.deepEqual(await seen(page), steps[i], `undone to step ${i}`); }
  assert.ok(await page.isDisabled('#undo'));
  for (let i = 1; i < steps.length; i++) { await page.keyboard.press('Control+Shift+KeyZ'); if (steps[i]) assert.deepEqual(await seen(page), steps[i], `done again to step ${i}`); }
  assert.ok(await page.isDisabled('#redo'));
  await saved(page);
  await page.reload();
  await ready(page);
  assert.deepEqual(await seen(page), steps.at(-1), 'opened again, it is as it was left');
  await done(page);
});

test('Site.Canvas.OwnBoard: two moves of one card with a pause between them are two steps to undo [PSCANVAS-R21]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=bell');
  const x = async () => (await card(page, 'BELL1')).x;
  const first = await x();
  await press(page, 'BELL1');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1700);
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
  assert.equal(await x(), first + 100);
  await page.keyboard.press('Control+KeyZ');
  assert.equal(await x(), first + 60, 'the second is undone, and the first is not');
  await page.keyboard.press('Control+KeyZ');
  assert.equal(await x(), first);
  await done(page);
});

test('Site.Canvas.OwnBoard: a copy of a product\'s board has its frames and cards where they lie, and is a board of its own [PSCANVAS-R18]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await drag(page, await pointOn(page, 'SL03X'), { x: 1010, y: 760 });
  await saved(page);
  const [was, frames] = [await cards(page), (await areas(page)).frames];
  await click(page, 'Copy to a board of my own');
  await page.fill('dialog input', 'A copy');
  await Promise.all([page.waitForURL(/board=A/), page.click('#yes')]);
  await ready(page);
  const now = await cards(page);
  for (const c of was) {
    if (c.kind === 'item' || c.key === 'stack:way/items') continue; // an open item has no name of its own to be found by
    const same = now.find((x) => (c.kind === 'stack' ? x.kind === 'stack' && x.text === c.text : x.card === c.card));
    assert.ok(same, `${c.key} is on the copy`);
    if (c.kind !== 'stack') assert.deepEqual([same.x, same.y, same.w, same.h], [c.x, c.y, c.w, c.h], `${c.key} lies where it did`);
  }
  const names = await page.evaluate(() => [...document.querySelectorAll('.frame.own > b')].map((b) => b.textContent));
  for (const f of Object.values(frames)) assert.ok(names.includes(f.title));
  // Changing the copy leaves the board it was made from alone.
  const original = fs.readFileSync(boardFile(site.root, 'products/shoplist'), 'utf8');
  await page.keyboard.press('Shift+Digit1');
  const key = now.find((c) => c.card === 'SL08X').key;
  const from = await pointOn(page, key);
  await drag(page, from, { x: from.x + 200, y: from.y + 200 });
  await saved(page);
  assert.equal(fs.readFileSync(boardFile(site.root, 'products/shoplist'), 'utf8'), original);
  await done(page);
});

test('Site.Canvas.OwnBoard: every board of one\'s own is listed by name, opened, renamed, and deleted only after asking [PSCANVAS-R39]', async () => {
  const site = await studio();
  for (const name of ['One', 'Two']) { const p = await newBoard(site, name); await add(p, 'SL01X', 'SL01X'); await saved(p); await done(p); }
  const page = await openBoard(site);
  const listed = async () => { const { frames } = await areas(page); assert.equal(frames.own.title, 'Your boards'); return (await cards(page)).filter((c) => inside(c, frames.own)).map((c) => c.key); };
  assert.deepEqual(await listed(), ['board:One', 'board:Two']);
  const files = () => fs.readdirSync(path.join(site.root, 'boards')).sort();

  await press(page, 'board:One');
  await click(page, 'Rename');
  await page.fill('dialog input', 'Two');
  await page.click('#yes');
  assert.match(await until(() => page.textContent('dialog .problem'), Boolean, 'it is refused'), /There is a board named Two already/);
  await page.fill('dialog input', 'a/b');
  await page.click('#yes');
  await until(() => page.textContent('dialog .problem'), (t) => /cannot hold any of/.test(t), 'a name that is no name is refused');
  assert.deepEqual(files(), ['One.canvas', 'Two.canvas']);
  const words = fs.readFileSync(boardFile(site.root, 'One'), 'utf8');
  await page.fill('dialog input', 'Þriðja borðið');
  await page.click('#yes');
  await until(listed, (l) => l.includes('board:Þriðja borðið') && !l.includes('board:One'), 'it has its new name');
  assert.equal(fs.readFileSync(boardFile(site.root, 'Þriðja borðið'), 'utf8'), words, 'and is the same board');

  await press(page, 'board:Two');
  await click(page, 'Delete');
  assert.match(await page.textContent('dialog'), /Delete Two\?/);
  await page.click('dialog >> text=Cancel');
  assert.deepEqual(files(), ['Two.canvas', 'Þriðja borðið.canvas'].sort(), 'not before a yes');
  await click(page, 'Delete');
  await page.click('#yes');
  await until(listed, (l) => l.length === 1, 'it is gone from the list');
  assert.deepEqual(files(), ['Þriðja borðið.canvas']);
  await page.dblclick('.card.board');
  await page.waitForURL(/board=/);
  await ready(page);
  assert.equal(await page.textContent('h1'), 'Þriðja borðið');
  assert.equal((await cards(page)).length, 1);
  await done(page);
});

test('Site.Canvas.OwnBoard: no board takes the place of another whose name differs only in its capitals or its accents [PSCANVAS-R39]', () => {
  const root = newFolder();
  const at = (name) => boardFile(root, name);
  const make = (name, id) => { fs.mkdirSync(path.join(root, 'boards'), { recursive: true }); fs.writeFileSync(at(name), JSON.stringify({ nodes: [], edges: [], id })); };
  const [composed, decomposed] = ['Café'.normalize('NFC'), 'Café'.normalize('NFD')];
  make(composed, 1);
  make('plan', 2);
  const has = (name) => JSON.parse(fs.readFileSync(at(name), 'utf8')).id;
  assert.throws(() => renameBoard(root, 'plan', decomposed, []), /already/);
  assert.throws(() => writeBoard(root, decomposed, { base: null, doc: { nodes: [], edges: [] } }, []), /already/);
  assert.throws(() => writeBoard(root, 'CAFÉ', { base: null, doc: { nodes: [], edges: [] } }, []), { status: 409 });
  assert.deepEqual([has(composed), has('plan')], [1, 2]);
  // Its own name in other letters is no other board.
  renameBoard(root, 'plan', 'Plan', []);
  assert.deepEqual(listBoards(root).map((b) => b.name), [composed, 'Plan']);
  // On a disk that tells the two apart they may both be there, and then neither takes the other's place.
  make('plan', 3);
  if (fs.readdirSync(path.join(root, 'boards')).length === 3) {
    assert.throws(() => renameBoard(root, 'plan', 'Plan', []), /already/);
    assert.deepEqual([has('plan'), has('Plan')], [3, 2]);
  }
  // One is deleted only as it was when the owner was asked: what somebody wrote since is not taken with it.
  const asked = readBoard(root, 'Plan', []).version;
  make('Plan', 9);
  assert.throws(() => deleteBoard(root, 'Plan', asked, []), { status: 409 });
  assert.equal(has('Plan'), 9);
  deleteBoard(root, 'Plan', readBoard(root, 'Plan', []).version, []);
  assert.ok(!fs.readdirSync(path.join(root, 'boards')).includes('Plan.canvas'));
  for (const name of ['COM¹', 'lpt²', 'CONIN$', 'conout$']) assert.ok(nameProblem(name), `${name} is no name for a file`);
  fs.rmSync(root, { recursive: true });
});

test('Site.Canvas.OwnBoard: a whole product is a card too, put there by hand or by an agent [PSCANVAS-R18]', async () => {
  const site = await studio();
  const page = await newBoard(site, 'Products');
  await add(page, 'Shopping list', 'product:shoplist');
  const mine = (await cards(page))[0];
  assert.match(mine.text, /^product\. Shopping list\. \d+ pass, 4 fail, .*162 wait for you$/);
  assert.equal(await page.textContent('#fails'), '4 failing');
  assert.equal(await page.textContent('#waits'), '162 wait for you');
  await saved(page);
  const doc = readBoardFile(site.root, 'Products');
  assert.deepEqual([doc.nodes[0].file, doc.nodes[0].ref], ['products/shoplist/README.md', undefined]);
  doc.nodes.push({ id: 'bell', type: 'file', file: 'products/bell/README.md', x: doc.nodes[0].x, y: doc.nodes[0].y + 400, width: 340, height: 240 });
  fs.writeFileSync(boardFile(site.root, 'Products'), JSON.stringify(doc));
  await until(() => card(page, 'bell'), (c) => c?.kind === 'product' && /Door bell/.test(c.text), "an agent's is one as well");
  // It is found by its name, and opens on its board.
  await page.keyboard.press('/');
  await page.fill('#find', 'door bell');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.querySelector('.card.sel')?.dataset.key), 'bell');
  await page.dblclick('.card[data-key="bell"]');
  await page.waitForURL(/product=bell/);
  await done(page);
});

test('Site.Canvas.OwnBoard: a note shows the day it was last changed [PSCANVAS-R33]', async () => {
  const site = await studio({
    make(root) {
      fs.mkdirSync(path.join(root, 'boards'));
      fs.writeFileSync(boardFile(root, 'Notes'), JSON.stringify({ nodes: [
        { id: 'old', type: 'text', text: 'An old thought', changed: '2025-11-03', x: 0, y: 0, width: 260, height: 160 },
        { id: 'none', type: 'text', text: 'With no day', x: 300, y: 0, width: 260, height: 160 },
      ], edges: [] }));
      fs.utimesSync(boardFile(root, 'Notes'), new Date('2025-12-24T12:00:00'), new Date('2025-12-24T12:00:00'));
    },
  });
  const page = await openBoard(site, '?board=Notes');
  const day = (key) => page.textContent(`.card[data-key=${key}] time`);
  assert.equal(await day('old'), 'changed 2025-11-03');
  assert.equal(await day('none'), 'not changed since 2025-12-24', "a note an agent gave no day shows its file's");
  // Moving it changes no thought in it; writing does.
  await press(page, 'old');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await day('old'), 'changed 2025-11-03');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Still true. ');
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(await day('old'), `changed ${today}`);
  await saved(page);
  assert.equal(readBoardFile(site.root, 'Notes').nodes[0].changed, today);
  await done(page);
});
