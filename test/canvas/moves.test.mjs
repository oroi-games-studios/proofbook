// Moving about: each way to pan, to zoom, to see all of it and to find a card ends where it should.

import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasHref } from '../../src/docs/cards.mjs';
import { loadRepo } from '../../src/docs/lib.mjs';
import { card, cards, done, drag, find, near, openBoard, settle, studio, until, view } from './browser.mjs';

/** Which point of the board is under a point of the screen. */
const under = (page, x, y) => page.evaluate(([px, py]) => {
  const m = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform);
  const v = document.getElementById('view').getBoundingClientRect();
  return [(px - v.x - m.e) / m.a, (py - v.y - m.f) / m.a];
}, [x, y]);
const chosen = (page) => page.evaluate(() => {
  const e = document.querySelector('.card.sel');
  const r = e?.getBoundingClientRect();
  const v = document.getElementById('view').getBoundingClientRect();
  return e ? { card: e.dataset.card, off: Math.hypot(r.x + r.width / 2 - v.x - v.width / 2, r.y + r.height / 2 - v.y - v.height / 2), distance: document.getElementById('world').className, asked: e.querySelector('li.asked code')?.textContent ?? null, text: getComputedStyle(e.querySelector('.reqs, .goal, .marks') ?? e).fontSize } : null;
});
/** A card in the middle of the view, close enough to read. */
const isAt = (page, id, what) => until(() => chosen(page), (c) => c?.card === id && c.off < 3 && c.distance === 'near', `${what}: ${id} is chosen, in the middle of the view and close enough to read`, 2500);
/** A bare place of the board, clear of every card and control. */
const BARE = { x: 960, y: 100 };

test('Site.Canvas.Moves: the board pans by dragging and scrolling, and zooms about the pointer [PSCANVAS-R5]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  const moved = async (what, dx, dy, how) => {
    const [was, at] = [await view(page), await under(page, 900, 600)];
    await how();
    await settle(page);
    const now = await under(page, 900, 600);
    assert.ok(near(now[0], at[0] + dx / was.k, 3) && near(now[1], at[1] + dy / was.k, 3), `${what}: moved ${(now[0] - at[0]) * was.k}, ${(now[1] - at[1]) * was.k}`);
    assert.equal((await view(page)).k, was.k);
  };
  await moved('drag', 200, -60, () => drag(page, BARE, { x: BARE.x - 200, y: BARE.y + 60 }));
  await page.mouse.move(900, 600);
  await moved('scroll', 0, 120, () => page.mouse.wheel(0, 120));
  await moved('scroll across', 90, 0, () => page.mouse.wheel(90, 0));
  await moved('shift and scroll', 100, 0, async () => { await page.keyboard.down('Shift'); await page.mouse.wheel(0, 100); await page.keyboard.up('Shift'); });
  await page.keyboard.press('Shift+Digit1');
  await settle(page);
  // With space held a card is no hindrance: the board moves and the card does not.
  const b = await page.locator('.card[data-card=SL17X]').boundingBox();
  const before = await card(page, 'SL17X');
  await page.keyboard.down('Space');
  await moved('space and drag', -150, -40, () => drag(page, { x: b.x + 20, y: b.y + 20 }, { x: b.x + 170, y: b.y + 60 }));
  await page.keyboard.up('Space');
  assert.deepEqual(await card(page, 'SL17X'), before);

  for (const [what, dy, key] of [['the wheel', -120, 'Control'], ['the wheel back', 120, 'Control'], ['a pinch', -8, 'Control'], ['Cmd', -120, 'Meta']]) {
    await page.mouse.move(1300, 420);
    const [was, at] = [await view(page), await under(page, 1300, 420)];
    await page.keyboard.down(key);
    await page.mouse.wheel(0, dy);
    await page.keyboard.up(key);
    await settle(page);
    const now = await view(page);
    assert.ok(dy < 0 ? now.k > was.k * 1.03 : now.k < was.k * 0.97, `${what} zooms`);
    const [x, y] = await under(page, 1300, 420);
    assert.ok(near(x, at[0]) && near(y, at[1]), `${what}: what is under the pointer stays there`);
  }
  const was = await view(page);
  await page.keyboard.press('+');
  await settle(page);
  const closer = await view(page);
  assert.ok(closer.k > was.k && near(closer.x, was.x) && near(closer.y, was.y));
  await page.keyboard.press('-');
  await settle(page);
  assert.ok(near((await view(page)).k, was.k, 0.001));
  await done(page);
});

