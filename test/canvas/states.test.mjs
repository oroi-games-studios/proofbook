// What a card says: the state its page shows, by a sign and a colour of its own, and as much as each distance shows.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { FIRST_RUN, publish, questionFile } from './studio.mjs';
import { done, find, near, openBoard, settle, studio, until } from './browser.mjs';

const latest = (root) => path.join(root, '.results', 'latest.json');

/** The state of every requirement as its page shows it, all pages in one. */
async function onThePages(page, site) {
  const p = await page.context().newPage();
  await p.goto(`${site.address}/every-page`);
  await p.waitForFunction(() => [...document.querySelectorAll('[data-req]')].every((e) => e.textContent !== '…'));
  const found = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('td[class$="-id"]')].map((td) => [td.textContent, td.parentElement.lastElementChild.textContent])));
  await p.close();
  return found;
}
/** The same on the canvas: the sign of each requirement on the cards of a board, seen from the middle distance. */
const onTheCanvas = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.card .marks .m')].map((m) => [m.title.split(':')[0], [m.getAttribute('aria-label'), m.textContent, m.title]]).filter(([id]) => /-R\d+$/.test(id))));

const SIGNS = { pass: '✓', fail: '✕', 'not run': '○', 'no check': '–', unknown: '?' };

/** The colours drawn on a board that are no grey: [hue, what it is on]. */
const coloured = (page) => page.evaluate(() => {
  const found = [];
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { probe.clearRect(0, 0, 1, 1); probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); return probe.getImageData(0, 0, 1, 1).data; };
  const hue = (c) => {
    const [r, g, b, a] = rgb(c);
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    if (a < 20 || max - min < 28) return null;
    const h = (max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60;
    return h < 22 || h > 335 ? 'red' : h < 70 ? 'yellow' : h < 175 ? 'green' : null;
  };
  for (const e of document.querySelectorAll('body *:not(script)')) {
    if (!e.getClientRects().length || e.closest('.shot')) continue;
    const s = getComputedStyle(e);
    const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const seen = [words && s.color, s.backgroundColor, ...['Top', 'Left'].map((x) => parseFloat(s[`border${x}Width`]) > 0 && s[`border${x}Color`])].filter(Boolean).map(hue).filter(Boolean);
    for (const h of new Set(seen)) found.push([h, `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${String(e.className?.baseVal ?? e.className).replace(/ /g, '.')}`, e.textContent.slice(0, 30)]);
  }
  return found;
});

test('Site.Canvas.SameState: every requirement is in the state its page shows, by a sign of its own, with its run [PSCANVAS-R8, PSCANVAS-R32]', async () => {
  const site = await studio();
  const see = async (query) => {
    // So large a window that a whole board is in it from the middle distance.
    const page = await openBoard(site, query, { width: 5200, height: 3000 });
    await until(() => page.evaluate(() => document.getElementById('world').className), (d) => d === 'mid', 'the middle distance');
    return page;
  };
  const compare = async (expected) => {
    const seen = {};
    let pages;
    for (const query of ['?product=shoplist', '?product=bell', '?product=studio']) {
      const page = await see(query);
      Object.assign(seen, await onTheCanvas(page));
      pages ??= await onThePages(page, site);
      await done(page);
    }
    assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([id, [state]]) => [id, state]).sort()), Object.fromEntries(Object.entries(pages).sort()));
    assert.deepEqual([...new Set(Object.values(pages))].sort(), expected);
    for (const [id, [state, mark, title]] of Object.entries(seen)) {
      assert.equal(mark, SIGNS[state], `${id} is ${state}`);
      if (state === 'pass' || state === 'fail') assert.match(title, new RegExp(`${state}, run run-\\d, 2026-03-0\\d`), `${id} names its run and the day`);
      if (state === 'not run') assert.match(title, /no run has reached it/);
    }
    return seen;
  };
  const first = await compare(['fail', 'no check', 'not run', 'pass']);
  assert.equal(first['SL07X-R1'][0], 'fail');
  assert.equal(first['SL05X-R2'][0], 'fail', 'a picture that fails');
  assert.equal(first['BELL2-R2'][0], 'not run');
  assert.equal(first['SL03X-R4'][0], 'no check');

  // Another run turns some about, and a run nobody can read leaves every state from a run unknown.
  publish(site.root, 'run-2', '2026-03-02T10:00:00Z', (name, id) => (/Shop\.F08/.test(name) ? 'fail' : /Shop\.F07/.test(name) ? 'pass' : FIRST_RUN(name, id)));
  site.freshResults();
  const second = await compare(['fail', 'no check', 'not run', 'pass']);
  assert.equal(second['SL07X-R1'][0], 'pass');
  assert.equal(second['SL08X-R1'][0], 'fail');
  assert.match(second['SL08X-R1'][2], /run-2, 2026-03-02/);
  // One of two runs that cannot be read leaves unknown what it may have said, on the pages as on the canvas.
  publish(site.root, 'run-3', '2026-03-03T10:00:00Z', (name) => (/^Bell/.test(name) ? 'pass' : null), 'tests:bell');
  fs.writeFileSync(path.join(site.root, '.results/run-3/run.json'), '{');
  site.freshResults();
  const third = await compare(['fail', 'no check', 'pass', 'unknown']);
  assert.equal(third['BELL2-R2'][0], 'unknown');
  assert.equal(third['SL07X-R1'][0], 'pass');
  fs.rmSync(latest(site.root));
  site.freshResults();
  await compare(['no check', 'unknown']);
});

