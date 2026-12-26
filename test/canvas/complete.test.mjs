// Everything the pages hold is on its board, once, where the design of the canvas says it lies. What is expected is
// written here from how the test studio is made (studio.mjs), and not read with the canvas's own reader.

import assert from 'node:assert/strict';
import test from 'node:test';
import { FEATURES } from './studio.mjs';
import { areas, cards, done, inside, openBoard, saved, statesNow, studio } from './browser.mjs';

const two = (i) => String(i).padStart(2, '0');
const key = (i) => `SL${two(i)}X`;
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const features = range(1, FEATURES);
const inSection = (n) => features.filter((i) => i <= 46 && i % 3 === n).map(key);
const questions = (from, to) => range(from, to).map((n) => `shoplist/Q${n}`);
const items = (page, ...n) => n.map((x) => `item:${page}#${x}`);

const SHOPLIST = {
  'who/people': ['people/planner.md', 'people/shopper.md'],
  'what//lists': inSection(0), 'what//sharing': inSection(1), 'what//shop': inSection(2),
  'what/pantry/': range(47, 50).map(key), 'what/modules': ['SHELF'], 'what/capabilities': ['FEEDX'],
  'hear/strategy': ['SP1X', 'SP2X', 'SP3X', 'brand/shoplist.md'],
  'know/picture': range(1, 20).map((i) => `${key(i)}-P1`),
  'know/autoplay': range(1, 12).map((i) => `${key(i)}-A1`),
  'know/unit test': [...features.map((i) => `${key(i)}/unit test`), 'SHELF/unit test'],
  'know/review': range(21, 50).map((i) => `${key(i)}/review`),
  'know/playtest': [10, 20, 30, 40, 50].map((i) => `${key(i)}/playtest`),
  'know/metric': ['SP1X/metric', 'SP2X/metric', 'SP3X/metric'], 'know/customer': ['FEEDX/customer'],
  'way/proposals': ['proposals/shoplist/no-signal.md', 'proposals/shoplist/two-lists.md'],
  'way/critical': questions(1, 3), 'way/high': questions(4, 15), 'way/medium': questions(16, 65), 'way/low': questions(66, 145), 'way/checks': questions(146, 158),
  'way/open': items('products/shoplist/README.md', 1), 'way/pantry/open': items('products/shoplist/pantry/README.md', 1),
  'way/answered': questions(159, 160), 'way/items': items('products/shoplist/README.md', ...range(2, 16)),
  'way/research': ['research/shoplist/how-people-walk.md', 'research/shoplist/on-its-own.md'],
  'way/mockups': ['mockups/shoplist/first-screen.html', 'mockups/shoplist/on-its-own.png'],
};
const BELL = {
  'what//': ['BELL1', 'BELL2', 'BELL3'], 'know/unit test': ['BELL1/unit test', 'BELL2/unit test', 'BELL3/unit test'],
  'way/open': items('products/bell/README.md', 1, 2, 3), 'way/items': items('products/bell/README.md', 4, 5),
};
const NOTHING = {};
const THE_STUDIO = {
  'who/people': ['people/visitor.md'], 'what/capabilities': ['WARMX'], 'hear/strategy': ['HOUSE', 'brand/house.md'], 'know/review': ['HOUSE/review', 'WARMX/review'],
  'way/high': ['studio/Q1'], 'way/open': items('notes/README.md', 1),
};
const TITLES = { who: 'Who it is for', what: 'What it does', hear: 'How people hear of it', know: 'How we know', way: 'On the way' };

