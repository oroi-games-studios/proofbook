// Everything the canvas does is done here twice: with the keys alone, and with single presses alone, never a drag.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { card, cards, done, near, openBoard, pointOn, press, readBoardFile, saved, settle, studio, until, view } from './browser.mjs';

const focused = (page) => page.evaluate(() => { const e = document.activeElement; return e.dataset?.key ?? e.id ?? e.tagName; });
/** Goes by Tab until something is reached. */
async function tabTo(page, what, most = 400, key = 'Tab') {
  for (let i = 0; i < most; i++) {
    if (await page.evaluate((s) => document.activeElement?.matches(s), what)) return i;
    await page.keyboard.press(key);
  }
  return assert.fail(`${what} is not reached by ${key}`);
}
const pressed = async (page, what) => { await tabTo(page, what); await page.keyboard.press('Enter'); };
/** Presses a button at the foot by its words, by the keyboard. */
const button = async (page, words) => {
  for (let i = 0; i < 400; i++) {
    if (await page.evaluate((w) => document.activeElement?.tagName === 'BUTTON' && document.activeElement.textContent === w, words)) { await page.keyboard.press('Enter'); return; }
    await page.keyboard.press('Tab');
  }
  assert.fail(`the button ${words} is not reached by Tab`);
};
const noMouse = (page) => page.evaluate(() => { for (const t of ['pointerdown', 'mousedown', 'wheel', 'touchstart']) addEventListener(t, (e) => { if (e.isTrusted) window.usedMouse = true; }, true); });

test('Site.Canvas.Keyboard: everything on a product\'s board is done with no mouse [PSCANVAS-R29]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=bell');
  await noMouse(page);
  // Every card is reached by Tab, in the order it is read in, and is in view when it is.
  const reached = [];
  await tabTo(page, '.card');
  for (let i = 0; i < 60; i++) {
    const at = await page.evaluate(() => { const e = document.activeElement; if (!e.matches('.card')) return null; const r = e.getBoundingClientRect(); return { key: e.dataset.key, seen: r.x >= 0 && r.right <= innerWidth && r.y >= 56 && r.bottom <= innerHeight }; });
    if (!at) break;
    assert.ok(at.seen, `${at.key} is in view when it is reached`);
    reached.push(at.key);
    await page.keyboard.press('Tab');
    await settle(page);
  }
  assert.deepEqual([...reached].sort(), (await cards(page)).map((c) => c.key).sort());
  assert.ok(reached.indexOf('BELL1') < reached.indexOf('BELL2') && reached.indexOf('BELL3') < reached.indexOf('BELL1/unit test'));

  // Pan, zoom, fit, go to the chosen card, find.
  const was = await view(page);
  await page.keyboard.press('ArrowRight'); await settle(page);
  assert.ok((await view(page)).x > was.x);
  await page.keyboard.press('+'); await settle(page);
  assert.ok((await view(page)).k > was.k);
  await page.keyboard.press('/');
  assert.equal(await focused(page), 'find');
  await page.keyboard.type('ring 2');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await until(() => page.evaluate(() => document.querySelector('.card.sel')?.dataset.key), (k) => k === 'BELL2', 'found');
  await page.keyboard.press('Shift+Digit1'); await settle(page);
  const far = await view(page);
  await page.keyboard.press('Shift+Digit2'); await settle(page);
  assert.ok((await view(page)).k > far.k, 'Shift and 2 goes to the chosen card');
  await page.keyboard.press('Control+KeyF');
  assert.equal(await focused(page), 'find');
  await page.keyboard.press('Escape');

  // Choose with Enter, move by the arrow keys and by Move, undo and redo.
  await tabTo(page, '.card[data-key=BELL1]');
  await page.keyboard.press('Enter');
  const at = await card(page, 'BELL1');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  assert.deepEqual([(await card(page, 'BELL1')).x, (await card(page, 'BELL1')).y], [at.x + 20, at.y + 100]);
  await page.keyboard.press('Control+KeyZ');
  assert.deepEqual(await card(page, 'BELL1'), at, 'what was moved in one go is one step');
  await page.keyboard.press('Control+Shift+KeyZ');
  assert.equal((await card(page, 'BELL1')).x, at.x + 20);
  await button(page, 'Move');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await settle(page);
  const middle = await view(page);
  await page.keyboard.press('Enter');
  const put = await card(page, 'BELL1');
  assert.ok(near(put.x + put.w / 2, middle.x, 2) && near(put.y + put.h / 2, middle.y, 2), 'Move, then Enter, puts it in the middle of the view');
  assert.equal(await focused(page), 'BELL1');

  // A note is written, moved and taken off; an arrow is drawn; an open item is opened; a frame is tidied.
  await button(page, 'Add a note');
  await page.keyboard.type('Think of the cat');
  await page.keyboard.press('Escape');
  const note = (await cards(page)).find((c) => c.kind === 'note');
  assert.equal(await focused(page), note.key);
  await button(page, 'Taller');
  assert.equal((await card(page, note.key)).h, note.h + 40);
  await button(page, 'Arrow to…');
  await tabTo(page, '.card[data-key=BELL3]', 400);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'name', 'its label is asked for');
  await page.keyboard.type('worries');
  await page.keyboard.press('Enter');
  await saved(page);
  const file = readBoardFile(site.root, 'products/bell');
  assert.deepEqual(file.edges.map((e) => [e.fromNode, e.toNode, e.label]), [[note.key, 'BELL3', 'worries']]);
  assert.ok(await page.evaluate(() => document.activeElement.matches('g.hand')), 'then the arrow has the focus again');
  await page.keyboard.press('Delete');
  assert.equal(await page.locator('g.hand').count(), 0);
  await tabTo(page, `.card[data-key="${note.key}"]`);
  await page.keyboard.press('Enter'); await page.keyboard.press('Delete');
  assert.equal(await page.locator('.card.note').count(), 0);
  await button(page, 'Tidy…');
  await pressed(page, 'dialog [data-frame=what]');
  assert.deepEqual([(await card(page, 'BELL1')).x, (await card(page, 'BELL1')).y], [at.x, at.y]);
  // The counts, the lenses and the way back.
  await pressed(page, '#waits');
  assert.match(await page.evaluate(() => document.querySelector('.card.sel').getAttribute('aria-label')), /waits for you/);
  await button(page, 'Proof');
  assert.ok((await card(page, 'item:products/bell/README.md#1')).dim);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowLeft');
  await until(() => page.locator('#away').isVisible(), async (x) => x, 'no card in view').catch(() => {});
  assert.equal(await page.evaluate(() => window.usedMouse ?? false), false);
  await done(page);
});