test('Site.Canvas.SameState: red marks only a fail, green a pass and yellow what waits, and only a fail is filled in [PSCANVAS-R9]', async () => {
  const site = await studio();
  for (const [width, height, query] of [[1920, 1080, '?product=shoplist'], [5200, 3000, '?product=shoplist'], [1920, 1080, '?product=shoplist&card=SL07X'], [1920, 1080, '']]) {
    const page = await openBoard(site, query, { width, height });
    const found = await coloured(page);
    assert.ok(found.some(([h]) => h === 'red') && found.some(([h]) => h === 'green'), 'there is something to judge');
    for (const [h, what, text] of found) {
      const right = {
        red: /^i.*\.m\.fail$|\.failing\b|^button#fails/, green: /^i.*\.m\.pass$/, yellow: /\.waiting\b|\.w\b|^button#waits/,
      }[h];
      assert.match(what, right, `${h} on ${what} (${text})`);
    }
    // The ones that wait and fail at once would need two colours: a fail wins, and what waits is still said in words.
    const fills = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.card .m, #key .m')].map((m) => [m.classList[1], getComputedStyle(m).backgroundColor])));
    for (const [state, fill] of Object.entries(fills)) assert.equal(fill === 'rgba(0, 0, 0, 0)', state !== 'fail', `${state} is ${state === 'fail' ? '' : 'not '}filled in`);
    await done(page);
  }
});

/** What is seen on a card, and what of it is not cut off. */
const face = (page, id) => page.evaluate((k) => {
  const e = document.querySelector(`.card[data-key="${k}"]`);
  const seen = (x) => { const r = x.getBoundingClientRect(); const b = e.getBoundingClientRect(); return !x.closest('[hidden]') && r.height > 0 && r.bottom <= b.bottom + 1 && r.right <= b.right + 1; };
  const words = (s) => [...e.querySelectorAll(s)].filter(seen).map((x) => x.textContent);
  return { title: words('h3'), goal: words('.goal'), sum: words('.sum .count'), marks: words('.marks .m'), rows: [...e.querySelectorAll('.reqs li')].filter(seen).map((li) => ({ state: li.querySelector('.m').getAttribute('aria-label'), id: li.querySelector('code')?.textContent, text: li.textContent })), more: words('.more') };
}, id);

/** Finds a card, and waits until it is drawn close enough to read. */
const goTo = async (page, id) => {
  await find(page, id);
  await settle(page);
  assert.deepEqual(await page.evaluate(() => [document.querySelector('.card.sel')?.dataset.card, document.getElementById('world').className]), [id, 'near'], `${id} is found and near`);
};