test('Site.Canvas.Moves: two fingers pinch and one pans, on a touch screen [PSCANVAS-R5]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist', { width: 1000, height: 800, touch: true });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  let [was, at] = [await view(page), await under(page, 500, 400)];
  await touch('touchStart', [400, 400]); await touch('touchStart', [400, 400], [600, 400]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [400 - i * 20, 400], [600 + i * 20, 400]);
  await touch('touchEnd');
  await settle(page);
  let now = await view(page);
  assert.ok(near(now.k / was.k, 2, 0.02), `twice as far apart is twice as close, not ${now.k / was.k}`);
  assert.ok(near((await under(page, 500, 400))[0], at[0], 4) && near((await under(page, 500, 400))[1], at[1], 4));
  [was, at] = [now, await under(page, 500, 400)];
  await touch('touchStart', [500, 400]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [500 + i * 20, 400]);
  await touch('touchEnd');
  await settle(page);
  now = await under(page, 600, 400);
  assert.ok(near(now[0], at[0], 4) && near(now[1], at[1], 4), 'one finger pans, also from a card');
  await done(page);
});

test('Site.Canvas.Moves: one action shows the whole board, and the small map shows where the view is and takes a press [PSCANVAS-R5]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist&card=SL08X');
  const whole = async (what) => {
    await settle(page);
    const out = await page.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(); return [...document.querySelectorAll('.card, .frame')].filter((e) => { const r = e.getBoundingClientRect(); return r.x < v.x || r.y < v.y || r.right > v.right || r.bottom > v.bottom; }).length; });
    assert.equal(out, 0, `${what}: nothing is out of view`);
  };
  await page.keyboard.press('Shift+Digit1');
  await whole('Shift and 1');
  const fitted = await view(page);
  await find(page, 'SL08X');
  await isAt(page, 'SL08X', 'found');
  await page.click('text=See all');
  await whole('See all');
  assert.deepEqual(await view(page), fitted);

  // The outline on the map is where the view is: it is read back from the map's own points.
  await find(page, 'SL40X');
  await isAt(page, 'SL40X', 'found');
  const outline = () => page.evaluate(() => {
    const c = document.getElementById('mini');
    const ink = getComputedStyle(document.body).color.match(/\d+/g).map(Number);
    const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let [x0, y0, x1, y1] = [1e9, 1e9, -1, -1];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; if (data[i + 3] > 200 && [0, 1, 2].every((j) => Math.abs(data[i + j] - ink[j]) < 6)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return { x: (x0 + x1) / 2 / width, y: (y0 + y1) / 2 / height };
  });
  const box = await page.evaluate(() => { const r = [...document.querySelectorAll('.card, .frame')].map((e) => [parseFloat(e.style.left), parseFloat(e.style.top), parseFloat(e.style.width), parseFloat(e.style.height)]); return { x: Math.min(...r.map((a) => a[0])), r: Math.max(...r.map((a) => a[0] + a[2])), y: Math.min(...r.map((a) => a[1])), b: Math.max(...r.map((a) => a[1] + a[3])) }; });
  const v = await view(page);
  const o = await outline();
  assert.ok(near(o.x, (v.x - box.x) / (box.r - box.x), 0.03) && near(o.y, (v.y - box.y) / (box.b - box.y), 0.06), `the outline is at ${o.x}, ${o.y}`);
  const m = await page.locator('#mini').boundingBox();
  await page.mouse.click(m.x + m.width * 0.8, m.y + m.height * 0.3);
  await settle(page);
  const there = await view(page);
  assert.equal(there.k, v.k);
  const put = await outline();
  assert.ok(near(put.x, 0.8, 0.02) && near(put.y, 0.3, 0.03), `after a press on the map the view is there, not at ${put.x}, ${put.y}`);
  await done(page);
});