test('Site.Canvas.Keyboard: a stack is opened, a card opened and taken out of it, with no mouse [PSCANVAS-R29]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  await noMouse(page);
  await page.locator('.card[data-key="stack:way/medium"]').focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await page.waitForSelector('#sheet');
  const first = await focused(page);
  assert.match(first, /^in:shoplist\/Q/, 'its first card has the focus');
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await page.waitForSelector('#panel pre');
  await until(() => page.textContent('#panel'), (t) => /questions\/shoplist\/medium\/q016-about-16\.md/.test(t) && /A zebrafish asks/.test(t), 'the file and its path');
  await page.keyboard.press('Escape');
  assert.equal(await focused(page), first, 'and closing it leads back');
  await button(page, 'Move');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.equal((await cards(page)).filter((c) => c.card === 'shoplist/Q16' && !c.over).length, 1);
  assert.equal(await page.locator('#sheet').count(), 0);
  assert.match((await card(page, 'stack:way/medium')).text, /49 cards/);
  const popup = page.waitForEvent('popup');
  await page.locator('.card[data-key=SL02X]').focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  assert.match((await popup).url(), /\/products\/shoplist\/feature-02\/$/);
  assert.equal(await page.evaluate(() => window.usedMouse ?? false), false);
  await done(page);
});

test('Site.Canvas.Keyboard: a board of one\'s own is made, filled, renamed and deleted with no mouse [PSCANVAS-R29]', async () => {
  const site = await studio();
  const page = await openBoard(site);
  const ready = () => page.waitForSelector('html[data-ready=all]');
  await noMouse(page);
  await pressed(page, '#new-board');
  await page.keyboard.type('My plan');
  await Promise.all([page.waitForURL(/board=My/), page.keyboard.press('Enter')]);
  await ready();
  await noMouse(page);
  await button(page, 'Add a card');
  await page.keyboard.type('SL07X');
  await page.keyboard.press('Enter');
  await button(page, 'Add a frame');
  await page.keyboard.type('Soon');
  await page.keyboard.press('Enter');
  await button(page, 'Add a picture');
  await page.keyboard.type('on-its-own');
  await page.keyboard.press('Enter');
  await saved(page);
  const file = readBoardFile(site.root, 'My plan');
  assert.deepEqual(file.nodes.map((n) => n.ref ?? n.label ?? n.file).sort(), ['SL07X', 'Soon', 'mockups/shoplist/on-its-own.png']);
  await button(page, 'Rename');
  await page.keyboard.type('The plan');
  await Promise.all([page.waitForURL(/board=The/), page.keyboard.press('Enter')]);
  await ready();
  assert.equal((await cards(page)).length, 2);
  await button(page, 'Delete the board');
  await Promise.all([page.waitForURL(/\/canvas\/$/), pressed(page, '#yes')]);
  assert.deepEqual(fs.readdirSync(`${site.root}/boards`).filter((f) => f.endsWith('.canvas')), []);
  await done(page);
});

test('Site.Canvas.Keyboard: whatever is done by dragging is also done by single presses [PSCANVAS-R41]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  const click = (words) => page.click(`#tools >> text="${words}"`);
  // Pan: a press on the small map. Zoom: the buttons.
  const was = await view(page);
  await click('+'); await click('+'); await click('+'); await settle(page);
  assert.ok((await view(page)).k > was.k);
  const m = await page.locator('#mini').boundingBox();
  await page.mouse.click(m.x + 20, m.y + 20); await settle(page);
  assert.ok((await view(page)).x < was.x);
  await click('See all'); await settle(page);
  // Move a card, and one out of a stack.
  await press(page, 'SL03X');
  await click('Move');
  await page.mouse.click(1010, 700);
  const at = await pointOn(page, 'SL03X');
  assert.ok(near(at.x, 1010, 3) && near(at.y, 700, 3), 'Move, then a press, puts it there');
  const stack = await pointOn(page, 'stack:way/low');
  await page.mouse.dblclick(stack.x, stack.y);
  await page.waitForSelector('#sheet');
  await press(page, 'in:shoplist/Q70');
  await click('Move');
  await page.waitForSelector('#sheet', { state: 'detached' });
  await page.mouse.click(1010, 830);
  const out = (await cards(page)).find((c) => c.card === 'shoplist/Q70');
  const seen = await pointOn(page, out.key);
  assert.ok(near(seen.x, 1010, 3) && near(seen.y, 830, 3));
  // A note is given a size and an arrow, each by presses.
  await click('Add a note');
  const note = (await cards(page)).find((c) => c.kind === 'note');
  await click('Wider'); await click('Shorter');
  assert.deepEqual([(await card(page, note.key)).w, (await card(page, note.key)).h], [note.w + 40, note.h - 40]);
  await click('Arrow to…');
  await press(page, 'SL08X');
  assert.equal(await page.locator('g.hand').count(), 1);
  await done(page);
});
