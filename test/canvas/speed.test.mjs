// A board of 500 cards is there soon, and answers the hand at once.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { page as pageText, writer } from './studio.mjs';
import { cards, done, openBoard, saved, studio } from './browser.mjs';

const make = (root) => {
  const write = writer(root);
  write('products/town/README.md', '---\ntitle: A town\ndescription: Many things.\ngroup: tools\nversion: 1.0.0\n---\n\nText.\n');
  for (let i = 1; i <= 500; i++) write(`products/town/street-${i}.md`, pageText({ title: `Street number ${i}`, goal: 'Somebody lives there, and it is lit.', key: `T${i}X`, front: { consumers: '[planner]' }, reqs: [['It is lit.', 'unit test', `Town.S${i}.Lit`], ['It is swept.', 'unit test', `Town.S${i}.Swept`], ['It is quiet.', 'review', 'Someone listens']] }));
};
/** How long a board takes to be laid out, from the press of the address to the frame that shows it. */
const opening = async (site) => {
  const page = await openBoard(site, '?product=town', { wait: null });
  await page.waitForSelector('html[data-ready]', { timeout: 20_000 });
  const took = await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => setTimeout(() => r(performance.now()), 0)); }));
  return { page, took };
};

test('Site.Canvas.Speed: 500 cards are laid out within 2 seconds of opening, and a pan or a zoom is seen within 100 ms [PSCANVAS-R28]', async () => {
  // Each way to open it is tried three times, and the quickest counts, since other work on the computer slows one.
  const first = [];
  const afterSave = [];
  let page = null;
  for (let i = 0; i < 3; i++) {
    // Opened for the first time since the site was started, with no file of the board yet and nothing read before.
    const site = await studio({ make });
    const one = await opening(site);
    first.push(one.took);
    await saved(one.page);
    await done(one.page);
    // And just after a page was saved, so that what was read before no longer stands.
    fs.appendFileSync(path.join(site.root, 'products/town/street-7.md'), '\nMore of it.\n');
    await new Promise((r) => { setTimeout(r, 900); });
    const two = await opening(site);
    afterSave.push(two.took);
    if (page) await done(page);
    page = two.page;
  }
  for (const [what, opened] of [['the first time', first], ['after a page is saved', afterSave]]) assert.ok(Math.min(...opened) < 2000, `${what} it is laid out in ${opened.map(Math.round)} ms`);
  assert.ok((await cards(page)).length >= 500, 'there are 500 cards');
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
