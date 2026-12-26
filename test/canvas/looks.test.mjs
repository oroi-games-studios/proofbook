// How a board looks: what can be read, which layer lies on which, and what a colour may be.

import assert from 'node:assert/strict';
import test from 'node:test';
import { done, openBoard, press, settle, studio } from './browser.mjs';

/** In the page: any colour as the browser draws it, laid over what is under it. */
const paints = () => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (colour) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = colour; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const over = (top, under) => [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * (255 - top[3])) / 255);
  const light = (p) => { const [r, g, b] = p.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const under = (list) => list.reduce((u, e) => over(rgba(getComputedStyle(e).backgroundColor), u), [255, 255, 255]);
  window.look = {
    rgba, over, light,
    contrast: (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); },
    /** What a thing on the board is painted on: every box it lies over, from the desk up. */
    ground: (e) => { const up = []; for (let n = e; n; n = n.parentElement) up.unshift(n); const r = e.getBoundingClientRect(); const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]; const lies = e.closest('.card, header, #tools, #key, #said') ? [] : [...document.querySelectorAll('.frame, .box')].filter((b) => { const q = b.getBoundingClientRect(); return !up.includes(b) && x > q.x && x < q.right && y > q.y && y < q.bottom; }); return under([document.body, ...lies, ...up.filter((n) => n !== document.documentElement && n !== document.body && n !== e), e]); },
  };
};

test('Site.Canvas.Looks: every word of a board is at least 12 px high and stands out 4.5 to 1, from the whole of it to the closest [PSCANVAS-R43]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await page.evaluate(paints);
  const words = () => page.evaluate(() => {
    const k = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform).a;
    const [small, weak, all] = [[], [], new Set()];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement;
      const text = walk.currentNode.data.trim();
      if (!text || e.matches('.m, script, style') || e.closest('svg, :disabled, [hidden]') || !e.checkVisibility()) continue;
      const r = e.getBoundingClientRect();
      if (r.right < 0 || r.x > innerWidth || r.bottom < 56 || r.y > innerHeight || !r.width) continue;
      const s = getComputedStyle(e);
      const px = parseFloat(s.fontSize) * (e.closest('#world') ? k : 1);
      const ground = look.ground(e);
      const stands = look.contrast(look.over(look.rgba(s.color), ground), ground);
      all.add(e);
      if (px < 11.95) small.push(`${text.slice(0, 30)}: ${px.toFixed(1)} px`);
      if (stands < 4.5) weak.push(`${text.slice(0, 30)}: ${stands.toFixed(2)}`);
    }
    return { k, distance: document.getElementById('world').className, small: small.slice(0, 5), weak: weak.slice(0, 5), all: all.size };
  });
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const w = await words();
    seen.add(w.distance);
    assert.ok(w.all > 8, 'there are words to read');
    assert.deepEqual([w.small, w.weak], [[], []], `at ${w.k.toFixed(2)}, ${w.distance}`);
    await page.keyboard.press('+');
    await settle(page);
  }
  assert.deepEqual([...seen], ['far', 'mid', 'near']);
  await done(page);
});

test('Site.Canvas.Looks: a card is lighter than its group and a group than its area, and an area\'s colour is never one of a state [PSCANVAS-R44, PSCANVAS-R45]', async () => {
  const site = await studio();
  for (const query of ['?product=shoplist', '']) {
    const page = await openBoard(site, query);
    await page.evaluate(paints);
    const found = await page.evaluate(() => {
      const L = (p) => { const y = look.light(p); return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
      const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, L: L(look.ground(e)), rgb: look.ground(e) }; };
      const within = (a, b) => (a.x + a.r) / 2 > b.x && (a.x + a.r) / 2 < b.r && (a.y + a.b) / 2 > b.y && (a.y + a.b) / 2 < b.b;
      const frames = [...document.querySelectorAll('.frame')].map((e) => ({ name: e.querySelector('b').textContent, ...at(e) }));
      const boxes = [...document.querySelectorAll('.box:not(.block)')].map((e) => ({ name: e.querySelector('b').textContent, ...at(e) }));
      const cards = [...document.querySelectorAll('.card')].map((e) => ({ name: e.dataset.key, state: e.matches('.failing, .waiting'), ...at(e) }));
      return { frames, boxes: boxes.map((b) => ({ ...b, on: frames.find((f) => within(b, f)) })), cards: cards.map((c) => ({ ...c, on: boxes.find((b) => within(c, b)) ?? frames.find((f) => within(c, f)) })) };
    });
    for (const b of found.boxes) assert.ok(b.L > b.on.L + 2, `${b.name} is lighter than its area: ${b.L.toFixed(1)}, ${b.on.L.toFixed(1)}`);
    for (const c of found.cards) if (!c.state) assert.ok(c.L > c.on.L + 2, `${c.name} is lighter than ${c.on.name}, on which it lies: ${c.L.toFixed(1)}, ${c.on.L.toFixed(1)}, ${c.on.rgb.map(Math.round)}`);
    // Red, yellow and green lie from 335 round to 175 degrees. An area may have the hues between, and hardly any of them.
    const hue = ([r, g, b]) => { const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)]; const d = hi - lo; return d < 1 ? null : ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) % 360; };
    for (const f of found.frames) {
      const strong = Math.max(...f.rgb) - Math.min(...f.rgb);
      assert.ok(strong < 36 && (strong < 6 || (hue(f.rgb) > 175 && hue(f.rgb) < 335)), `${f.name} is ${f.rgb.map(Math.round)}`);
    }
    const beside = (a, b) => (Math.abs(a.y - b.y) < 2 && b.x > a.r && !found.frames.some((c) => Math.abs(c.y - a.y) < 2 && c.x > a.r && c.x < b.x));
    for (const a of found.frames) for (const b of found.frames) if (beside(a, b)) assert.notDeepEqual(a.rgb, b.rgb, `${a.name} and ${b.name}, side by side, are told apart`);
    await done(page);
  }
});

test('Site.Canvas.Looks: the line of a tie is never drawn over a card that it ties [PSCANVAS-R47]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await press(page, 'SL03X');
  await settle(page);
  // The same card is drawn alike with the lines and without them, but for the words that lie between neighbours.
  const shot = async (id) => { const e = page.locator(`.card[data-card="${id}"]`).first(); return (await e.screenshot()).toString('base64'); };
  await page.addStyleTag({ content: '#links .words { display: none }' });
  const tied = ['SL03X', 'SL02X', 'SL04X', 'SL03X-A1'];
  const drawn = [];
  for (const id of tied) drawn.push(await shot(id));
  await page.addStyleTag({ content: '#links .line { stroke: transparent !important; }' });
  await settle(page);
  for (const [i, id] of tied.entries()) {
    const differs = await page.evaluate(async ([a, b]) => {
      const read = async (src) => { const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode(); const c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0); return c.getImageData(6, 6, img.width - 12, img.height - 12).data; };
      const [p, q] = [await read(a), await read(b)];
      let n = 0; for (let j = 0; j < p.length; j += 4) if (Math.abs(p[j] - q[j]) > 24) n++;
      return n;
    }, [drawn[i], await shot(id)]);
    assert.equal(differs, 0, `${id}: ${differs} points of it are under a line`);
  }
  await done(page);
});
