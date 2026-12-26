// What a card opens, and that nothing the canvas does changes a page or any other file but a board's.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { done, files, openBoard, saved, studio } from './browser.mjs';

test('Site.Canvas.WritesOnlyBoards: opening a card shows what it stands for, and using every control changes no page or file [PSCANVAS-R4]', async () => {
  const site = await studio();
  const rest = () => files(site.root, (f) => f.startsWith('boards/'));
  const before = rest();
  const page = await openBoard(site, '?product=shoplist');
  // What it copies is kept here, and not on the clipboard of whoever runs the tests.
  await page.context().addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.copied = t; } } }); });
  await page.reload();
  await page.waitForSelector('html[data-ready=all]');
  const sent = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  const opens = async (id) => {
    await page.locator(`.card[data-card="${id}"]`).first().focus();
    const popup = page.waitForEvent('popup');
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    const p = await popup;
    await p.waitForLoadState();
    const at = new URL(p.url());
    await p.close();
    return at.pathname + at.hash;
  };
  assert.equal(await opens('SL08X'), '/products/shoplist/feature-08/');
  assert.equal(await opens('SP1X/metric'), '/strategy/shoplist/plan-1/#how-it-is-validated');
  assert.equal(await opens('people/planner.md'), '/people/planner/');
  assert.equal(await opens('brand/shoplist.md'), '/brand/shoplist/');
  assert.equal(await opens('item:products/shoplist/README.md#1'), '/products/shoplist/#unresolved');
  assert.equal(await opens('mockups/shoplist/first-screen.html'), '/shoplist/first-screen.html');
  // A file the site has no page for is shown beside the board as text, with its path; a run with what it found.
  const beside = async (id) => {
    await page.fill('#find', id);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => { const p = document.querySelector('#panel pre, #panel .in'); return p && p.textContent.length > 2; });
    await page.waitForTimeout(150);
    const text = await page.textContent('#panel');
    await page.click('#panel >> text=Close');
    return text;
  };
  const q = await beside('shoplist/Q4');
  assert.ok(q.includes('questions/shoplist/high/q004-about-4.md') && q.includes(fs.readFileSync(path.join(site.root, 'questions/shoplist/high/q004-about-4.md'), 'utf8')));
  assert.match(await beside('SL08X-A1'), /pass · SL08X-R3/);
  assert.match(await beside('SL08X-P1'), /phone/);

  // Every control there is, on a product's board and on one's own.
  const all = async () => {
    for (const kind of [null, 'feature', 'question', 'note', 'frame', 'item', 'stack', 'gone']) {
      if (kind) { const e = page.locator(`[data-kind=${kind}]`).first(); if (!await e.count()) continue; await e.focus(); await page.keyboard.press('Space'); }
      for (const words of await page.evaluate(() => [...document.querySelectorAll('#tools button, header button')].map((b) => b.textContent))) {
        if (/^(Rename|Delete the board|Copy to|Open)/.test(words)) continue;
        const b = page.locator('#tools button, header button').filter({ hasText: words }).first();
        if (!await b.count() || !await b.isVisible() || await b.isDisabled()) continue;
        await b.click();
        if (await page.locator('dialog[open]').count()) { const inner = page.locator('dialog .found button, dialog [data-frame]').first(); if (await inner.count()) await inner.click(); else await page.keyboard.press('Escape'); }
        await page.keyboard.press('Escape');
        if (kind && await page.locator(`[data-kind=${kind}]`).count()) { await page.locator(`[data-kind=${kind}]`).first().focus(); await page.keyboard.press('Space'); }
      }
    }
    for (const key of ['Delete', 'Backspace', 'Enter', 'Escape', 'ArrowUp', 'Control+KeyZ', 'Control+KeyY', '+', '-']) await page.keyboard.press(key);
  };
  await all();
  const copied = await page.evaluate(() => window.copied);
  assert.match(copied, /\/canvas\/\?product=shoplist&card=.+/, 'a link to a card was copied');
  await saved(page);
  await page.goto(`${site.address}/canvas/`);
  await page.waitForSelector('html[data-ready=all]');
  await page.click('#new-board');
  await page.fill('dialog input', 'Everything');
  await Promise.all([page.waitForURL(/board=/), page.click('#yes')]);
  await page.waitForSelector('html[data-ready=all]');
  await all();
  await saved(page);
  assert.deepEqual(rest(), before, 'no file outside boards/ has changed');
  assert.deepEqual([...new Set(sent)], ['PUT /canvas/board.json']);
  await done(page);
});
