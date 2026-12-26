// What changes on the computer is on an open canvas soon, with the view and the places where they were.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { FIRST_RUN, publish } from './studio.mjs';
import { card, cards, done, openBoard, studio, until, view } from './browser.mjs';

const places = async (page) => Object.fromEntries((await cards(page)).filter((c) => c.kind !== 'stack').map((c) => [c.card, [c.x, c.y, c.w, c.h]]));
const said = async (page, id) => (await card(page, id))?.text;

test('Site.Canvas.Follows: a page changed on disk is on the open canvas within 5 seconds, and the view stays [PSCANVAS-R3]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist&card=SL08X');
  const was = await view(page);
  const before = await places(page);
  const change = async (what, how, id, ok) => {
    const from = Date.now();
    how();
    await until(() => said(page, id), ok, what, 5000);
    assert.ok(Date.now() - from < 5000);
    assert.deepEqual(await view(page), was, `${what}: the view stays`);
  };
  const at = (rel) => path.join(site.root, rel);
  const edit = (rel, a, b) => fs.writeFileSync(at(rel), fs.readFileSync(at(rel), 'utf8').replace(a, b));
  await change('a title', () => edit('products/shoplist/feature-08.md', 'List feature 8', 'The eighth, renamed'), 'SL08X', (t) => /The eighth, renamed/.test(t));
  await change('a requirement', () => edit('products/shoplist/feature-08.md', '\n## Not part of it', '- **SL08X-R4** (must · owner) One more.\n\n## Not part of it'), 'SL08X', (t) => /1 no check/.test(t));
  await change('an answer', () => edit('questions/shoplist/critical/q001-about-1.md', 'this line. -->\n', 'this line. -->\nYes.\n'), 'shoplist/Q1', (t) => /answered/.test(t));
  await change('a file that is gone', () => fs.rmSync(at('research/shoplist/on-its-own.md')), 'research/shoplist/on-its-own.md', (t) => /missing/.test(t));
  const after = await places(page);
  for (const [id, r] of Object.entries(before)) if (id !== 'shoplist/Q1' && !id.startsWith('research/')) assert.deepEqual(after[id], r, `${id} stays`);
  await done(page);
});

test('Site.Canvas.Follows: a run is on the open canvas within 2 minutes of being published, and the view stays [PSCANVAS-R3]', async () => {
  const site = await studio();
  const page = await openBoard(site, 'none', { wait: null }); // a page to put the clock in, before the board is opened
  await page.clock.install();
  await page.goto(`${site.address}/canvas/?product=shoplist&card=SL08X`);
  await page.waitForSelector('html[data-ready=all]');
  assert.match(await said(page, 'SL08X'), /3 pass/);
  const was = await view(page);
  publish(site.root, 'run-2', '2026-03-02T10:00:00Z', (name, id) => (/Shop\.F08/.test(name) ? 'fail' : FIRST_RUN(name, id)));
  // The clocks of the browser and of the site are put on by a little less than two minutes.
  const real = Date.now;
  Date.now = () => real() + 118_000;
  try {
    await page.clock.runFor(118_000);
    await until(() => said(page, 'SL08X'), (t) => /1 fail/.test(t), 'the new run', 2000);
  } finally { Date.now = real; }
  assert.equal(await page.textContent('#fails'), '5 failing');
  assert.deepEqual(await view(page), was);
  await done(page);
});