test('Site.Canvas.Moves: finding a title or an id goes to its card, in a stack or not [PSCANVAS-R13]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await find(page, 'List feature 17');
  await isAt(page, 'SL17X', 'a title');
  await find(page, 'SL44X');
  await isAt(page, 'SL44X', 'a key');
  await find(page, 'SL30X-R11');
  const c = await isAt(page, 'SL30X', "a requirement's id");
  assert.equal(c.asked, 'SL30X-R11', 'the requirement that was asked for is shown, and marked');
  await find(page, 'does thing 4');
  await isAt(page, 'SL10X', "a requirement's words");
  await find(page, 'there is nothing of the kind');
  assert.equal((await chosen(page)).card, 'SL10X', 'what is not found moves nothing');
  assert.match(await page.textContent('#found'), /Nothing has that name or id/);
  await page.keyboard.press('Escape');
  await find(page, 'Q77');
  await isAt(page, 'shoplist/Q77', 'a question in a stack');
  assert.equal(await page.locator('#sheet').count(), 1);
  await find(page, 'sl07x-p1');
  await isAt(page, 'SL07X-P1', 'a picture in another stack, in small letters');
  await find(page, 'SL02X');
  await isAt(page, 'SL02X', 'a card on the board again');
  assert.equal(await page.locator('#sheet').count(), 0, 'and the stack is put away');
  // Without the keyboard: the field, then one of those it lists.
  await page.click('#find');
  await page.fill('#find', 'number 2');
  await page.click('#found button >> nth=1');
  assert.match((await until(() => chosen(page), (x) => x?.card !== 'SL02X', 'another')).card, /^SL2[18]X$/);
  // What lies on another board is found too, and gone to there.
  await page.click('#find');
  await page.fill('#find', 'BELL2');
  await page.click('#found button >> nth=0');
  await page.waitForURL(/product=bell/);
  await page.waitForSelector('html[data-ready=all]');
  await isAt(page, 'BELL2', 'on the other board');
  await done(page);
});

test('Site.Canvas.Moves: a link opens on its card or requirement, and every page of a product links to its own [PSCANVAS-R14]', async () => {
  const site = await studio();
  for (const [asked, id] of [['SL33X', 'SL33X'], ['SL20X-R9', 'SL20X'], ['shoplist/Q90', 'shoplist/Q90'], ['SL12X-A1', 'SL12X-A1'], ['brand/shoplist.md', 'brand/shoplist.md']]) {
    const page = await openBoard(site, `?product=shoplist&card=${encodeURIComponent(asked)}`);
    const c = await isAt(page, id, asked);
    if (/-R/.test(asked)) assert.equal(c.asked, asked);
    await done(page);
  }
  const repo = loadRepo(site.root);
  const pages = [...repo.features.map((f) => [f.path, f.data.key]), ['people/planner.md', 'people/planner.md'], ['people/visitor.md', 'people/visitor.md'], ['brand/shoplist.md', 'brand/shoplist.md'], ['brand/house.md', 'brand/house.md']];
  const boards = {};
  for (const [file, id] of pages) {
    const url = new URL(canvasHref(repo, file), site.address);
    assert.equal(url.searchParams.get('card'), id, `${file} links to its own card`);
    const board = url.searchParams.get('product');
    if (!boards[board]) { const page = await openBoard(site, `?product=${board}`); boards[board] = (await cards(page)).map((c) => c.card); await done(page); }
    assert.ok(boards[board].includes(id), `the card of ${file} is on the board of ${board}`);
  }
  // From the page itself, by its link.
  const page = await openBoard(site, 'none', { wait: null });
  await page.goto(`${site.address}/products/shoplist/feature-08/`);
  await page.click('text=On the canvas');
  await page.waitForSelector('html[data-ready=all]');
  await isAt(page, 'SL08X', 'from its page');
  await page.goto(`${site.address}/products/shoplist/`);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('a[href*="/canvas/"]')].map((a) => a.getAttribute('href'))), ['/canvas/?product=shoplist', '/canvas/?card=shoplist']);
  await page.click('text=Among the other products');
  await page.waitForSelector('html[data-ready=all]');
  assert.equal(await page.evaluate(() => document.querySelector('.card.sel').dataset.key), 'product:shoplist');
  await done(page);
});

