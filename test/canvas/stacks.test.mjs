// A long group is one card, which opens over the board and moves nothing; and with a whole board in view, every name on
// it is large enough to read and covers no other.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { questionFile } from './studio.mjs';
import { areas, card, cards, cover, covering, done, drag, inside, openBoard, pointOn, saved, studio, until } from './browser.mjs';

const places = (list) => Object.fromEntries(list.filter((c) => !c.over).map((c) => [c.key, [c.x, c.y, c.w, c.h]]));
const stacks = async (page) => Object.fromEntries((await cards(page)).filter((c) => c.kind === 'stack').map((c) => [c.key.replace('stack:', ''), c.text]));

test('Site.Canvas.Stacks: a group of more than 12 is one card with its name and counts, and opening it moves nothing [PSCANVAS-R34]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  // Groups of 15 and 16 features, 12 runs and 12 high questions are laid out; 13 proposed checks are a stack.
  const found = await stacks(page);
  assert.deepEqual(Object.keys(found).sort(), ['know/picture', 'know/review', 'know/unit test', 'way/checks', 'way/items', 'way/low', 'way/medium']);
  assert.equal(found['way/checks'], 'stack. Proposed checks. 13 cards. 13 wait for you');
  assert.equal(found['way/low'], 'stack. Low questions. 80 cards. 80 wait for you');
  assert.equal(found['way/items'], 'stack. Other open items. 15 cards');
  assert.equal(found['know/picture'], 'stack. Pictures. 19 pass, 1 fail. 20 cards');
  const { boxes } = await areas(page);
  assert.equal((await cards(page)).filter((c) => inside(c, boxes['way/high'])).length, 12);

  const before = places(await cards(page));
  assert.deepEqual(covering(await cards(page)), [], 'no card covers another');
  for (const key of ['stack:way/low', 'stack:know/unit test']) {
    const was = await card(page, key);
    await page.dblclick(`.card[data-key="${key}"]`);
    await page.waitForSelector('#sheet');
    const open = (await cards(page)).filter((c) => c.over);
    assert.equal(open.length, Number(/(\d+) cards/.exec(was.text)[1]));
    assert.deepEqual(covering(open), [], 'no card in an open stack covers another');
    assert.deepEqual(places(await cards(page)), before, 'opening a stack moves no card');
    // The weightiest comes first: a check that fails, before those that pass.
    if (key.includes('unit test')) assert.match(open[0].text, /1 fail/);
    await page.click('#sheet >> text=Close');
    await page.waitForSelector('#sheet', { state: 'detached' });
    assert.deepEqual(places(await cards(page)), before, 'closing a stack moves no card');
  }
  await done(page);
});