test('Site.Canvas.Distances: a card shows more the closer it is, the failing first, and what does not fit is counted [PSCANVAS-R6]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist&card=SL21X');
  const closest = await face(page, 'SL21X');
  assert.deepEqual(closest.rows.map((r) => [r.id, r.state]), [['SL21X-R1', 'fail'], ['SL21X-R2', 'not run'], ['SL21X-R3', 'pass']]);
  assert.deepEqual(closest.more, ['and 1 more'], 'its name takes three lines, so the fourth does not fit');
  assert.match(closest.rows[0].text, /Line 21 is kept the moment it is typed\.unit test: Shop\.F21\.Kept · fail, run run-1, 2026-03-01/);
  await goTo(page, 'SL03X');
  const fourth = (await face(page, 'SL03X')).rows[3];
  assert.deepEqual([fourth.id, fourth.state], ['SL03X-R4', 'no check']);
  await goTo(page, 'SL30X');
  const many = await face(page, 'SL30X');
  const more = Number(/^and (\d+) more$/.exec(many.more[0])[1]);
  assert.equal(many.rows.length + more, 13, 'what is listed and what is counted is all of them');
  assert.ok(many.rows.length >= 3);
  // The failing one is first, wherever its page has it.
  await goTo(page, 'SL05X');
  assert.deepEqual((await face(page, 'SL05X')).rows.map((r) => r.id), ['SL05X-R2', 'SL05X-R1', 'SL05X-R3']);

  await page.keyboard.press('Minus'); await page.keyboard.press('Minus'); await page.keyboard.press('Minus');
  await until(() => page.evaluate(() => document.getElementById('world').className), (d) => d === 'mid', 'the middle distance');
  const middle = await face(page, 'SL05X');
  assert.deepEqual([middle.title, middle.goal, middle.marks.length, middle.rows.length], [['List feature 5'], ['The 5th thing a shopper needs, without a second look.'], 3, 0]);
  assert.deepEqual(middle.sum, ['✓2', '✕1']);
  await page.keyboard.press('Shift+Digit1');
  await until(() => page.evaluate(() => document.getElementById('world').className), (d) => d === 'far', 'far away');
  assert.deepEqual(await face(page, 'SL05X'), { title: ['List feature 5'], goal: [], sum: ['✓2', '✕1'], marks: [], rows: [], more: [] });
  // The signs of every card lie whole on it, also under a long name.
  const cut = await page.evaluate(() => [...document.querySelectorAll('.card .sum')].filter((s) => Math.max(...[...s.children].map((x) => x.getBoundingClientRect().bottom)) > s.closest('.card').getBoundingClientRect().bottom - 1).map((s) => s.closest('.card').getAttribute('aria-label')));
  assert.deepEqual(cut, [], 'no count is cut by the edge of its card');
  // Even a card with a mark for each of its thirteen requirements holds them all, and none is cut off.
  await goTo(page, 'SL30X');
  await page.keyboard.press('Minus'); await page.keyboard.press('Minus'); await page.keyboard.press('Minus');
  await settle(page);
  assert.equal((await face(page, 'SL30X')).marks.length, 13);
  await done(page);
});

test('Site.Canvas.Distances: words that do not fit are cut by whole lines, and nothing under them is lost [PSCANVAS-R6]', async () => {
  const site = await studio({ make: (root) => fs.writeFileSync(path.join(root, 'questions/shoplist/high/q203-with-a-name-that-is-longer-than-one-line-of-a-card.md'),
    questionFile(203, 'Is a question whose name takes all three of the lines it may have, and then some more, still read to the end of its card?', { impact: 'high' }).replace('Choose the first', `${'Keep the list, and say why. '.repeat(12)}Choose the first`)) });
  const page = await openBoard(site, '?product=shoplist&card=shoplist/Q203');
  await settle(page);
  const at = await page.evaluate(() => {
    const e = document.querySelector('.card.sel');
    const goal = e.querySelector('.goal');
    const room = e.getBoundingClientRect().bottom - parseFloat(getComputedStyle(e).paddingBottom);
    return { path: e.querySelector('.path').textContent, over: Math.max(...[...e.children].map((c) => c.getBoundingClientRect().bottom)) - room, lines: goal.clientHeight / parseFloat(getComputedStyle(goal).lineHeight) };
  });
  assert.match(at.path, /q203-with-a-name/);
  assert.ok(at.over <= 2, `the card's foot is passed by ${at.over} px`);
  assert.ok(at.lines >= 1 && Math.abs(at.lines - Math.round(at.lines)) < 0.05, `${at.lines} lines are shown`);
  await done(page);
});

test('Site.Canvas.Distances: a card\'s place and size are the same at every distance [PSCANVAS-R35]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  /** Each card's place and size as it is drawn, put back to the board's own measure. */
  const drawn = () => page.evaluate(() => {
    const m = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform);
    return Object.fromEntries([...document.querySelectorAll('.card')].map((e) => { const r = e.getBoundingClientRect(); const v = document.getElementById('view').getBoundingClientRect(); return [e.dataset.key, [(r.x - v.x - m.e) / m.a, (r.y - v.y - m.f) / m.a, r.width / m.a, r.height / m.a]]; }));
  });
  const seen = new Set();
  let first = null;
  for (let i = 0; i < 16; i++) {
    const d = await page.evaluate(() => document.getElementById('world').className);
    seen.add(d);
    const now = await drawn();
    first ??= now;
    for (const [k, r] of Object.entries(now)) r.forEach((x, j) => assert.ok(near(x, first[k][j], 0.5), `${k} is as it was, ${d}`));
    await page.mouse.move(700 + i * 20, 400);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(40);
  }
  assert.deepEqual([...seen], ['far', 'mid', 'near']);
  await done(page);
});
