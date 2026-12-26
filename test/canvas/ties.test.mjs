// What a chosen card is tied to, read from what is written on the pages and in the files.

import assert from 'node:assert/strict';
import test from 'node:test';
import { FEATURES, SECRETS } from './studio.mjs';
import { card, cards, done, near, openBoard, press, settle, studio } from './browser.mjs';

const all = Array.from({ length: FEATURES }, (_, i) => i + 1);
const key = (i) => `SL${String(i).padStart(2, '0')}X`;

/** Every arrow drawn: ["from -how-> to"], by the cards at its ends. */
const ties = (page) => page.evaluate(() => {
  const id = (k) => { const e = document.querySelector(`.card[data-key="${CSS.escape(k)}"]`); return e.dataset.card ?? e.dataset.key; };
  return [...document.querySelectorAll('g.words')].map((g) => { const [how, n] = g.querySelector('text').textContent.split(' · '); return `${id(g.dataset.from)} -${how}${n ? ` ${n}` : ''}-> ${id(g.dataset.to)}`; }).sort();
});

test('Site.Canvas.Ties: a chosen card has an arrow to all it is tied to, labelled with how, and none is drawn otherwise [PSCANVAS-R12, PSCANVAS-R47]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  assert.deepEqual(await ties(page), []);
  const EXPECTED = {
    SL01X: ['SL01X -proved by-> SL01X-A1', 'SL01X -proved by-> stack:know/picture', 'SL01X -proved by-> stack:know/unit test', 'SL02X -relies on-> SL01X', 'people/planner.md -uses-> SL01X', 'proposals/shoplist/no-signal.md -changes-> SL01X', 'research/shoplist/how-people-walk.md -grounds-> SL01X', 'shoplist/Q1 -holds up-> SL01X', 'stack:way/items -holds up-> SL01X'],
    SL04X: ['SL04X -proved by-> SL04X-A1', 'SL04X -proved by-> stack:know/picture', 'SL04X -proved by-> stack:know/unit test', 'SL04X -relies on-> SL03X', 'SL05X -relies on-> SL04X', 'people/planner.md -uses-> SL04X', 'people/shopper.md -uses-> SL04X', 'proposals/shoplist/no-signal.md -changes-> SL04X', 'research/shoplist/how-people-walk.md -grounds-> SL04X', 'shoplist/Q4 -holds up-> SL04X'],
    SL03X: ['SL03X -proved by-> SL03X-A1', 'SL03X -proved by-> stack:know/picture', 'SL03X -proved by-> stack:know/unit test', 'SL03X -relies on-> SL02X', 'SL04X -relies on-> SL03X', 'mockups/shoplist/first-screen.html -draws-> SL03X', 'people/planner.md -uses-> SL03X', 'shoplist/Q3 -holds up-> SL03X'],
    'proposals/shoplist/no-signal.md': ['proposals/shoplist/no-signal.md -changes-> SL01X', 'proposals/shoplist/no-signal.md -changes-> SL04X'],
    'people/shopper.md': all.filter((i) => i % 2 === 0).map((i) => `people/shopper.md -uses-> ${key(i)}`),
    'stack:way/medium': all.filter((i) => i >= 16).map((i) => `stack:way/medium -holds up-> ${key(i)}`),
    'item:products/shoplist/README.md#1': [],
    'mockups/shoplist/on-its-own.png': [],
    'research/shoplist/on-its-own.md': [],
  };
  for (const [id, expected] of Object.entries(EXPECTED)) {
    await page.locator(`.card[data-card="${id}"], .card[data-key="${id}"]`).first().focus();
    await page.keyboard.press('Space');
    assert.deepEqual(await ties(page), [...expected].sort(), id);
    // The rest are faded, and what it is tied to is not.
    const bright = (await cards(page)).filter((c) => !c.dim).map((c) => c.card ?? c.key).sort();
    assert.deepEqual(bright, [...new Set([id, ...expected.flatMap((t) => t.split(/ -.+-> /))])].sort(), `${id}: what is not faded`);
    await page.keyboard.press('Escape');
    assert.deepEqual(await ties(page), [], 'with none chosen no tie is drawn');
  }
  // The words of every arrow that crosses the view can be read there, however near one is.
  await press(page, 'SL03X');
  await page.keyboard.press('Shift+Digit2');
  await settle(page);
  const words = async () => page.evaluate(() => {
    const v = document.getElementById('view').getBoundingClientRect();
    const within = (x, y) => x > v.x + 30 && x < v.right - 30 && y > v.y + 30 && y < v.bottom - 30;
    const all = [...document.querySelectorAll('g.words')];
    const lines = [...document.querySelectorAll('g.tie')];
    // Each line has its words, and no line is drawn over any words.
    if (lines.length !== all.length || lines.some((g) => all.some((w) => g.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_PRECEDING))) throw new Error('a line lies over the words of another');
    return lines.flatMap((g, at) => {
      const line = g.querySelector('.line');
      const m = line.getScreenCTM();
      const long = line.getTotalLength();
      const crosses = Array.from({ length: 60 }, (_, i) => line.getPointAtLength((long * i) / 59).matrixTransform(m)).some((p) => within(p.x, p.y));
      const r = all[at].querySelector('text').getBoundingClientRect();
      return crosses ? [{ how: g.dataset.how, seen: r.x + r.width / 2 > v.x && r.x + r.width / 2 < v.right && r.bottom > v.y && r.y < v.bottom }] : [];
    });
  });
  const covering = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('g.words text')].map((t) => ({ words: t.textContent, r: t.getBoundingClientRect() }));
    return all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.r.x < b.r.right && b.r.x < a.r.right && a.r.y + 3 < b.r.bottom && b.r.y + 3 < a.r.bottom).map((b) => `${a.words} and ${b.words}`));
  });
  for (let i = 0; i < 4; i++) {
    const now = await words();
    if (i === 0) assert.deepEqual(await covering(), [], 'no words lie over others, where there is room');
    assert.ok(now.length && now.every((w) => w.seen), JSON.stringify(now));
    await page.keyboard.press('+');
    await settle(page);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit1');
  await settle(page);
  // An arrow ends at the two cards it ties.
  await press(page, 'SL03X');
  const ends = await page.evaluate(() => {
    const g = [...document.querySelectorAll('g.tie')].find((x) => x.dataset.to === 'SL02X');
    const p = g.querySelector('.line');
    const [a, b] = [p.getPointAtLength(0), p.getPointAtLength(p.getTotalLength())];
    return [a.x, a.y, b.x, b.y];
  });
  const on = (x, y, r) => near(x, Math.min(r.x + r.w, Math.max(r.x, x)), 2) && near(y, Math.min(r.y + r.h, Math.max(r.y, y)), 2);
  assert.ok(on(ends[0], ends[1], await card(page, 'SL03X')) && on(ends[2], ends[3], await card(page, 'SL02X')));
  await done(page);
});

test('the words of the private folders are made up, and in the studio', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  const text = JSON.stringify(await page.evaluate(() => fetch('/canvas/data.json').then((r) => r.json())));
  for (const [what, word] of Object.entries(SECRETS)) if (what !== 'board') assert.ok(text.includes(word), `the owner is shown the ${what}s`);
  await done(page);
});
