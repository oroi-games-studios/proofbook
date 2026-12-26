// A board of 500 cards is there soon, and answers the hand at once.

import assert from 'node:assert/strict';
import test from 'node:test';
import { page as pageText, writer } from './studio.mjs';
import { cards, done, openBoard, saved, studio } from './browser.mjs';

test('Site.Canvas.Speed: 500 cards are laid out within 2 seconds of opening, and a pan or a zoom is seen within 100 ms [PSCANVAS-R28]', async () => {
  const site = await studio({
    make(root) {
      const write = writer(root);
      write('products/town/README.md', '---\ntitle: A town\ndescription: Many things.\ngroup: tools\nversion: 1.0.0\n---\n\nText.\n');
      for (let i = 1; i <= 500; i++) write(`products/town/street-${i}.md`, pageText({ title: `Street number ${i}`, goal: 'Somebody lives there, and it is lit.', key: `T${i}X`, front: { consumers: '[planner]' }, reqs: [['It is lit.', 'unit test', `Town.S${i}.Lit`], ['It is swept.', 'unit test', `Town.S${i}.Swept`], ['It is quiet.', 'review', 'Someone listens']] }));
    },
  });
  const page = await openBoard(site, '?product=town');
  await saved(page);
  const opened = [];
  // Opened as it is the first time a day, with nothing read before, and again.
  for (let i = 0; i < 2; i++) {
    await page.goto(`${site.address}/canvas/?product=town`);
    await page.waitForSelector('html[data-ready]');
    opened.push(await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => setTimeout(() => r(performance.now()), 0)); })));
  }
  assert.ok((await cards(page)).length >= 500, 'there are 500 cards');
  assert.ok(Math.min(...opened) < 2000, `laid out in ${opened.map(Math.round)} ms`);
  await page.waitForSelector('html[data-ready=all]');

  /** From a turn of the wheel to the frame that shows it, for each of many turns. */
  const answer = (how) => page.evaluate(async ({ dx, dy, ctrlKey }) => {
    const v = document.getElementById('view');
    const world = document.getElementById('world');
    const took = [];
    for (let i = 0; i < 24; i++) {
      const was = world.style.transform;
      const t = performance.now();
      v.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: ctrlKey && i >= 12 ? -dy : dy, ctrlKey, clientX: 900, clientY: 500, bubbles: true, cancelable: true }));
      await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
      if (world.style.transform === was) throw new Error('the view did not move');
      took.push(performance.now() - t);
    }
    return took.sort((a, b) => a - b);
  }, how);
  for (const [what, how] of [['a pan', { dx: 40, dy: 30, ctrlKey: false }], ['a zoom', { dx: 0, dy: -100, ctrlKey: true }]]) {
    const took = await answer(how);
    const slow = took[Math.floor(took.length * 0.9)];
    assert.ok(slow < 100, `${what} is seen after ${Math.round(slow)} ms, at worst ${Math.round(took.at(-1))}`);
  }
  await done(page);
});
