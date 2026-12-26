// The canvas in a real browser, on the test studio, and what a test asks of it: where each card lies, what it says,
// where the view is. A test file starts one browser and closes everything it started.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { chromium } from 'playwright';
import { commit, makeStudio, newFolder, serve } from './studio.mjs';

let browser = null;
const open = [];
after(async () => {
  await browser?.close();
  for (const s of open) { await s.close(); fs.rmSync(s.root, { recursive: true, force: true, maxRetries: 5 }); }
});

/** A studio of its own on a server of its own. `make` changes its pages first; `day` gives them a history. */
export async function studio({ make = null, day = null, ...options } = {}) {
  const root = makeStudio(newFolder());
  make?.(root);
  if (day) commit(root, day);
  const site = await serve(root, { history: Boolean(day), ...options });
  open.push(site);
  return site;
}

/**
 * Opens a board, and waits until it is laid out and its states are read. A test fails on any error of a script. The
 * reader asks for less motion, so that what a press leads to is there at once; `motion` opens it with its movement.
 */
export async function openBoard(site, query = '', { width = 1920, height = 1080, context = null, wait = 'all', touch = false, motion = false } = {}) {
  browser ??= await chromium.launch();
  const c = context ?? await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion: motion ? 'no-preference' : 'reduce' });
  const page = await c.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.stack));
  page.setDefaultTimeout(8000);
  await page.goto(`${site.address}/canvas/${query}`);
  if (wait) await page.waitForSelector(`html[data-ready=${wait}]`);
  return page;
}
export async function done(page) {
  assert.deepEqual(page.errors, [], 'no script of the canvas fails');
  await page.context().close();
}

/** Every card in the document: its key, card, kind, its place and size on the board as it is drawn, and its words. */
export const cards = (page) => page.evaluate(() => {
  const m = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform);
  const v = document.getElementById('view').getBoundingClientRect();
  const back = (x) => Math.round(x / m.a);
  return [...document.querySelectorAll('.card')].map((e) => {
    const r = e.getBoundingClientRect();
    return {
      key: e.dataset.key, card: e.dataset.card ?? null, kind: e.dataset.kind, x: back(r.x - v.x - m.e), y: back(r.y - v.y - m.f), w: back(r.width), h: back(r.height),
      over: e.classList.contains('over'), dim: e.classList.contains('dim'), isNew: e.getAttribute('aria-label')?.startsWith('new ') ?? false, text: e.getAttribute('aria-label'),
    };
  });
});
export const card = async (page, id) => (await cards(page)).find((c) => c.card === id || c.key === id);
/** Where the frames and the groups' boxes lie: {frames: {id: rect}, boxes: {id: rect}}. */
export const areas = (page) => page.evaluate(() => {
  const rect = (e) => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) });
  return {
    frames: Object.fromEntries([...document.querySelectorAll('.frame[data-frame]')].map((e) => [e.dataset.frame, { ...rect(e), title: e.querySelector('b').textContent, says: e.querySelector('p')?.textContent ?? '' }])),
    boxes: Object.fromEntries([...document.querySelectorAll('.box:not(.block)')].map((e) => [e.dataset.group, rect(e)])),
  };
});
export const inside = (r, box) => { const x = r.x + r.w / 2; const y = r.y + r.h / 2; return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h; };
export const cover = (a, b, by = 0) => a.x < b.x + b.w - by && b.x < a.x + a.w - by && a.y < b.y + b.h - by && b.y < a.y + a.h - by;
/** Every pair of cards that cover one another. */
export const covering = (list) => list.flatMap((a, i) => list.slice(i + 1).filter((b) => cover(a, b, 0.5)).map((b) => `${a.key} and ${b.key}`));

/** Where the view is: how far, and which point of the board is in its middle. */
export const view = (page) => page.evaluate(() => {
  const m = new DOMMatrix(getComputedStyle(document.getElementById('world')).transform);
  const v = document.getElementById('view');
  return { k: m.a, x: (v.clientWidth / 2 - m.e) / m.a, y: (v.clientHeight / 2 - m.f) / m.a, w: v.clientWidth / m.a, h: v.clientHeight / m.a };
});
export const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
/** Waits until what `ask` gives is right, and says what it was when it never is. */
export async function until(ask, ok, words, ms = 5000) {
  const from = Date.now();
  let last;
  for (;;) {
    last = await ask();
    if (ok(last)) return last;
    if (Date.now() - from > ms) assert.fail(`${words}: after ${ms} ms it is ${JSON.stringify(last)?.slice(0, 600)}`);
    await new Promise((r) => { setTimeout(r, 40); });
  }
}
export const saved = (page) => page.waitForFunction(() => document.getElementById('saved').textContent === 'Saved' && !document.getElementById('unsaved'));
/** A point of the screen on an item of the board, by its key or its card. */
export async function pointOn(page, key) {
  const b = await page.locator(`.card[data-key="${key}"], .card[data-card="${key}"], .frame.own[data-key="${key}"]`).first().boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
export async function drag(page, from, to, steps = 6) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}
export const press = async (page, key) => { const p = await pointOn(page, key); await page.mouse.click(p.x, p.y); };
export const find = async (page, words) => { await page.keyboard.press('/'); await page.fill('#find', words); await page.keyboard.press('Enter'); };
export const boardFile = (root, id) => path.join(root, 'boards', `${id}.canvas`);
export const readBoardFile = (root, id) => JSON.parse(fs.readFileSync(boardFile(root, id), 'utf8'));

/** The states of every requirement of the studio's pages, worked out as the command line does. */
export async function statesNow(root) {
  const { loadRepo, requirementsIndex } = await import('../../src/docs/lib.mjs');
  const { loadLatest, requirementStatus, resultsOfRuns } = await import('../../src/docs/match.mjs');
  const { features } = requirementsIndex(loadRepo(root));
  const { runs, tests } = await loadLatest((p) => JSON.parse(fs.readFileSync(path.join(root, '.results', p), 'utf8')));
  const { results } = resultsOfRuns(features, runs, tests);
  return new Map(features.map((f) => [f.path, requirementStatus(f, results)]));
}

/** Every file of a folder with a sum of what it holds, but for those a filter leaves out. */
export const files = (root, but = () => false) => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
  .filter((f) => !but(f)).sort().map((f) => [f, createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')]));

/** Waits until what was just asked for is drawn: the canvas draws once a frame. */
export const settle = (page) => page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