test('Site.Canvas.Moves: with no card in view the canvas says so, and one press leads back [PSCANVAS-R30]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=bell');
  assert.ok(await page.locator('#away').isHidden());
  await page.mouse.move(900, 600);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 900);
  await until(() => page.locator('#away').isVisible(), Boolean, 'the way back is shown');
  assert.match(await page.textContent('#away'), /No card is in view/);
  await page.click('#away button');
  await settle(page);
  assert.ok(await page.locator('#away').isHidden());
  const seen = await page.evaluate(() => [...document.querySelectorAll('.card')].every((e) => { const r = e.getBoundingClientRect(); return r.x >= 0 && r.y >= 56 && r.right <= innerWidth && r.bottom <= innerHeight; }));
  assert.ok(seen, 'the cards are back in view');
  // The empty middle between cards is not nowhere: a card at the edge of the view is still in view.
  await done(page);
});

test('Site.Canvas.Moves: a board opens where it was left, unless a link names a card [PSCANVAS-R31]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await find(page, 'SL26X');
  await page.mouse.move(700, 500);
  await page.mouse.wheel(130, 210);
  await page.keyboard.press('-');
  await page.waitForTimeout(400);
  const left = await view(page);
  const same = async (what) => { const now = await view(page); for (const k of ['x', 'y', 'k']) assert.ok(near(now[k], left[k], 0.5), `${what}: ${k} is ${now[k]}, and was ${left[k]}`); };
  await page.reload();
  await page.waitForSelector('html[data-ready=all]');
  await same('opened again');
  await page.goto(`${site.address}/canvas/?product=bell`);
  await page.waitForSelector('html[data-ready=all]');
  assert.notEqual((await view(page)).k, left.k, 'another board has a place of its own');
  await page.goto(`${site.address}/canvas/?product=shoplist`);
  await page.waitForSelector('html[data-ready=all]');
  await same('after another board');
  await page.goto(`${site.address}/canvas/?product=shoplist&card=SL02X`);
  await page.waitForSelector('html[data-ready=all]');
  await isAt(page, 'SL02X', 'a link that names a card');
  await done(page);
});

test('Site.Canvas.Moves: a board seen whole is seen whole again in a window of another size [PSCANVAS-R5] [PSCANVAS-R31]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await page.waitForTimeout(400);
  const wide = (await view(page)).k;
  await page.setViewportSize({ width: 900, height: 600 });
  await settle(page);
  const narrow = (await view(page)).k;
  assert.ok(narrow < wide * 0.9, `the whole board is still in view: ${narrow}, and was ${wide}`);
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.reload();
  await page.waitForSelector('html[data-ready=all]');
  assert.ok((await view(page)).k > narrow * 1.1, 'and it fills the larger window when opened there');
  await done(page);
});