/** What lies in each group: by where each card is drawn, and by what each stack holds when it is opened. */
async function laidOut(page) {
  const { frames, boxes } = await areas(page);
  const plain = { who: 'who/people', what: 'what//', hear: 'hear/strategy' };
  const found = {};
  const put = (c, ids) => {
    const group = Object.keys(boxes).find((id) => inside(c, boxes[id]));
    const frame = Object.keys(frames).find((id) => inside(c, frames[id]));
    assert.ok(frame, `${c.key} is in a frame`);
    assert.ok(!group || group.startsWith(`${frame}/`), `the group of ${c.key} is in its frame`);
    (found[group ?? plain[frame] ?? frame] ??= []).push(...ids);
  };
  const all = await cards(page);
  for (const c of all) if (c.kind !== 'stack') put(c, [c.card]);
  for (const s of all.filter((c) => c.kind === 'stack')) {
    await page.locator(`.card[data-key="${s.key}"]`).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#sheet');
    put(s, (await cards(page)).filter((c) => c.over).map((c) => c.card));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#sheet', { state: 'detached' });
  }
  return { found, frames };
}

test('Site.Canvas.Complete: everything the pages hold is on its product\'s board once, in its frame and group [PSCANVAS-R1]', async () => {
  const site = await studio();
  for (const [product, expected] of Object.entries({ shoplist: SHOPLIST, bell: BELL, lamp: NOTHING, studio: THE_STUDIO })) {
    const page = await openBoard(site, `?product=${product}`);
    const { found, frames } = await laidOut(page);
    assert.deepEqual(Object.fromEntries(Object.entries(frames).map(([id, f]) => [id, f.title])), TITLES, `${product}: the five frames`);
    assert.deepEqual(Object.keys(found).sort(), Object.keys(expected).sort(), `${product}: the groups`);
    for (const group of Object.keys(expected)) assert.deepEqual([...found[group]].sort(), [...expected[group]].sort(), `${product}: ${group}`);
    for (const id of Object.keys(TITLES)) assert.equal(frames[id].says, Object.keys(expected).some((g) => g.startsWith(`${id}/`)) ? '' : 'Nothing here.', `${product}: an empty frame says so, and ${id} is right`);
    await saved(page);
    await done(page);
  }
});

test('Site.Canvas.Complete: the studio\'s board has a card for every product, in its group, that opens its board [PSCANVAS-R2]', async () => {
  const site = await studio();
  const page = await openBoard(site);
  const { frames } = await areas(page);
  const all = await cards(page);
  const at = (c) => Object.values(frames).find((f) => inside(c, f)).title;
  assert.deepEqual(all.map((c) => [at(c), c.key]).sort(), [['Apps', 'product:shoplist'], ['Everything else', 'product:studio'], ['Tools for the home', 'product:bell'], ['Tools for the home', 'product:lamp']]);

  // The counts on a product's card are those of its pages, its strategy among them, and of what waits.
  const states = await statesNow(site.root);
  const count = (...dirs) => { const n = {}; for (const [file, list] of states) if (dirs.some((d) => file.startsWith(d))) for (const s of list) n[s.state] = (n[s.state] ?? 0) + 1; return n; };
  const said = (c) => { const line = c.text.split('. ').find((x) => /\d+ (pass|fail|not run|no check)/.test(x)) ?? ''; return Object.fromEntries(line.split(', ').filter(Boolean).map((x) => { const [, n, s] = /^(\d+) (.+)$/.exec(x); return [s, Number(n)]; })); };
  const of = (id) => all.find((c) => c.key === `product:${id}`);
  assert.deepEqual(said(of('shoplist')), count('products/shoplist/', 'strategy/shoplist/', 'capabilities/feed-a-home'));
  assert.deepEqual(said(of('bell')), count('products/bell/'));
  assert.deepEqual(said(of('studio')), count('strategy/house/', 'capabilities/keep-warm'));
  assert.match(of('shoplist').text, /162 wait for you/);
  assert.match(of('bell').text, /3 wait for you/);
  assert.match(of('studio').text, /2 wait for you/);
  assert.doesNotMatch(of('lamp').text, /wait/);

  for (const [id, title] of [['bell', 'Door bell'], ['studio', 'The studio']]) {
    await page.dblclick(`.card[data-key="product:${id}"]`);
    await page.waitForSelector('.frame[data-frame=way]');
    assert.equal(await page.textContent('h1'), title);
    await page.click('text=All boards');
    await page.waitForSelector('html[data-ready=all]');
  }
  await done(page);
});