test('Site.Canvas.Stacks: a card with a place of its own stays out of the stack, and only the others are counted [PSCANVAS-R34]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  /** Takes the first card out of a stack, to a bare place of the board. */
  const takeOut = async (key) => {
    await page.dblclick(`.card[data-key="${key}"]`);
    await page.waitForSelector('#sheet');
    const first = (await cards(page)).find((c) => c.over);
    const from = await pointOn(page, first.key);
    const sheet = await page.locator('#sheet').boundingBox();
    await drag(page, from, { x: Math.max(5, sheet.x - 60), y: Math.min(sheet.y + sheet.height + 60, 900) });
    await until(() => card(page, first.card), (c) => c && !c.over, 'the card is on the board');
    await page.keyboard.press('Escape');
    if (await page.locator('#sheet').count()) await page.keyboard.press('Escape');
    await page.waitForSelector('#sheet', { state: 'detached' });
    return first.card;
  };
  const low = await takeOut('stack:way/low');
  assert.match((await stacks(page))['way/low'], /79 cards/);
  const out = await card(page, low);
  // One of 13 taken out leaves 12, which are laid out in their group.
  const check = await takeOut('stack:way/checks');
  const now = await stacks(page);
  assert.ok(!now['way/checks'], 'twelve are no stack');
  const checks = (await cards(page)).filter((c) => /^shoplist\/Q1(4[6-9]|5[0-8])$/.test(c.card));
  assert.equal(checks.length, 13);
  assert.deepEqual(covering((await cards(page)).filter((c) => ![low, check].includes(c.card))), [], 'none covers another');
  await saved(page);

  // The group of 12 high questions grows to 13, and that of the low ones by one: what has a place keeps it.
  const before = places(await cards(page));
  fs.writeFileSync(path.join(site.root, 'questions/shoplist/high/q201-more.md'), questionFile(201, 'One more that matters?', { impact: 'high' }));
  fs.writeFileSync(path.join(site.root, 'questions/shoplist/low/q202-more.md'), questionFile(202, 'One more that does not?', { impact: 'low' }));
  const added = await until(() => card(page, 'shoplist/Q201'), Boolean, 'the new question is on the board');
  assert.ok(added.isNew);
  assert.match((await stacks(page))['way/low'], /80 cards/);
  const after = places(await cards(page));
  for (const [k, r] of Object.entries(before)) assert.deepEqual(after[k], r, `${k} keeps its place`);
  assert.deepEqual([out.x, out.y], [(await card(page, low)).x, (await card(page, low)).y]);
  assert.ok(!(await stacks(page))['way/high'], 'a group whose cards have places is no stack when it grows');
  await done(page);
});

/** Every name on the board as it is drawn: its words, its height in letters on the screen, and the lines it takes. */
const names = (page) => page.evaluate(() => {
  const k = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform).a;
  return [...document.querySelectorAll('.frame > b, .box > b, .card.stack h3')].map((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const parts = [e, ...e.children];
    return {
      what: e.closest('.stack') ? 'stack' : e.closest('.box') ? 'group' : 'frame', text: e.textContent,
      px: Math.min(...parts.map((x) => parseFloat(getComputedStyle(x).fontSize) * k)),
      cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1,
      lines: [...range.getClientRects()].filter((r) => r.width && r.height).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
    };
  });
});

test('Site.Canvas.Readable: with a whole board in view at 1920 by 1080, every name is 12 px or more and covers nothing [PSCANVAS-R7]', async () => {
  const site = await studio();
  for (const product of ['shoplist', 'bell', 'lamp', 'studio']) {
    const page = await openBoard(site, `?product=${product}`);
    await page.keyboard.press('Shift+Digit1');
    await page.waitForTimeout(100);
    const all = await names(page);
    assert.ok(all.length >= (product === 'shoplist' ? 5 + 20 + 7 : 5), `${product}: ${all.length} names`);
    for (const n of all) {
      assert.ok(n.px >= 12, `${product}: ${n.text} is ${n.px.toFixed(1)} px`);
      assert.ok(!n.cut, `${product}: ${n.text} is not cut off`);
      for (const r of n.lines) assert.ok(r.x >= 0 && r.y >= 56 && r.x + r.w <= 1920 && r.y + r.h <= 1080, `${product}: ${n.text} is in view`);
    }
    const pairs = all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.lines.some((x) => b.lines.some((y) => cover(x, y, 0.5)))).map((b) => `${a.text} and ${b.text}`));
    assert.deepEqual(pairs, [], `${product}: no name covers another`);
    const faces = await page.evaluate(() => [...document.querySelectorAll('.card')].map((e) => { const r = e.getBoundingClientRect(); return { key: e.dataset.key, x: r.x, y: r.y, w: r.width, h: r.height }; }));
    const under = all.filter((n) => n.what !== 'stack').flatMap((n) => faces.filter((f) => n.lines.some((l) => cover(l, f, 0.5))).map((f) => `${n.text} and ${f.key}`));
    assert.deepEqual(under, [], `${product}: no name lies over a card`);
    await done(page);
  }
});