test('Site.Canvas.Glides: a jump is seen on its way, ends in 0.6 seconds where it would without, and stops under the hand [PSCANVAS-R46]', async () => {
  const site = await studio();
  const still = await openBoard(site, '?product=shoplist');
  const page = await openBoard(site, '?product=shoplist', { motion: true });
  /** What the view passes through from a press until it rests: [milliseconds, k, x, y], one for each frame that moved it. */
  const watch = (what) => page.evaluate((src) => new Promise((r) => {
    const world = document.getElementById('world');
    const seen = [];
    let was = world.style.transform;
    const from = performance.now();
    document.querySelector(src).click();
    const look = () => {
      const now = performance.now() - from;
      if (world.style.transform !== was) { was = world.style.transform; const m = new DOMMatrix(was); seen.push([now, m.a, m.e, m.f]); }
      if (now < 1200) requestAnimationFrame(look); else r(seen);
    };
    requestAnimationFrame(look);
  }), what);
  for (const [what, button] of [['the first that waits', '#waits'], ['the next that waits', '#waits'], ['See all', '#tools button']]) {
    const way = await watch(button);
    await still.locator(button).first().click();
    await settle(still);
    assert.ok(way.length > 3, `${what}: the view is seen on its way, ${way.length} times`);
    assert.ok(way[0][0] < 100, `${what}: it sets off within 100 ms, not ${way[0][0]}`);
    assert.ok(way.at(-1)[0] < 700, `${what}: it is there within 0.6 seconds and a frame, not ${way.at(-1)[0]}`);
    const [a, b] = [await view(page), await view(still)];
    assert.ok(['k', 'x', 'y'].every((at) => Math.abs(a[at] - b[at]) < 0.01), `${what}: it ends at ${JSON.stringify(a)}, and without motion at ${JSON.stringify(b)}`);
    // What a card shows and how large its letters are is what it is at that distance, however the view came there.
    const drawn = (p) => p.evaluate(() => { const w = document.getElementById('world'); return [w.className, w.style.getPropertyValue('--up'), [...document.querySelectorAll('.card.sel')].map((e) => e.textContent)]; });
    assert.deepEqual(await drawn(page), await drawn(still), what);
  }
  // A press of a mouse on the board, and a turn of its wheel, take the view over where it is.
  for (const [what, hand] of [['a press', () => page.mouse.down()], ['the wheel', () => page.mouse.wheel(0, 1)]]) {
    await page.locator('#tools button').first().click();
    await page.waitForTimeout(800);
    await page.mouse.move(BARE.x, BARE.y);
    await page.evaluate(() => document.getElementById('waits').click());
    await hand();
    await settle(page);
    const stopped = await view(page);
    await page.waitForTimeout(700);
    assert.deepEqual(await view(page), stopped, `${what} stops it`);
    await page.mouse.up();
  }
  // Who asks for less motion is shown the end at once, and nothing else on the page moves for them.
  await still.locator('#waits').click();
  const moving = await still.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  assert.equal(moving, 0);
  await done(still);
  await done(page);
});

test('Site.Canvas.Moves: after a zoom by many small steps every letter is as large as at that distance by one [PSCANVAS-R5]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  const letters = () => page.evaluate(() => { const w = document.getElementById('world'); return { k: new DOMMatrix(w.style.transform).a, up: Number(w.style.getPropertyValue('--up')), name: Number(w.style.getPropertyValue('--name')), at: w.className }; });
  await page.mouse.move(900, 600);
  await page.evaluate(async () => {
    const v = document.getElementById('view');
    for (let i = 0; i < 30; i++) { v.dispatchEvent(new WheelEvent('wheel', { deltaY: -4, ctrlKey: true, clientX: 900, clientY: 600, bubbles: true, cancelable: true })); await new Promise(requestAnimationFrame); }
  });
  await until(letters, (l) => Math.abs(l.up - Math.min(4, Math.max(1, 1 / l.k))) < 0.002 && Math.abs(l.name - Math.max(1, 1 / l.k)) < 0.002, 'the letters are right once the fingers rest', 500);
  await done(page);
});
