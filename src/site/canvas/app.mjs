// The canvas in the browser: one board, panned and zoomed, with every card where it was left.
//
// Three things are kept apart. What a card says comes from the pages (data.json) and the runs (/results/), and is read
// again while the board is open. Where a card lies comes from the board's file, and arrange.mjs adds what the file
// lacks. What the owner does changes only the document in board.mjs's Journal, which is saved a moment later. So
// nothing done here can change a page, and nothing a page does can move a card.

import {
  GAP, LINE, PAD, PX, around, linesOf, middleIn, mostInStack, rectOf, scaleOf, settle, sizeOfKind, stackSize, tidy,
} from './arrange.mjs';
import {
  Journal, addEdge, addNode, carried, copyOf, docOf, emptyDoc, moveBy, newId, nodeForCard, remove, resolver, setEdge, setNode, without,
} from './board.mjs';
import { KINDS, countWords, drawFace, el, measure, sumRows, waitWords, weight, wordsOf } from './faces.mjs';
import { captureViews, failuresFirst, pictureUrl } from '../pictures.mjs';
import { countsOf, readStates, statesOf } from '../states.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// A board is the studio's (no name), a product's ("products/<product>") or one of one's own (its name).
const BOARD = params.get('product') ? `products/${params.get('product')}` : params.get('board') ?? '';
const KIND = !BOARD ? 'studio' : params.get('product') ? 'product' : 'own';
const FAR = 0.67;
const NEAR = 1.1;
const addressOf = (id, card) => `/canvas/${id || card ? `?${new URLSearchParams({ ...(id.startsWith('products/') ? { product: id.slice(9) } : id ? { board: id } : {}), ...(card ? { card } : {}) })}` : ''}`;

let data = null; // what the pages say
let states = null; // what the runs say, or why they could not be read
let resolve = null; // which card a node of the file is
let journal = new Journal(emptyDoc());
let scene = null; // what is drawn: frames, boxes and items, each with its place
let chosen = null; // the key of the chosen item, or of an arrow
let asked = null; // the requirement a link or a find asked for
let lens = 'all';
let opened = null; // the stack that is open, and the view to go back to
let mode = null; // {kind: 'move' | 'arrow', key}, waiting for a press
let spare = false; // space is held
const view = { x: 0, y: 0, k: 1 };
const els = new Map(); // the element of each item
const looks = new Map(); // each card's place and size on the board, by its element
const locked = { why: null, by: null }; // why this board cannot be changed, if it cannot: its file, or the pages
const editable = () => data.local && !locked.why && KIND !== 'studio';

// ---------- asking the site ----------

async function ask(path, options = {}) {
  const r = await fetch(path, { cache: 'no-cache', ...options, ...(options.body ? { headers: { 'Content-Type': 'application/json' } } : {}) });
  let body;
  try { body = await r.json(); } catch { body = {}; }
  if (!r.ok) throw Object.assign(new Error(body.error ?? `the site answered ${r.status}`), { status: r.status, body });
  return body;
}
const boardUrl = (id = BOARD) => `/canvas/board.json?id=${encodeURIComponent(id)}`;

const runFiles = new Map(); // a run's files never change once published, so each is read once
let latestText = null;
async function getResult(path) {
  if (path !== 'latest.json' && runFiles.has(path)) return runFiles.get(path);
  const json = await ask(`/results/${path}`);
  if (path !== 'latest.json') runFiles.set(path, json);
  return json;
}
/** Reads the newest runs; true when they say something else than before. */
async function readRuns() {
  let text;
  try { text = JSON.stringify(await ask('/results/latest.json')); } catch (e) { text = `not read: ${e.message}`; }
  if (text === latestText && !states?.problems.length) return false;
  states = await readStates(data.features, getResult);
  latestText = states.unknown ? null : text;
  faces.clear();
  return true;
}

// ---------- what each card says ----------

const faces = new Map();
const statusesOf = (file) => states?.byPath.get(file) ?? [];
/** Whether some results could not be read, so that one which is missing may be among them. */
const unread = () => Boolean(states?.unknown || states?.problems.length);

/** The checks of a picture, a run or a page's checks of one way, each with its state from the runs. */
function checksOf(card) {
  return card.checks.map(({ way, check }) => {
    const rows = statusesOf(card.file).flatMap((s) => s.checks.filter((c) => c.way === way && c.check === check).map((c) => ({ req: s.id, ...c })));
    const results = rows.map((r) => r.result?.result ?? 'not run');
    const state = !rows.length ? 'no check' : results.includes('fail') ? 'fail' : results.every((r) => r === 'pass') ? 'pass' : unread() && rows.some((r) => !r.result) ? 'unknown' : 'not run';
    const seen = [...new Map(rows.map((r) => [`${r.result?.run}`, r])).values()];
    return { id: null, text: `${check === card.ref ? '' : `${check} `}${rows.map((r) => r.req).join(', ')}`.trim(), state, checks: seen.map((r) => ({ way, check, result: r.result })) };
  });
}

/** The newest picture a run made for a request, wherever the run that made it is. */
function newestPicture(card) {
  const made = (states?.tests ?? []).filter((t) => t.name === card.ref && t.outcome !== 'skip');
  const dateOf = (t) => String(states.runs.find((r) => r.run === t.run)?.date ?? '');
  return failuresFirst(made).sort((a, b) => dateOf(b).localeCompare(dateOf(a)))[0] ?? null;
}
async function viewsOf(card) {
  const t = newestPicture(card);
  if (!t) return { run: null, views: [] };
  const run = t.from?.run ?? t.run;
  return { run, views: captureViews(await getResult(`${run}/artifacts/${encodeURIComponent(card.ref)}/record.json`)) };
}
function pictureBox(card) {
  const box = el('div', { class: 'shot empty' }, newestPicture(card) ? '…' : 'no picture yet');
  viewsOf(card).then(({ run, views }) => {
    if (!views.length) return;
    box.classList.remove('empty');
    box.replaceChildren(el('img', { src: pictureUrl('/results', run, views[0].thumb), alt: `${card.title}, ${views[0].label}`, draggable: 'false', loading: 'lazy', decoding: 'async' }));
  }).catch(() => { box.textContent = 'the picture could not be read'; });
  return box;
}
const mockupBox = (card) => el('div', { class: 'shot' }, card.picture
  ? el('img', { src: card.url, alt: card.title, draggable: 'false', loading: 'lazy' })
  : el('iframe', { src: card.url, title: card.title, sandbox: 'allow-scripts', loading: 'lazy', tabindex: '-1' }));

const waitsOn = (cards) => cards.filter((c) => c?.waits);
const cardsOfBoard = (b) => b.frames.flatMap((f) => f.groups.flatMap((g) => g.cards)).map((id) => data.cards[id]);
const pagesOfBoard = (b) => cardsOfBoard(b).filter((c) => c.page);

/** What a card says and in which state it is, before it is known where it lies or how close it is seen. */
function faceOf(item) {
  const id = item.req ?? item.card ?? item.key;
  if (item.kind !== 'stack' && item.kind !== 'note' && faces.has(id)) return { ...faces.get(id), ...marksOf(item) };
  const c = data.cards[item.card];
  let f;
  if (item.req) {
    const s = states?.byReq.get(item.req);
    const r = data.features.find((x) => x.path === c.file)?.requirements.find((x) => x.id === item.req);
    f = { kind: 'requirement', label: item.req, title: r?.text ?? '', goal: c.title, states: s ? [{ ...s, id: null, text: '' }] : [] };
  } else if (item.kind === 'product') {
    const b = item.board;
    const all = pagesOfBoard(b).flatMap((p) => statusesOf(p.file));
    f = { kind: 'product', word: b.id === data.studio ? 'no product' : data.one, label: '', title: b.title, goal: b.goal, counts: countsOf(all), waiting: waitsOn(cardsOfBoard(b)).length };
  } else if (item.kind === 'board') f = { kind: 'board', label: '', title: item.name, goal: `last changed ${item.changed.slice(0, 10)}` };
  else if (item.kind === 'stack') {
    const cards = item.stack.map((x) => data.cards[x]);
    const all = cards.flatMap((x) => (x.checks ? checksOf(x) : x.page ? statusesOf(x.file) : []));
    f = { kind: 'stack', label: '', title: item.title, short: item.short, goal: item.under ?? '', counts: countsOf(all), waiting: waitsOn(cards).length, stack: { n: cards.length, fresh: item.fresh ?? 0 } };
  } else if (item.kind === 'note') f = { kind: 'note', label: '', title: item.node.text ?? '' };
  else if (item.kind === 'gone') f = { kind: 'gone', label: '', title: 'No longer there', gone: item.gone, goal: '' };
  else if (item.kind === 'link') f = { kind: 'link', label: '', title: item.node.url ?? '', goal: '' };
  else if (!c) f = { kind: 'other', label: item.node?.type ?? '', title: 'Something the canvas does not know', goal: 'It is kept in the file as it is.' };
  else {
    const label = c.kind === 'check' ? `${c.way}${data.cards[c.of]?.ref ? ` · ${data.cards[c.of].ref}` : ''}` : c.kind === 'item' ? '' : [c.ref && c.kind !== 'question' ? c.ref : c.number, c.kind === 'question' && c.impact !== 'unsorted' && !c.check ? c.impact : c.check ? 'proposed check' : '', c.superseded ? 'superseded' : '', c.stub ? 'a stub' : ''].filter(Boolean).join(' · ');
    f = {
      kind: c.kind, ...(c.kind === 'item' && c.what ? { word: c.what } : {}), label, title: c.title, goal: c.goal, file: c.file, private: ['question', 'proposal', 'research'].includes(c.kind), waiting: c.waits ? 1 : 0, since: c.since, answer: c.answer || (c.covered ? 'has a question' : ''),
      states: c.page ? statusesOf(c.file) : c.checks ? checksOf(c) : [],
      ...(c.kind === 'picture' ? { shows: () => pictureBox(c) } : c.kind === 'mockup' ? { shows: () => mockupBox(c) } : {}),
    };
  }
  f.counts ??= countsOf(f.states ?? []);
  f.failing = f.counts.some(([s]) => s === 'fail');
  f.unknown = unread();
  if (item.kind !== 'stack' && item.kind !== 'note') faces.set(id, f);
  return { ...f, ...marksOf(item) };
}
const marksOf = (item) => ({ isNew: Boolean(item.node?.new) || Boolean(item.isNew), asked: asked && item.kind !== 'stack' ? asked : null });

// ---------- where each card lies ----------

const FRAMES = { rows: 3 };
const boardOf = (id) => data.boards.find((b) => `products/${b.id}` === id);

/** What arrange.mjs asks of the cards of a product's board. */
function helpFor(board, doc) {
  const mine = new Set(board.frames.flatMap((f) => f.groups.flatMap((g) => g.cards)));
  const placed = new Map();
  for (const n of doc.nodes) {
    const r = n.type === 'file' ? resolve(n) : {};
    if (r.card && !r.req && mine.has(r.card) && !data.cards[r.card].fixed && !placed.has(r.card)) placed.set(r.card, n);
  }
  const ids = new Set(doc.nodes.map((n) => n.id));
  const refOf = (id) => data.cards[id].ref ?? data.cards[id].file;
  return {
    placed, refOf, sizeOf: (id) => sizeOfKind(data.cards[id].kind), isFixed: (id) => Boolean(data.cards[id].fixed),
    nodeFor: (id) => ({ id: ids.has(refOf(id)) ? newId() : refOf(id), ...nodeForCard(data.cards[id]) }), isGone: (n) => n.type === 'file' && Boolean(resolve(n).gone),
  };
}

function studioScene() {
  const products = data.boards.filter((b) => b.id !== data.studio);
  const own = new Map(data.own.map((b) => [`board:${b.name}`, b]));
  const groups = [...data.groups, { id: '', title: 'Others' }].map((g) => ({ g, of: products.filter((b) => (b.group || '') === g.id) })).filter((x) => x.of.length);
  const frame = (id, title, cards) => ({ id, title, stacks: false, groups: [{ id: 'all', title, plain: true, cards }] });
  const board = { frames: [
    ...groups.map(({ g, of }) => frame(`group-${g.id}`, g.title || data.many, of.map((b) => `product:${b.id}`))),
    frame('studio', 'Everything else', [`product:${data.studio}`]),
    ...(data.local ? [frame('own', 'Your boards', [...own.keys()])] : []),
  ] };
  const laid = settle(board, emptyDoc(), { placed: new Map(), refOf: (id) => id, sizeOf: (id) => sizeOfKind(id.startsWith('product:') ? 'product' : 'board'), isFixed: () => true, nodeFor: null, isGone: () => false }, FRAMES);
  const items = [...laid.spots].map(([key, r]) => (key.startsWith('product:')
    ? { key, kind: 'product', board: data.boards.find((b) => `product:${b.id}` === key), ...r }
    : { key, kind: 'board', name: own.get(key).name, changed: own.get(key).changed, ...r }));
  return { ...laid, items };
}

/** A node of the file that the site did not lay: a note, a frame, a card from elsewhere, one whose page is gone. */
function itemOf(node) {
  const base = { key: node.id, node, ...rectOf(node) };
  if (node.type === 'text') return { ...base, kind: 'note' };
  if (node.type === 'link') return { ...base, kind: 'link' };
  if (node.type === 'group') return { ...base, kind: 'frame' };
  if (node.type !== 'file') return { ...base, kind: 'other' };
  const r = resolve(node);
  if (r.product) return { ...base, kind: 'product', board: data.boards.find((b) => b.id === r.product) };
  return r.gone ? { ...base, kind: 'gone', gone: r.gone === r.file || !r.file ? r.gone : `${r.gone}, in ${r.file}` } : { ...base, kind: r.req ? 'requirement' : data.cards[r.card].kind, ...r };
}
const byWeight = (ids) => ids.map((id, i) => {
  const c = data.cards[id];
  const rows = c.checks ? checksOf(c) : c.page ? statusesOf(c.file) : [];
  return [id, i, c.waits ? -1 : rows.length ? Math.min(...rows.map((r) => weight(r.state))) : 9];
}).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map(([id]) => id);

function productScene() {
  const board = boardOf(BOARD);
  const before = journal.now;
  const help = helpFor(board, before);
  const laid = settle(board, before, help);
  if (laid.added.size) {
    // The site's own additions are no change of the owner's: they are made in every state there is to go back to.
    const old = new Map(before.nodes.map((n) => [n.id, n]));
    const extra = laid.doc.nodes.filter((n) => old.get(n.id) !== n);
    journal.amend((doc) => {
      if (doc === before) return laid.doc;
      const have = new Map(doc.nodes.map((n) => [n.id, n]));
      const change = new Map(extra.filter((n) => old.has(n.id) && have.get(n.id) === old.get(n.id)).map((n) => [n.id, n]));
      return { ...doc, nodes: [...doc.nodes.map((n) => change.get(n.id) ?? n), ...extra.filter((n) => !old.has(n.id) && !have.has(n.id))] };
    });
  }
  const nodes = new Map(laid.doc.nodes.map((n) => [n.id, n]));
  const nodeOf = new Map([...helpFor(board, laid.doc).placed].map(([id, n]) => [id, n]));
  const ours = new Set([...nodeOf.values()].map((n) => n.id));
  const items = [...laid.spots].map(([card, r]) => ({ key: nodeOf.get(card)?.id ?? card, card, kind: data.cards[card].kind, node: nodeOf.get(card), fixed: !nodeOf.has(card), ...r }));
  for (const s of laid.stacks) {
    const box = [...nodes.values()].find((n) => n.id === `site:${s.id}`);
    items.push({ key: `stack:${s.id}`, kind: 'stack', stack: byWeight(s.cards), title: s.title, short: s.short, under: s.under, fresh: box?.new?.length ?? 0, news: new Set(box?.new ?? []), fixed: true, x: s.x, y: s.y, w: s.w, h: s.h });
  }
  for (const n of laid.doc.nodes) if (!String(n.id).startsWith('site:') && !ours.has(n.id)) items.push(itemOf(n));
  return { ...laid, items };
}

function ownScene() {
  const items = journal.now.nodes.map(itemOf);
  const want = stackSize(scaleOf(journal.now.nodes));
  const least = sizeOfKind('stack');
  for (const f of items.filter((i) => i.kind === 'frame' && Array.isArray(i.node.stack))) {
    const cards = f.node.stack.map((ref) => resolve({ type: 'file', ref, file: ref })).filter((r) => r.card && !r.req).map((r) => r.card);
    if (cards.length) items.push({ key: `stack:${f.key}`, kind: 'stack', stack: byWeight(cards), title: f.node.label ?? '', under: null, fixed: true, x: f.x + PAD, y: f.y + PAD, w: Math.max(least.w, Math.min(want.w, f.w - 2 * PAD)), h: Math.max(least.h, Math.min(want.h, f.h - 2 * PAD)) });
  }
  return { frames: [], boxes: [], items };
}

const SHEET_HEAD = 100;
/** The cards of an open stack, in rows over the board, the weightiest first. */
function sheetOf(stack) {
  const size = { w: Math.max(...stack.stack.map((id) => sizeOfKind(data.cards[id].kind).w)), h: Math.max(...stack.stack.map((id) => sizeOfKind(data.cards[id].kind).h)) };
  const n = stack.stack.length;
  let cols = 1;
  while (cols < n && cols * (size.w + GAP) < 1.9 * Math.ceil(n / cols) * (size.h + GAP)) cols += 1;
  const w = cols * (size.w + GAP) - GAP + 2 * PAD;
  const h = Math.ceil(n / cols) * (size.h + GAP) - GAP + PAD + SHEET_HEAD;
  const all = around(scene.items);
  const within = (at, side, from, room) => (side >= room ? from + (room - side) / 2 : Math.min(from + room - side, Math.max(from, at)));
  const x = Math.round(within(stack.x + stack.w / 2 - w / 2, w, all.x, all.w));
  const y = Math.round(within(stack.y + stack.h / 2 - h / 2, h, all.y, all.h));
  return {
    key: stack.key, title: stack.title, n, x, y, w, h,
    items: stack.stack.map((id, i) => {
      const s = sizeOfKind(data.cards[id].kind);
      return { key: `in:${id}`, card: id, kind: data.cards[id].kind, inStack: stack.key, fixed: Boolean(data.cards[id].fixed), isNew: stack.news?.has(data.cards[id].ref ?? data.cards[id].file), x: x + PAD + (i % cols) * (size.w + GAP), y: y + SHEET_HEAD + Math.floor(i / cols) * (size.h + GAP), ...s };
    }),
  };
}

/** Works out what is drawn from the pages, the runs and the board's document. */
function build() {
  scene = KIND === 'studio' ? studioScene() : KIND === 'product' ? productScene() : ownScene();
  scene.sheet = null;
  if (opened) {
    const stack = scene.items.find((i) => i.key === opened.key);
    if (stack) scene.sheet = sheetOf(stack); else opened = null;
  }
  scene.all = [...scene.items, ...(scene.sheet?.items ?? [])];
  scene.byKey = new Map(scene.all.map((i) => [i.key, i]));
  scene.board = around([...scene.frames.map((f) => ({ ...f, y: f.y - f.band, h: f.h + f.band })), ...scene.items]) ?? { x: 0, y: 0, w: 800, h: 500 };
  if (chosen && !scene.byKey.has(chosen) && !journal.now.edges.some((e) => e.id === chosen)) chosen = null;
  for (const i of scene.all) i.face = faceOf(i);
}

// ---------- drawing ----------

const world = el('div', { id: 'world' });
const SVG = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(SVG, 'svg');
svg.id = 'links';
svg.setAttribute('width', '1');
svg.setAttribute('height', '1');
const viewEl = el('div', { id: 'view', role: 'application', 'aria-label': 'The board. Tab goes from card to card, Enter chooses and opens, the arrow keys move the chosen card or the view.' }, world);
const mini = el('canvas', { id: 'mini', width: '400', role: 'img', 'aria-label': 'A small map of the board, showing where the view is' });

const px = (e, r) => { e.style.left = `${r.x}px`; e.style.top = `${r.y}px`; e.style.width = `${r.w}px`; e.style.height = `${r.h}px`; };

/** The largest a name can be drawn, as a multiple of its size, and still stay in this room: that above its box, or more. */
function most(r, lines, room = r.band) {
  if (!r.band) return 3;
  let up = 0.5;
  while (up < 24 && (lines(up + 0.02) + 6) * (up + 0.02) <= room + 1) up += 0.02;
  return up.toFixed(2);
}
/**
 * Lays out a name of the site's over its box. `least` is how much of its size it may lose and still be 12 pixels high.
 * On a board that has grown since the room for it was made that may need more than there is: `over` is how large it can
 * be drawn in what lies free around it.
 */
function placeName(e, r, lines, least, over) {
  px(e, r);
  e.style.setProperty('--band', r.band);
  e.style.setProperty('--most', most(r, lines));
  e.style.setProperty('--least', least);
  e.style.setProperty('--over', over);
}
const nameLines = (text, size, w) => (up) => linesOf(text, size * up, w) * size * LINE;

/** The tone of an area, by its place in the order the areas are read. What waits, and what is one's own, has none. */
const toneOf = (f) => {
  if (f.id === 'way' || f.id === 'own') return 0;
  const i = scene.frames.indexOf(f);
  // A second row of areas starts two hues on, so that no area lies under one of its own colour.
  return ((i + Math.floor(i / 4) * 2) % 4) + 1;
};

function drawFrames() {
  const parts = [];
  for (const f of scene.frames) {
    const e = el('div', { class: `frame tone-${toneOf(f)}`, 'data-frame': f.id }, el('b', {}, f.title));
    // With nothing above it, it can rise.
    placeName(e, f, nameLines(f.title, PX.frame, f.w), 12.1 / PX.frame, 24);
    if (f.empty && !scene.items.some((i) => middleIn(i, f))) e.append(el('p', {}, f.id === 'own' ? 'No boards yet. New board makes one.' : 'Nothing here.'));
    parts.push(e);
  }
  for (const b of [...scene.boxes].sort((x, y) => Number(Boolean(y.block)) - Number(Boolean(x.block)))) {
    if (b.plain) continue;
    const area = scene.frames.find((f) => middleIn(b, f));
    const inside = !b.block && scene.boxes.some((o) => o.block && middleIn(b, o));
    const e = el('div', { class: `box tone-${area ? toneOf(area) : 0}${b.block ? ' block' : inside ? ' in' : ''}`, 'data-group': b.id.replace(/^site:/, '') }, el('b', {}, b.under ? el('small', {}, b.under) : null, b.title));
    const name = nameLines(b.title, PX.group, b.w);
    const under = b.under ? nameLines(b.under, PX.under, b.w) : () => 0;
    const lines = (up) => name(up) + under(up);
    // It comes down over its own box, but for that of a box around others, which would lie over their names.
    placeName(e, b, lines, 12.1 / (b.under ? PX.under : PX.group), b.block || !b.band ? 0 : most(b, lines, b.band + b.h * 0.8));
    parts.push(e);
  }
  for (const e of world.querySelectorAll('.frame:not(.own), .box')) e.remove();
  world.prepend(...parts);
}

function makeCard(item) {
  const e = item.kind === 'frame'
    ? el('div', { tabindex: '0', role: 'button' }, el('b'))
    : el('div', { tabindex: '0', role: 'button' });
  if (item.kind === 'note') e.append(el('textarea', { readonly: true, tabindex: '-1', 'aria-label': 'The words of the note', maxlength: '20000' }), el('time'));
  if (editable() && ['note', 'frame'].includes(item.kind)) e.append(el('i', { class: 'corner', title: 'Drag to change its size', 'aria-hidden': 'true' }));
  e.addEventListener('focus', () => { if (tabbing) bringIn(item.key); });
  return e;
}

/** Puts every item on the page: a new element for a new one, and the same one, untouched, for what is as it was. */
function draw() {
  drawFrames();
  const keep = new Set();
  const order = [...scene.items.filter((i) => i.kind === 'frame').sort((a, b) => b.w * b.h - a.w * a.h), ...inReadingOrder(scene.items.filter((i) => i.kind !== 'frame')), ...(scene.sheet?.items ?? [])];
  let after = [...world.children].filter((e) => e.matches('.frame:not(.own), .box')).at(-1) ?? null;
  const sheet = scene.sheet && drawSheet();
  if (!sheet) $('sheet')?.remove();
  const putNext = (e) => { if (after ? after.nextSibling !== e : world.firstChild !== e) { if (after) after.after(e); else world.prepend(e); } after = e; };
  for (const item of order) {
    keep.add(item.key);
    // The cards of an open stack come after it, so that they lie on it.
    if (sheet && item.inStack && after !== sheet && !after?.classList.contains('over')) putNext(sheet);
    let e = els.get(item.key);
    if (!e || e.dataset.kind !== item.kind) { e?.remove(); e = makeCard(item); els.set(item.key, e); }
    const f = item.face;
    e.className = item.kind === 'frame' ? 'frame own' : ['card', item.kind, f.waiting ? 'waiting' : '', f.failing ? 'failing' : '', item.inStack ? 'over' : ''].filter(Boolean).join(' ');
    e.dataset.key = item.key;
    e.dataset.kind = item.kind;
    if (nameOf(item)) e.dataset.card = nameOf(item);
    px(e, item);
    if (item.kind === 'frame') {
      e.firstChild.textContent = item.node.label ?? '';
      e.setAttribute('aria-label', `frame: ${item.node.label || 'with no name'}`);
      e.style.setProperty('--most', item.node.band ? most({ band: item.node.band }, nameLines(item.node.label ?? '', PX.group, item.w)) : 3);
    } else {
      e.setAttribute('aria-label', wordsOf(f));
      e.style.setProperty('--word', `${((item.w - 32) / widestWord(firstWords(f.short ?? f.title, item.h))).toFixed(1)}px`);
      shareOut(e, item);
      if (item.kind === 'stack') e.style.setProperty('--most', mostInStack(item).toFixed(3));
      const sig = JSON.stringify([f, item.w, item.h], (k, v) => (typeof v === 'function' ? 1 : v));
      if (e.sig !== sig) { e.sig = sig; e.painted = null; }
      if (item.kind === 'note') drawNote(e, item);
    }
    looks.set(e, item);
    putNext(e);
  }
  for (const [key, e] of els) if (!keep.has(key)) { e.remove(); els.delete(key); looks.delete(e); }
  world.append(svg);
  mark();
}

/** Gives a card's title the lines that its counts leave it at this distance. What paint() works out has a name for each case. */
function shareOut(e, item) {
  const stack = item.kind === 'stack';
  const at = `--${stack ? 's' : 'l'}${Math.round(item.h)}-${sumRows(item.face, item.w, 12 * (stack ? mostInStack(item) : paint.step ?? 1))}`;
  if (e.style.getPropertyValue('--lines') === `var(${at})`) return;
  e.style.setProperty('--lines', `var(${at})`);
  e.style.setProperty('--title', `var(${at}-px)`);
  e.style.setProperty('--free', `var(${at}-free)`);
  e.style.setProperty('--break', `var(${at}-break)`);
}

/**
 * Gives a field the words it stands for. What is typed is on the board at once, so a field that says something else
 * shows what was there before: also the one with the caret in it, or its next letter would bring the old words back.
 */
function fill(field, words) {
  if (field.value === words) return;
  const [from, to] = [field.selectionStart, field.selectionEnd];
  field.value = words;
  if (document.activeElement === field) field.setSelectionRange(from, to);
}
function drawNote(e, item) {
  const [text, time] = e.children;
  fill(text, item.node.text ?? '');
  const day = item.node.changed ? `changed ${item.node.changed}` : boardChanged ? `not changed since ${boardChanged.slice(0, 10)}` : '';
  time.textContent = day;
}

/** Left to right by frame and box, then down: the order Tab goes in. */
function inReadingOrder(items) {
  const boxes = scene.boxes.filter((b) => !b.block);
  const place = (i) => { const f = scene.frames.findIndex((x) => middleIn(i, x)); const b = boxes.findIndex((x) => middleIn(i, x)); return [f < 0 ? 99 : f, b < 0 ? 999 : b, Math.round(i.y / 60), i.x]; };
  return items.map((i) => [i, place(i)]).sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map(([i]) => i);
}

function drawSheet() {
  let e = $('sheet');
  if (!e) {
    e = el('div', { id: 'sheet' }, el('div', {}, el('b'), el('button', { class: 'btn', onclick: () => closeStack() }, 'Close')));
    e.addEventListener('pointerdown', (ev) => { if (ev.target === e || ev.target.closest('b')) ev.stopPropagation(); });
  }
  e.querySelector('b').textContent = `${scene.sheet.title} · ${scene.sheet.n}`;
  px(e, scene.sheet);
  return e;
}

const distanceOf = (k) => (k < FAR ? 'far' : k >= NEAR ? 'near' : 'mid');
let distance = null;
const heights = () => new Set(scene.all.map((i) => Math.round(i.h)));

/** How wide the longest word of a title is in the letters it is drawn with, in ems. */
const widths = new Map();
const ruler = document.createElement('canvas').getContext('2d');
function widestWord(text) {
  if (!widths.has(text)) {
    ruler.font = `650 100px ${getComputedStyle(document.body).fontFamily}`;
    widths.set(text, Math.max(0.5, ...text.split(/\s+/).map((word) => ruler.measureText(word).width / 100)) * 1.03);
  }
  return widths.get(text);
}
/** How wide the words on an arrow are, in px at their own size. */
function widthOf(text) {
  if (!slips.has(text)) { ruler.font = `600 13px ${getComputedStyle(document.body).fontFamily}`; slips.set(text, ruler.measureText(text).width); }
  return slips.get(text);
}
const slips = new Map();
// The letters may come after the board, and are of another width than those it was first drawn with.
document.fonts?.addEventListener('loadingdone', () => { widths.clear(); slips.clear(); if (data) draw(); });

/** The words of a title that may be in view when it is cut short: a long one after them makes nothing smaller. */
const firstWords = (title, h) => { let at = 0; return String(title).split(/\s+/).filter((word) => { const seen = at < (h > 200 ? 40 : 20); at += word.length + 1; return seen; }).join(' '); };

/** Moves the view, and draws the cards that have come into it or are seen from another distance. */
let frame = 0;
let handAt = -1e6; // when a hand last zoomed
let rest = 0;
function apply() {
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
  // The dots are part of the desk: they come closer with the cards, and every other one goes when they would crowd.
  const dots = 24 * 2 ** (((Math.log2(view.k) % 1) + 1) % 1);
  viewEl.style.setProperty('--dots', `${dots}px`);
  viewEl.style.backgroundPosition = `${view.x}px ${view.y}px`;
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    // Letters of a new size cost the browser far more than a board moved as it is. On its way the view gives them one
    // five times at most, and the right one where it ends, so that it moves evenly. While fingers zoom by small steps
    // they get one when they are a sixth off, and when the fingers rest.
    const off = Math.abs(Math.log(view.k / paint.k));
    clearTimeout(rest);
    if (going && off < going.step) drawMini();
    else if (off && off < 0.16 && performance.now() - handAt < 90) { drawMini(); rest = setTimeout(paint, 90); } else paint();
    remember();
  });
}
function paint() {
  const { k } = view;
  paint.k = k;
  // On its way the view shows the cards as the further of its two ends does, and never fills one halfway.
  const d = distanceOf(going ? Math.min(going.k, going.from) : k);
  // Names and signs are drawn at one size on the screen, however far away, until a card has no more room for them.
  // The name of a frame, a group or a stack goes on, since it is what a board is read by from there.
  const name = Math.max(1, 1 / k);
  const up = Math.min(4, name);
  if (paint.up !== name) {
    world.style.setProperty('--up', up.toFixed(3));
    world.style.setProperty('--name', name.toFixed(3));
    paint.up = name;
    paint.heights = null;
  }
  // How many lines the counts take follows the size of their letters, in steps of a quarter.
  const step = Math.min(4, Math.ceil(up * 4) / 4);
  if (paint.step !== step) {
    paint.step = step;
    for (const [e, item] of looks) if (item.face) shareOut(e, item);
  }
  const hs = heights();
  const key = [...hs].sort().join();
  if (paint.heights !== key) {
    // A title is 13 px, or a little less where that gives it a line more. Its size and its lines are set together.
    const set = (at, h, rows, by) => {
      const room = (h - 28 - (rows ? rows * 12 * by * 1.35 + 6 : 0)) / (by * 1.1);
      const lines = Math.max(1, Math.floor(room / 12));
      world.style.setProperty(`--${at}${h}-${rows}`, lines);
      world.style.setProperty(`--${at}${h}-${rows}-px`, `${Math.min(13, Math.max(12, Math.floor(room / lines * 10) / 10))}px`);
      // A title with one line to itself fills it: a long word is cut where the line ends, and makes nothing smaller.
      world.style.setProperty(`--${at}${h}-${rows}-free`, lines === 1 ? '999px' : '0px');
      world.style.setProperty(`--${at}${h}-${rows}-break`, lines === 1 ? 'break-all' : 'normal');
    };
    for (const h of hs) for (const rows of [0, 1, 2, 3]) {
      set('l', h, rows, up);
      set('s', h, rows, Math.min(name, Math.max(1, mostInStack({ h }))));
    }
    paint.heights = key;
  }
  if (d !== distance) { distance = d; world.className = d; }
  const seen = seenRect(300 / k);
  const todo = [];
  for (const [e, item] of looks) {
    if (item.kind === 'frame' || item.kind === 'note' || e.painted === d || (going && e.painted && d !== 'far')) continue;
    if (item.x > seen.x + seen.w || item.x + item.w < seen.x || item.y > seen.y + seen.h || item.y + item.h < seen.y) continue;
    e.replaceChildren(...drawFace(item.face, d));
    e.painted = d;
    todo.push(e);
  }
  // Every card is measured before any is changed, so the browser lays the page out once.
  if (d !== 'far') for (const done of todo.map(measure)) done?.();
  drawMini();
  placeWords();
  const any = !scene.all.length || scene.all.some((i) => i.x < seen.x + seen.w - 300 / k && i.x + i.w > seen.x + 300 / k && i.y < seen.y + seen.h - 300 / k && i.y + i.h > seen.y + 300 / k);
  $('away').hidden = any;
}
const seenRect = (by = 0, v = view) => ({ x: -v.x / v.k - by, y: -v.y / v.k - by, w: viewEl.clientWidth / v.k + 2 * by, h: viewEl.clientHeight / v.k + 2 * by });

// ---------- the small map ----------

const MAP = 200;
const colours = {};
function colour(name) {
  if (!colours[name]) { const e = el('i', { style: `color: var(--${name})` }); document.body.append(e); colours[name] = getComputedStyle(e).color; e.remove(); }
  return colours[name];
}
function miniScale() {
  const b = scene.board;
  const s = Math.min(MAP / (b.w * 1.04), 130 / (b.h * 1.04));
  return { s, x: b.x - b.w * 0.02, y: b.y - b.h * 0.02, w: MAP, h: Math.max(40, Math.round(b.h * 1.04 * s)) };
}
function drawMini() {
  const m = miniScale();
  if (mini.height !== m.h * 2) { mini.height = m.h * 2; mini.style.height = `${m.h}px`; }
  const c = mini.getContext('2d');
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.clearRect(0, 0, MAP, m.h);
  const box = (r, how) => { c[how](Math.round((r.x - m.x) * m.s * 2) / 2, Math.round((r.y - m.y) * m.s * 2) / 2, Math.max(2, r.w * m.s), Math.max(1.5, r.h * m.s)); };
  for (const f of [...scene.frames, ...scene.items.filter((i) => i.kind === 'frame')]) {
    c.fillStyle = colour(`tint-${scene.frames.includes(f) ? toneOf(f) : 0}`);
    box(f, 'fillRect');
  }
  for (const i of scene.items) {
    if (i.kind === 'frame') continue;
    c.fillStyle = colour(i.face.failing ? 'fail' : i.face.waiting ? 'wait' : 'card');
    box(i, 'fillRect');
  }
  c.strokeStyle = colour('ink');
  c.lineWidth = 2;
  box(seenRect(), 'strokeRect');
  c.lineWidth = 1;
}

// ---------- the view ----------

const viewKey = `canvas:view:${BOARD}`;
let rememberIn = 0;
function remember() {
  clearTimeout(rememberIn);
  rememberIn = setTimeout(() => {
    const r = seenRect();
    try { localStorage.setItem(viewKey, JSON.stringify(isWhole() ? { whole: true } : { x: r.x + r.w / 2, y: r.y + r.h / 2, k: view.k })); } catch { /* a private window keeps none */ }
  }, 250);
}
const MIN = 0.04;
const MAX = 3;

// A jump to another place loses the reader, so the view glides there: it draws back as far as the way is long, and comes
// in again, as in "Smooth and efficient zooming and panning" (van Wijk and Nuij, 2003). What a hand moves is never
// late: it moves at once, and a hand put on the board stops a glide where it is. Nothing glides for who asks for less
// motion, or before the board has been shown.
const still = matchMedia('(prefers-reduced-motion: reduce)');
let going = null; // where a glide is on its way to
let glide = 0;
/** Where the view is, or will be in a moment. */
const aim = () => going ?? view;
function halt() {
  if (!going) return;
  cancelAnimationFrame(glide);
  going = null;
}
/** Takes the view to {x, y, k}, gliding when `gently`. */
function take(to, gently = false) {
  halt();
  if (!gently || still.matches || !document.documentElement.dataset.ready || document.hidden) { Object.assign(view, to); apply(); return; }
  const [vw, vh] = [viewEl.clientWidth, viewEl.clientHeight];
  const middle = (v) => ({ x: (vw / 2 - v.x) / v.k, y: (vh / 2 - v.y) / v.k, w: vw / v.k });
  const [a, b] = [middle(view), middle(to)];
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  const RHO = 1.3;
  const r = (w, sign) => { const z = (b.w ** 2 - a.w ** 2 + sign * RHO ** 4 * far ** 2) / (2 * w * RHO ** 2 * far); return Math.log(Math.sqrt(z * z + 1) - z); };
  const flat = far < 1e-3 * a.w;
  const r0 = flat ? 0 : r(a.w, 1);
  const long = flat ? Math.log(b.w / a.w) / RHO : (r(b.w, -1) - r0) / RHO;
  if (Math.abs(long) < 0.01) { Object.assign(view, to); apply(); return; }
  const last = Math.min(600, Math.max(180, 160 + Math.abs(long) * 200));
  going = { ...to, from: view.k, step: Math.max(0.16, Math.abs(long) * RHO / 5) };
  let from = null;
  const step = (now) => {
    from ??= now;
    const t = Math.min(1, (now - from) / last);
    if (t === 1) { going = null; Object.assign(view, to); apply(); return; }
    const s1 = (1 - (1 - t) ** 3) * long; // quick to answer, slow to settle
    const u = flat ? s1 / long : (a.w / (RHO ** 2 * far)) * (Math.cosh(r0) * Math.tanh(RHO * s1 + r0) - Math.sinh(r0));
    const w = flat ? a.w * Math.exp(RHO * s1) : a.w * Math.cosh(r0) / Math.cosh(RHO * s1 + r0);
    view.k = vw / w;
    view.x = vw / 2 - (a.x + (b.x - a.x) * u) * view.k;
    view.y = vh / 2 - (a.y + (b.y - a.y) * u) * view.k;
    apply();
    glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}
function look(x, y, k, gently = false) {
  const to = Math.min(MAX, Math.max(MIN, k));
  take({ k: to, x: viewEl.clientWidth / 2 - x * to, y: viewEl.clientHeight / 2 - y * to }, gently);
}
/** The whole of a box in view, clear of the controls at the foot. */
function lookAt(box, gently = false, limit = 1) {
  const foot = Math.max($('tools').offsetHeight, miniScale().h) + 24;
  const head = 48;
  const k = Math.min(limit, (viewEl.clientWidth - 40) / box.w, (viewEl.clientHeight - foot - head) / box.h);
  look(box.x + box.w / 2, box.y + box.h / 2 + (foot - head) / 2 / k, k, gently);
}
let fitted = null;
const fit = (gently = true) => { lookAt(scene.sheet ?? scene.board, Boolean(gently)); fitted = scene.sheet ? null : { ...aim() }; };
/** The view is still the one that shows the whole board, so it follows the size of the window. */
const isWhole = () => !!fitted && ['x', 'y', 'k'].every((at) => aim()[at] === fitted[at]);
function zoom(k, mx = viewEl.clientWidth / 2, my = viewEl.clientHeight / 2) {
  halt();
  handAt = performance.now();
  const to = Math.min(MAX, Math.max(MIN, k));
  view.x = mx - (mx - view.x) * to / view.k;
  view.y = my - (my - view.y) * to / view.k;
  view.k = to;
  apply();
}
/** One step closer or further away, from a button or a key. A step taken during another goes on from where that ends. */
function stepBy(times) {
  const { x, y, k } = aim();
  const [mx, my] = [viewEl.clientWidth / 2, viewEl.clientHeight / 2];
  const to = Math.min(MAX, Math.max(MIN, k * times));
  take({ k: to, x: mx - (mx - x) * to / k, y: my - (my - y) * to / k }, true);
}
/** Goes to an item, close enough to read it, and chooses it. */
function go(key, choose = true) {
  const i = scene.byKey.get(key);
  if (!i) return;
  const k = Math.min(1.5, Math.max(NEAR + 0.05, Math.min((viewEl.clientWidth - 80) / i.w, (viewEl.clientHeight - 160) / i.h)));
  look(i.x + i.w / 2, i.y + i.h / 2, k, true);
  if (choose) select(key);
  els.get(key)?.focus({ preventScroll: true });
}
let tabbing = false; // the keyboard goes from card to card
/** Moves the view just far enough to show a card reached by the keyboard, no nearer and no further away. */
function bringIn(key) {
  const i = scene.byKey.get(key);
  if (!i) return;
  const to = { ...aim() };
  const by = 14 / to.k;
  const r = seenRect(-by, to);
  const low = r.h - ($('tools').offsetHeight + 14) / to.k;
  const shift = (at, side, from, room) => (side > room ? at + side / 2 - from - room / 2 : Math.min(0, at - from) + Math.max(0, at + side - from - room));
  const dx = shift(i.x, i.w, r.x, r.w);
  const dy = shift(i.y, i.h, r.y, low);
  if (!dx && !dy) return;
  take({ k: to.k, x: to.x - dx * to.k, y: to.y - dy * to.k }, true);
}

// ---------- choosing, ties and lenses ----------

/** The items a card is on the board as: itself, a card of the open stack, or the stack it lies in. */
function itemsOf(card) {
  const itself = scene.all.filter((i) => i.card === card && !i.req);
  return itself.length ? itself : scene.items.filter((i) => i.kind === 'stack' && i.stack.includes(card));
}
/** Every tie of an item to what is on the board: [{from, to, how, n}], by the items' keys. */
function tiesOf(item) {
  const cards = new Set(item.kind === 'stack' ? item.stack : item.card ? [item.card] : []);
  const found = new Map();
  const has = (from, to, how) => { if (from === to) return; const id = `${from}\n${to}\n${how}`; const t = found.get(id); if (t) t.n += 1; else found.set(id, { from, to, how, n: 1 }); };
  for (const t of data.ties) {
    if (item.req && !t.ids.includes(item.req)) continue;
    if (cards.has(t.from)) for (const other of itemsOf(t.to)) has(item.key, other.key, t.how);
    else if (cards.has(t.to)) for (const other of itemsOf(t.from)) has(other.key, item.key, t.how);
  }
  // A card of one requirement is tied to what names that requirement.
  if (!item.req) for (const t of data.ties) for (const r of scene.items) if (r.req && t.ids.includes(r.req)) {
    if (r.card === t.from && cards.has(t.to)) has(r.key, item.key, t.how);
    if (r.card === t.to && cards.has(t.from)) has(item.key, r.key, t.how);
  }
  return [...found.values()];
}

const SIDES = { left: (r, at = 0.5) => [r.x, r.y + r.h * at, -1, 0], right: (r, at = 0.5) => [r.x + r.w, r.y + r.h * at, 1, 0], top: (r, at = 0.5) => [r.x + r.w * at, r.y, 0, -1], bottom: (r, at = 0.5) => [r.x + r.w * at, r.y + r.h, 0, 1] };
function sidesFor(a, b) {
  const dx = b.x + b.w / 2 - a.x - a.w / 2;
  const dy = b.y + b.h / 2 - a.y - a.h / 2;
  const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
  return beside ? (dx > 0 ? ['right', 'left'] : ['left', 'right']) : dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}
const s = (tag, attrs, ...children) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v); e.append(...children); return e; };
function arrow(a, b, label, sides = [], ends = ['none', 'arrow'], at = []) {
  const [fa, fb] = sidesFor(a, b);
  const [x1, y1, dx1, dy1] = (SIDES[sides[0]] ?? SIDES[fa])(a, at[0]);
  const [x2, y2, dx2, dy2] = (SIDES[sides[1]] ?? SIDES[fb])(b, at[1]);
  // It bends more the further it goes. Between neighbours there is no room to bend in.
  const long = Math.hypot(x2 - x1, y2 - y1);
  const far = Math.max(Math.min(40, long * 0.5), long * 0.4);
  const d = `M${x1},${y1}C${x1 + dx1 * far},${y1 + dy1 * far} ${x2 + dx2 * far},${y2 + dy2 * far} ${x2},${y2}`;
  const on = (t) => [[x1, dx1, x2, dx2], [y1, dy1, y2, dy2]].map(([p, dp, q, dq]) => (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * (p + dp * far) + 3 * (1 - t) * t * t * (q + dq * far) + t ** 3 * q);
  const words = label ? s('text', { 'text-anchor': 'middle', dy: '0.33em' }, label) : null;
  if (words) words.along = Array.from({ length: 161 }, (_, i) => on(i / 160));
  return [
    s('path', { class: 'line', d, 'marker-end': ends[1] === 'none' ? null : 'url(#head)', 'marker-start': ends[0] === 'arrow' ? 'url(#tail)' : null }),
    ...(words ? [s('rect', { class: 'slip' }), words] : []),
    d,
  ];
}

/**
 * Where along its side of a card each of these ties ends. The ends on one side are spread, in the order of the cards
 * they come from, so that no two lines meet before they must and few cross.
 */
function spread(ties) {
  const ends = new Map();
  const at = new Map(ties.map((t) => [t, [0.5, 0.5]]));
  for (const t of ties) {
    const [a, b] = [scene.byKey.get(t.from), scene.byKey.get(t.to)];
    const sides = sidesFor(a, b);
    [[a, b], [b, a]].forEach(([mine, other], i) => {
      const key = `${mine.key} ${sides[i]}`;
      const way = ['left', 'right'].includes(sides[i]) ? other.y + other.h / 2 : other.x + other.w / 2;
      ends.set(key, [...(ends.get(key) ?? []), { t, i, way }]);
    });
  }
  for (const list of ends.values()) {
    const by = Math.min(0.14, 0.76 / list.length);
    list.sort((p, q) => p.way - q.way).forEach(({ t, i }, n) => { at.get(t)[i] = 0.5 + (n - (list.length - 1) / 2) * by; });
  }
  return at;
}

/**
 * Puts the words of every arrow in the middle of what is seen of it, so that they can be read from close by too, or as
 * near to there as they lie over no other arrow's words, over none of the cards it ties and over no name.
 */
let tied = []; // the cards that the arrows now drawn go between
function placeWords() {
  const seen = seenRect(-24 / view.k);
  const up = Math.min(4, Math.max(1, 1 / view.k));
  const put = [];
  const names = scene.boxes.filter((b) => b.band).map((b) => ({ x: b.x, y: b.y - 20 / view.k, w: Math.min(b.w, (b.title.length * 8) / view.k), h: 20 / view.k }));
  const kept = [...tied, ...names];
  for (const words of svg.querySelectorAll('text')) {
    const [w, h] = [(widthOf(words.textContent) + 14) * up, 19 * up];
    const inView = words.along.filter(([x, y]) => x > seen.x && x < seen.x + seen.w && y > seen.y && y < seen.y + seen.h);
    const spots = inView.length ? inView : words.along;
    const middle = Math.floor(spots.length / 2);
    const nearest = spots.map((spot, i) => [spot, Math.abs(i - middle)]).sort((a, b) => a[1] - b[1]).map(([spot]) => spot);
    const apart = ([x1, y1]) => !put.some((p) => Math.abs(p.x - x1) < (p.w + w) / 2 + 3 * up && Math.abs(p.y - y1) < h + 3 * up);
    const beside = ([x1, y1]) => !kept.some((r) => x1 + w / 2 > r.x && x1 - w / 2 < r.x + r.w && y1 + h / 2 > r.y && y1 - h / 2 < r.y + r.h);
    // Between neighbours a line is shorter than its words: there they lie above or under one another.
    const steps = () => { for (let n = 1; n < 12; n++) for (const way of [1, -1]) { const at = [nearest[0][0], nearest[0][1] + way * n * (h + 4 * up)]; if (apart(at)) return at; } return null; };
    const [x, y] = nearest.find((at) => apart(at) && beside(at)) ?? nearest.find(apart) ?? steps() ?? nearest[0];
    put.push({ x, y, w });
    words.setAttribute('x', x);
    words.setAttribute('y', y);
    for (const [name, value] of Object.entries({ x: x - w / 2, y: y - h / 2, width: w, height: h, rx: h / 2 })) words.previousElementSibling.setAttribute(name, value);
  }
}

/** Shows what is chosen: its ties, its place among the rest, and what can be done with it. */
function mark() {
  const item = chosen && scene.byKey.get(chosen);
  const ties = item && item.kind !== 'frame' ? tiesOf(item) : [];
  const edges = journal.now.edges;
  const near = new Set([chosen, ...ties.flatMap((t) => [t.from, t.to]), ...edges.filter((e) => e.fromNode === chosen || e.toNode === chosen || e.id === chosen).flatMap((e) => [e.fromNode, e.toNode])]);
  const about = { all: () => true, proof: (f, i) => f.counts?.length > 0 || ['picture', 'run', 'check', 'requirement'].includes(i.kind), wait: (f) => f.waiting > 0 }[lens];
  for (const [e, i] of looks) {
    e.classList.toggle('sel', i.key === chosen);
    e.classList.toggle('dim', i.kind !== 'frame' && (item && item.kind !== 'frame' ? !near.has(i.key) : !about(i.face, i)));
    // A tied card that an open stack lies over is shown above it, or its arrow would end at nothing.
    e.classList.toggle('lift', Boolean(scene.sheet && item && !i.inStack && ties.some((t) => t.from === i.key || t.to === i.key)));
    if (i.kind !== 'frame') e.setAttribute('aria-pressed', String(i.key === chosen));
  }
  const marker = (id, d, refX) => s('marker', { id, viewBox: '0 0 9 9', markerWidth: 7, markerHeight: 7, refX, refY: 4.5, orient: 'auto' }, s('path', { d }));
  const parts = [s('defs', {}, marker('head', 'M0,0L9,4.5L0,9z', 8), marker('tail', 'M9,0L0,4.5L9,9z', 1))];
  for (const e of edges) {
    const [a, b] = [scene.byKey.get(e.fromNode), scene.byKey.get(e.toNode)];
    if (!a || !b) continue;
    const [line, ...rest] = arrow(a, b, e.label, [e.fromSide, e.toSide], [e.fromEnd ?? 'none', e.toEnd ?? 'arrow']);
    const d = rest.pop();
    const nameOf = (i) => i.face?.title || i.node?.label || 'a frame';
    const g = s('g', { class: `hand${e.id === chosen ? ' sel' : ''}`, 'data-edge': e.id, tabindex: '0', role: 'button', 'aria-label': `arrow from ${nameOf(a)} to ${nameOf(b)}${e.label ? `: ${e.label}` : ''}` }, s('path', { class: 'grip', d }), line, ...rest);
    parts.push(g);
  }
  const words = [];
  const ends = spread(ties);
  tied = ties.length ? [...near].map((k) => scene.byKey.get(k)).filter((i) => i && i.kind !== 'frame') : [];
  // The lines run under the cards they tie, so that what is read is never crossed, and faintly over the others, since
  // they have nothing to do with those. Their words lie over all.
  const over = (list) => list.map((r) => `M${r.x},${r.y}h${r.w}v${r.h}h${-r.w}z`).join('');
  const lines = s('g', { mask: tied.length ? 'url(#beside)' : null });
  if (tied.length) {
    const all = { x: scene.board.x - 2000, y: scene.board.y - 2000, width: scene.board.w + 4000, height: scene.board.h + 4000 };
    const others = scene.sheet ? [] : scene.items.filter((i) => i.kind !== 'frame' && !near.has(i.key));
    parts[0].append(s('mask', { id: 'beside', maskUnits: 'userSpaceOnUse', ...all }, s('rect', { ...all, fill: '#fff' }), s('path', { fill: '#777', d: over(others) }), s('path', { fill: '#000', d: over(tied) })));
    parts.push(lines);
  }
  for (const t of ties) {
    const [line, slip, text] = arrow(scene.byKey.get(t.from), scene.byKey.get(t.to), t.n > 1 ? `${t.how} · ${t.n}` : t.how, [], undefined, ends.get(t));
    const of = { 'data-from': t.from, 'data-to': t.to, 'data-how': t.how };
    lines.append(s('g', { class: 'tie', ...of }, line));
    words.push(s('g', { class: 'words', ...of }, slip, text));
  }
  parts.push(...words);
  const had = document.activeElement?.closest?.('.hand')?.dataset.edge;
  svg.replaceChildren(...parts);
  placeWords();
  if (had) svg.querySelector(`[data-edge="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  tools();
}

function select(key) {
  if (asked && key !== chosen) { asked = null; for (const i of scene.all) i.face = faceOf(i); draw(); }
  chosen = key;
  const item = key && scene.byKey.get(key);
  if (item && (item.node?.new || item.isNew) && editable()) {
    // It has been seen: that is no change of the board's to undo.
    const ref = data.cards[item.card].ref ?? data.cards[item.card].file;
    journal.amend((doc) => ({ ...doc, nodes: doc.nodes.map((n) => (n.id === item.key ? without(n, 'new') : n.new?.includes?.(ref) ? clean({ ...n, new: n.new.filter((r) => r !== ref) }) : n)) }));
    saver.soon(false);
    refresh();
    return;
  }
  mark();
}
const clean = (n) => (n.new?.length ? n : without(n, 'new'));

function openStack(key, keep = true) {
  const item = scene.byKey.get(key);
  if (item?.kind !== 'stack') return;
  opened = { key, back: opened?.back ?? { ...aim() } };
  chosen = null;
  refresh();
  if (keep) { fit(); els.get(scene.sheet.items[0].key)?.focus({ preventScroll: true }); }
}
function closeStack(back = true) {
  if (!opened) return;
  const { key, back: was } = opened;
  opened = null;
  if (chosen?.startsWith('in:')) chosen = null;
  refresh();
  if (back) take(was, true);
  els.get(key)?.focus({ preventScroll: true });
}

/** The name an item goes by in a link and in a search: a requirement's id, a card's, or a product's. */
const nameOf = (item) => item.req ?? item.card ?? (item.board ? `product:${item.board.id}` : undefined);
/** Goes to a card or a requirement wherever it is on the board, opening the stack it lies in. False when it is not on it. */
function goTo(id) {
  const req = states && data.features.some((f) => f.requirements.some((r) => r.id === id)) ? id : data.features.flatMap((f) => f.requirements).some((r) => r.id === id) ? id : null;
  const card = KIND === 'studio' ? null : req ? Object.values(data.cards).find((c) => c.page && data.features.some((f) => f.path === c.file && f.requirements.some((r) => r.id === req)))?.id : data.cards[id]?.id ?? Object.values(data.cards).find((c) => c.ref === id || (c.file === id && !c.of && c.kind !== 'item'))?.id;
  let item = scene.all.find((i) => i.key === id || i.key === `product:${id}` || i.key === `board:${id}` || (i.board && nameOf(i) === id)) ?? (req && scene.items.find((i) => i.req === req)) ?? (card && scene.items.find((i) => i.card === card && !i.req));
  if (!item && card) {
    const stack = scene.items.find((i) => i.kind === 'stack' && i.stack.includes(card));
    if (!stack) return false;
    if (opened?.key !== stack.key) openStack(stack.key, false);
    item = scene.byKey.get(`in:${card}`);
  } else if (item && opened && !item.inStack) closeStack(false);
  if (!item) return false;
  asked = null;
  go(item.key);
  if (req && !item.req) { asked = req; refresh(); }
  return true;
}

// ---------- opening ----------

function openItem(item) {
  const c = data.cards[item.card];
  if (item.kind === 'stack') return openStack(item.key);
  if (item.kind === 'product') { location.href = addressOf(`products/${item.board.id}`); return undefined; }
  if (item.kind === 'board') { location.href = addressOf(item.name); return undefined; }
  if (item.kind === 'note') return editNote(item);
  if (item.kind === 'frame' || item.kind === 'gone' || item.kind === 'other') return undefined;
  if (item.kind === 'link') { if (/^https?:/i.test(item.node.url ?? '')) window.open(item.node.url, '_blank', 'noopener'); return undefined; }
  if (item.kind === 'mockup') { window.open(c.url, '_blank', 'noopener'); return undefined; }
  if (['question', 'proposal', 'research'].includes(item.kind)) return showFile(c);
  if (['picture', 'run'].includes(item.kind)) return showRun(c);
  window.open(item.kind === 'check' ? `${c.route}#how-it-is-validated` : item.req ? `${c.route}#requirements` : c.route, '_blank', 'noopener');
  return undefined;
}
function panel(title, path, ...content) {
  $('panel')?.remove();
  const back = document.activeElement;
  const close = () => { $('panel')?.remove(); back?.focus?.({ preventScroll: true }); };
  const e = el('section', { id: 'panel', role: 'region', 'aria-label': title }, el('div', {}, el('div', {}, el('h2', {}, title), path ? el('p', { class: 'path' }, path) : null), el('button', { class: 'btn', onclick: close }, 'Close')), ...content);
  e.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } });
  document.body.append(e);
  e.querySelector('button').focus();
  return e;
}
async function showFile(c) {
  const pre = el('pre', { tabindex: '0' }, '…');
  panel(c.title, c.file, pre);
  try { pre.textContent = (await ask(`/canvas/file.json?path=${encodeURIComponent(c.file)}`)).text; } catch (e) { pre.textContent = `The file could not be read: ${e.message}`; }
}
async function showRun(c) {
  const box = el('div', { class: 'in' }, el('p', {}, el('a', { href: `${c.route}#results`, target: '_blank', rel: 'noopener' }, `The page that asks for it: ${data.cards[c.of].title}`)));
  panel(c.title, c.ref, box);
  for (const row of checksOf(c)) {
    box.append(el('p', {}, `${row.state}${row.text ? ` · ${row.text}` : ''}`), ...row.checks.flatMap((k) => (k.result?.names ?? []).map((n) => el('p', {}, `${k.result.run}, ${String(k.result.date ?? '').slice(0, 10)}: ${n.outcome}${n.detail ? `. ${n.detail}` : ''}`))));
  }
  if (c.kind !== 'picture') return;
  try {
    const { run, views } = await viewsOf(c);
    if (!views.length) box.append(el('p', {}, 'No picture has been made of it yet.'));
    for (const v of views) box.append(el('figure', {}, el('a', { href: pictureUrl('/results', run, v.full), target: '_blank', rel: 'noopener' }, el('img', { src: pictureUrl('/results', run, v.thumb), alt: v.label, loading: 'lazy' })), el('figcaption', {}, [v.label, ...v.failures.map((x) => `${x.rule}: ${x.detail}`)].join(' · '))));
  } catch (e) { box.append(el('p', {}, `The pictures could not be read: ${e.message}`)); }
}

// ---------- changing a board ----------

/** Works the board out again and draws it: after the pages, the runs or the document have changed. The view stays. */
function refresh() {
  build();
  draw();
  counts();
  apply();
}
/** Lets the cards go to their new places in sight, so that it is seen what went where. */
function gently(what) {
  world.classList.add('settling');
  what();
  clearTimeout(gently.over);
  gently.over = setTimeout(() => world.classList.remove('settling'), 320);
}
/** A change of the owner's: one step to undo, saved a moment later. */
function change(doc, merge = null) {
  if (!editable() || !journal.change(doc, merge)) return false;
  saver.soon(true);
  refresh();
  return true;
}
function undo(way) {
  if (!editable() || !journal[way]()) return;
  saver.soon(true);
  gently(refresh);
  say(way === 'undo' ? 'Undone.' : 'Done again.');
}

const todayIs = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let boardChanged = null; // when the file was last written, by anyone

/** Whether an item can be given another place: it has a reference, or is something put on the board by hand. */
const movable = (item) => Boolean(item && editable() && (item.node || (item.inStack && !item.fixed)));

/** Puts an item's top left corner somewhere. A frame carries what is in it; a card leaves the stack it was in. */
function place(item, x, y, merge = null) {
  if (item.inStack) {
    const c = data.cards[item.card];
    const node = { id: journal.now.nodes.some((n) => n.id === (c.ref ?? c.file)) ? newId() : c.ref ?? c.file, ...nodeForCard(c), x: Math.round(x), y: Math.round(y), width: item.w, height: item.h };
    const ref = c.ref ?? c.file;
    const nodes = journal.now.nodes.map((n) => (Array.isArray(n.stack) && n.stack.includes(ref) ? { ...clean({ ...n, new: (n.new ?? []).filter((r) => r !== ref) }), stack: n.stack.filter((r) => r !== ref) } : n));
    if (chosen === item.key) chosen = node.id;
    change({ ...journal.now, nodes: [...nodes, node] });
    return node.id;
  }
  change(moveBy(journal.now, carried(journal.now, item.key), x - item.x, y - item.y), merge);
  return item.key;
}
const centre = () => { const r = seenRect(); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
/** A place at the middle of the view that covers nothing already there. */
function freeAt(w, h) {
  const c = centre();
  for (let i = 0; i < 400; i++) {
    const ring = Math.ceil((Math.sqrt(i + 1) - 1) / 2);
    const turn = i * 2.4;
    const r = { x: Math.round(c.x - w / 2 + Math.cos(turn) * ring * 90), y: Math.round(c.y - h / 2 + Math.sin(turn) * ring * 70), w, h };
    if (!scene.items.some((o) => o.kind !== 'frame' && r.x < o.x + o.w + 12 && o.x < r.x + w + 12 && r.y < o.y + o.h + 12 && o.y < r.y + h + 12)) return r;
  }
  return { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) };
}
function put(node, w, h) {
  const at = freeAt(w, h);
  const id = newId();
  chosen = id;
  change(addNode(journal.now, { id, ...node, x: at.x, y: at.y, width: w, height: h }));
  bringIn(id);
  return scene.byKey.get(id);
}
function addNote() {
  const item = put({ type: 'text', text: '', changed: todayIs() }, 260, 160);
  editNote(item);
}
function addFrame() {
  put({ type: 'group', label: 'A frame' }, 700, 480);
  focusName();
}
function editNote(item) {
  if (!editable()) return;
  if (chosen !== item.key) select(item.key);
  const text = els.get(item.key).querySelector('textarea');
  text.readOnly = false;
  text.focus();
}
document.addEventListener('input', (e) => {
  const card = e.target.closest?.('.card.note');
  if (card) change(setNode(journal.now, card.dataset.key, { text: e.target.value, changed: todayIs() }), `text:${card.dataset.key}`);
});
document.addEventListener('focusout', (e) => { if (e.target.closest?.('.card.note') && e.target.tagName === 'TEXTAREA') { e.target.readOnly = true; journal.settleStep(); } });

function startArrow(item) { mode = { kind: 'arrow', key: item.key }; prompt(); }
function endArrow(target) {
  const from = mode.key;
  mode = null;
  prompt();
  if (!target?.node || target.key === from) { say(target ? 'An arrow ends at a card with a place of its own, a note or a frame.' : 'No arrow was drawn.'); return; }
  const id = newId();
  chosen = id;
  change(addEdge(journal.now, { id, fromNode: from, toNode: target.key }));
  focusName();
}
function startMove(item) {
  mode = { kind: 'move', key: item.key, item: { ...item } };
  if (item.inStack) closeStack();
  prompt();
}
function endMove(at) {
  const { item } = mode;
  mode = null;
  prompt();
  const key = place(item, at.x - item.w / 2, at.y - item.h / 2);
  select(key);
  els.get(key)?.focus({ preventScroll: true });
}
function prompt() {
  viewEl.classList.toggle('placing', Boolean(mode));
  const old = $('prompt');
  if (!mode) { old?.remove(); return; }
  const text = mode.kind === 'move' ? 'Press where it goes. Enter puts it at the middle of the view, Escape leaves it.' : 'Press what the arrow points to, or Tab to it and press Enter. Escape draws none.';
  old?.remove();
  $('said').append(el('p', { id: 'prompt', role: 'status', class: 'loud' }, text, el('button', { class: 'btn', onclick: () => { mode = null; prompt(); } }, 'Leave it')));
  if (mode.kind === 'move') viewEl.focus({ preventScroll: true });
}

function removeChosen() {
  const item = scene.byKey.get(chosen);
  if (!item && !journal.now.edges.some((e) => e.id === chosen)) return;
  if (item && !removable(item)) return;
  const id = chosen;
  chosen = null;
  change(remove(journal.now, [id]));
  viewEl.focus({ preventScroll: true });
}
/** What the site lays out is taken off by taking away its page; what was put on by hand, by hand. */
const removable = (item) => Boolean(item?.node && editable() && (KIND === 'own' || ['note', 'frame', 'gone', 'link', 'other', 'requirement'].includes(item.kind) || !boardHas(item)));
const boardHas = (item) => boardOf(BOARD).frames.some((f) => f.groups.some((g) => g.cards.includes(item.card))) && scene.items.find((i) => i.card === item.card && !i.req)?.key === item.key;

function resize(item, dw, dh, merge = null) {
  change(setNode(journal.now, item.key, { width: Math.max(80, Math.round(item.node.width + dw)), height: Math.max(60, Math.round(item.node.height + dh)) }), merge);
}
const sizable = (item) => Boolean(item?.node && editable() && ['note', 'frame', 'mockup'].includes(item.kind));

function tidyFrame(id) {
  const board = boardOf(BOARD);
  gently(() => change(tidy(board, journal.now, id, helpFor(board, journal.now))));
  say(`${board.frames.find((f) => f.id === id).title} is laid out afresh. Undo puts it back.`);
}

// ---------- saving ----------

const saver = {
  base: null, saved: null, read: false, byHand: false, busy: false, problem: null, timer: 0, since: null, turns: 0,
  dirty() { return this.saved !== journal.now; },
  /** Saves when there is a pause, and at the latest a second after the first change that is not saved. */
  soon(byHand, after = 350) {
    if (!editable()) return;
    this.byHand ||= byHand;
    this.since ??= Date.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), Math.min(after, Math.max(0, this.since + Math.max(1000, after) - Date.now())));
    status();
  },
  async save(keepalive = false) {
    if (this.busy || this.asking || locked.why || !this.dirty()) {
      // A change taken back before it was saved leaves nothing of the owner's to ask about, or to warn of.
      if (!this.dirty()) Object.assign(this, { byHand: false, since: null, problem: null });
      status();
      return;
    }
    this.busy = true;
    this.since = null;
    this.turns += 1;
    const doc = journal.now;
    const byHand = this.byHand;
    this.byHand = false;
    try {
      const body = JSON.stringify({ base: this.base, doc });
      const { version } = await ask(boardUrl(), { method: 'PUT', body, keepalive: keepalive && body.length < 60_000 });
      Object.assign(this, { base: version, saved: doc, problem: null });
      boardChanged = new Date().toISOString();
    } catch (e) {
      this.byHand ||= byHand;
      if (e.status === 409) { this.busy = false; this.meet(e.body.board); return; }
      this.problem = e.message === 'Failed to fetch' ? 'the site does not answer' : e.message;
    }
    this.busy = false;
    if (this.dirty()) this.soon(false, this.problem ? 1500 : 100);
    status();
  },
  /** The file has changed since it was read. What the owner did is not lost, nor is what the file holds. */
  meet(theirs) {
    let doc = null;
    let why = theirs.error ?? null;
    if (!why && theirs.version) try { doc = docOf(theirs.doc); } catch (e) { why = e.message; }
    if (!this.byHand || !this.dirty()) {
      if (doc) this.take(theirs, doc);
      else if (theirs.version) this.leave(theirs, `its file cannot be read: ${why}`);
      else if (KIND === 'own') this.leave(theirs, 'its file is gone');
      else { this.base = null; this.saved = null; this.soon(false, 50); }
      return;
    }
    this.asking = true;
    status();
    const mine = journal.now;
    const done = (then) => () => { this.asking = false; dialog.close(); dialog.remove(); then(); status(); };
    const dialog = el('dialog', { id: 'conflict' },
      // The words have the focus, so that what is being typed as this opens answers nothing.
      el('h2', { tabindex: '-1', autofocus: true }, 'This board was changed somewhere else'),
      el('p', {}, theirs.version
        ? why ? `Its file has changed since you opened it, and cannot be read as a board: ${why}. Your changes are not saved. Keeping yours writes over what the file holds, and that is then gone.` : 'Its file has changed since you opened it, by an agent or in another window. Nothing has been written over. Keep one now; Undo brings back the other.'
        : 'Its file is gone. Your changes are not saved.'),
      el('div', { class: 'row' },
        el('button', { class: 'btn on', id: 'keep-mine', onclick: done(() => {
          this.base = theirs.version ?? null;
          if (doc) { journal.now = doc; journal.change(mine); }
          this.byHand = true; this.saved = null;
          refresh(); this.save();
        }) }, 'Keep mine'),
        el('button', { class: 'btn', id: 'keep-theirs', onclick: done(() => {
          if (doc) this.take(theirs, doc); else if (!theirs.version && KIND === 'own') { this.byHand = false; location.href = '/canvas/'; } else this.leave(theirs, theirs.version ? `its file cannot be read: ${why}` : 'its file is gone');
        }) }, theirs.version ? "Keep the file's" : 'Leave it gone')));
    // It goes only when it is answered. A browser closes one on a second Escape whatever is said to the first.
    dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
    dialog.addEventListener('cancel', (e) => e.preventDefault());
    dialog.addEventListener('close', () => { if (this.asking && dialog.isConnected) dialog.showModal(); });
    document.body.append(dialog);
    dialog.showModal();
  },
  /** Takes what the file holds. What was on the board before it is one step back. */
  take(theirs, doc) {
    this.base = theirs.version;
    if (this.read) journal.change(doc); else journal = new Journal(doc);
    this.read = true;
    this.saved = doc;
    this.byHand = false;
    this.problem = null;
    boardChanged = theirs.changed ?? boardChanged;
    if (locked.by === 'file') lock(null);
    refresh();
    if (this.dirty()) this.soon(false);
  },
  /** Leaves the file as it is, since it cannot be read. When it can be again, what it holds is taken. */
  leave(theirs, why) {
    this.base = theirs.version ?? null;
    this.saved = journal.now;
    this.byHand = false;
    this.problem = null;
    lock(why, 'file');
    refresh();
  },
};
/** Shows that the board cannot be changed, and why; or, with no reason, that it can be again. */
function lock(why, by = null) {
  if (locked.why === why) return;
  Object.assign(locked, { why, by });
  furnish();
}
addEventListener('beforeunload', (e) => { if (data?.local && saver.byHand && saver.dirty()) { saver.save(true); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && saver.byHand) saver.save(); });

function status() {
  if (!data) return;
  const words = $('saved');
  const loud = $('unsaved');
  if (!data.local) { words.textContent = ''; return; }
  if (KIND === 'studio') return;
  words.textContent = locked.why ? '' : saver.asking ? 'Not saved' : saver.problem ? 'Not saved' : saver.busy || saver.dirty() ? 'Saving…' : 'Saved';
  if (saver.problem && !locked.why) {
    const text = `Your last change is not saved: ${saver.problem}. It is tried again until it is.`;
    if (!loud) $('said').prepend(el('p', { id: 'unsaved', role: 'alert', class: 'loud' }, text)); else if (loud.textContent !== text) loud.textContent = text;
  } else loud?.remove();
}

// ---------- finding ----------

const plain = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** What can be found or put on a board: every card, and every requirement by its id. */
function search(q, { only = null, limit = 30 } = {}) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const upper = q.trim().toUpperCase();
  const out = [];
  const add = (id, title, small, rank) => out.push({ id, title, small, rank });
  const match = (text) => { const t = plain(text); return words.every((w) => t.includes(w)); };
  const here = (id) => (only ? only(id) : true);
  for (const c of KIND === 'studio' && !only ? [] : Object.values(data.cards)) {
    if (!here(c.id)) continue;
    const exact = [c.ref, c.number].some((x) => x && x.toUpperCase() === upper);
    if (exact || match(`${c.title} ${c.ref ?? ''} ${c.number ?? ''}`)) add(c.id, c.title, [KINDS[c.kind], c.ref ?? c.file].filter(Boolean).join(' · '), exact ? 0 : c.page ? 2 : plain(c.title).startsWith(plain(q)) ? 3 : 4);
  }
  for (const f of KIND === 'studio' && !only ? [] : data.features) for (const r of f.requirements) if (here(r.id, f)) {
    const exact = r.id === upper;
    if (exact || (upper.length > 2 && r.id.startsWith(upper)) || (words.length && match(r.text))) add(r.id, r.text, `requirement · ${r.id}`, exact ? 0 : 5);
  }
  if (KIND === 'own') for (const b of data.boards.filter((x) => x.file && here(`product:${x.id}`) && match(`${x.title} ${x.id}`))) add(`product:${b.id}`, b.title, `${KINDS.product} · ${b.file}`, 1);
  if (KIND === 'studio' && !only) for (const i of scene.items) if (match(`${i.face.title} ${i.board?.id ?? ''}`)) add(i.key, i.face.title, KINDS[i.kind], 1);
  return out.sort((a, b) => a.rank - b.rank).slice(0, limit);
}
let onBoard = null;
/** Whether a card or a requirement is on this board, itself or in a stack. */
function isHere(id) {
  if (!onBoard || onBoard.scene !== scene) {
    const cards = new Set(scene.items.flatMap((i) => (i.stack ?? (i.card && !i.req ? [i.card] : []))));
    const files = new Set([...cards].map((c) => data.cards[c]).filter((c) => c.page).map((c) => c.file));
    onBoard = { scene, ids: new Set([...cards, ...scene.items.filter((i) => i.board).map(nameOf), ...scene.items.filter((i) => i.req).map((i) => i.req), ...data.features.filter((f) => files.has(f.path)).flatMap((f) => f.requirements.map((r) => r.id))]) };
  }
  return onBoard.ids.has(id);
}
/** Where a card is laid out, when it is not on this board: the first board that holds it. */
function elsewhere(id) {
  const c = data.cards[id] ?? Object.values(data.cards).find((x) => x.page && data.features.some((f) => f.path === x.file && f.requirements.some((r) => r.id === id)));
  return c?.on[0] ?? null;
}

/** A field with what it finds beneath it: arrow keys go through the list, Enter takes the first or the one gone to. */
function finder(input, listEl, look_, take) {
  let at = -1;
  const show = () => {
    const found = input.value.trim() ? look_(input.value) : [];
    at = -1;
    input.classList.toggle('none', Boolean(input.value.trim()) && !found.length);
    listEl.replaceChildren(...(input.value.trim() ? found.length ? found.map((r) => el('li', {}, el('button', { type: 'button', 'data-id': r.id, onclick: () => take(r) }, r.title, el('small', {}, r.small)))) : [el('p', {}, 'Nothing has that name or id.')] : []));
    listEl.hidden = !input.value.trim();
    return found;
  };
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => {
    const buttons = [...listEl.querySelectorAll('button')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[at]?.classList.remove('at');
      at = Math.max(-1, Math.min(buttons.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      buttons[at]?.classList.add('at');
      buttons[at]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const found = show();
      (listEl.querySelectorAll('button')[Math.max(0, at)] ?? null)?.click();
      if (!found.length) say('Nothing has that name or id.');
    }
  });
  return show;
}

/** Asks for a card to put on this board, or for a picture from the mockups. */
function addCard(pictures = false) {
  const input = el('input', { type: 'text', 'aria-label': pictures ? 'Find a mockup' : 'Find a card', placeholder: pictures ? 'The name of a mockup or a picture' : 'A title or an id' });
  const listEl = el('ul', { class: 'found' });
  const take = (r) => {
    const product = data.boards.find((b) => r.id === `product:${b.id}`);
    const c = data.cards[r.id] ?? (product && { kind: 'product', file: product.file });
    const page = c ?? Object.values(data.cards).find((x) => x.page && data.features.some((f) => f.path === x.file && f.requirements.some((q) => q.id === r.id)));
    const size = c ? sizeOfKind(c.kind) : sizeOfKind('requirement');
    dialog.close();
    const item = put(nodeForCard(page, c ? null : r.id), size.w, size.h);
    els.get(item.key)?.focus({ preventScroll: true });
    say(`${r.title} is on the board.`);
  };
  const only = (id) => { const c = data.cards[id]; return c ? !c.fixed && (!pictures || c.kind === 'mockup') : !pictures; };
  const dialog = el('dialog', { id: 'adding' }, el('h2', {}, pictures ? 'Add a picture from the mockups' : 'Add a card'), input, listEl, el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => dialog.close() }, 'Close')));
  const find = pictures ? () => Object.values(data.cards).filter((c) => c.kind === 'mockup' && plain(`${c.title} ${c.file}`).includes(plain(input.value.trim()))).sort((a, b) => Number(Boolean(b.picture)) - Number(Boolean(a.picture))).slice(0, 40).map((c) => ({ id: c.id, title: c.title, small: c.file })) : (q) => search(q, { only });
  finder(input, listEl, find, take);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  if (pictures) { const show = () => { listEl.hidden = false; listEl.replaceChildren(...find('').map((r) => el('li', {}, el('button', { type: 'button', 'data-id': r.id, onclick: () => take(r) }, r.title, el('small', {}, r.small))))); if (!listEl.children.length) listEl.append(el('p', {}, 'There are no mockups yet.')); }; show(); }
}

// ---------- the boards of one's own ----------

/** Asks for one thing: a name, or only a yes. `doIt` may refuse with the reason, which is shown. */
function askFor({ title, text = '', name = null, label = 'The name of the board', yes, doIt }) {
  const input = name === null ? null : el('input', { type: 'text', value: name, maxlength: '80', 'aria-label': label });
  const problem = el('p', { class: 'problem', role: 'alert', hidden: true });
  const run = async () => {
    try { await doIt(input?.value.trim()); dialog.close(); } catch (e) { problem.textContent = e.message.replace(/^./, (c) => c.toUpperCase()); problem.hidden = false; }
  };
  const dialog = el('dialog', { id: 'asking' }, el('h2', {}, title), text ? el('p', {}, text) : null, input, problem, el('div', { class: 'row' }, el('button', { class: 'btn on', id: 'yes', onclick: run }, yes), el('button', { class: 'btn', onclick: () => dialog.close() }, 'Cancel')));
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  if (input) input.select(); else dialog.querySelectorAll('button')[1].focus();
}
const makeBoard = async (name, doc) => {
  try { await ask(boardUrl(name), { method: 'PUT', body: JSON.stringify({ base: null, doc }) }); } catch (e) { throw e.status === 409 && !/already$/.test(e.message) ? new Error(`there is a board named ${name} already`) : e; }
  location.href = addressOf(name);
};
const newBoard = () => askFor({ title: 'A new board', name: '', yes: 'Make it', doIt: (name) => makeBoard(name, emptyDoc()) });
const copyBoard = () => askFor({
  title: 'A copy to work on', text: 'It has the same frames and cards, and is yours to change. The open items stay behind: they have no name of their own.', name: `${boardOf(BOARD).title}, a copy`, yes: 'Make the copy',
  doIt: (name) => makeBoard(name, copyOf(scene)),
});
const renameBoard = (from) => askFor({
  title: 'Rename the board', name: from, yes: 'Rename it',
  doIt: async (name) => {
    if (name === from) return;
    if (from === BOARD && saver.dirty()) await saver.save();
    await ask(boardUrl(from), { method: 'POST', body: JSON.stringify({ name }) });
    try { const was = localStorage.getItem(`canvas:view:${from}`); if (was) localStorage.setItem(`canvas:view:${name}`, was); } catch { /* none kept */ }
    if (from === BOARD) { saver.byHand = false; location.replace(addressOf(name)); } else await readPages(`board:${name}`);
  },
});
const deleteBoard = (name) => askFor({
  title: `Delete ${name}?`, text: 'Its notes, frames, arrows and places are deleted from the computer. The cards on it are not touched. This cannot be undone here.', yes: 'Delete it',
  doIt: async () => {
    const { version } = await ask(boardUrl(name));
    if (version) await ask(boardUrl(name), { method: 'DELETE', body: JSON.stringify({ base: version }) });
    try { localStorage.removeItem(`canvas:view:${name}`); } catch { /* none kept */ }
    if (name === BOARD) { saver.byHand = false; saver.saved = journal.now; location.replace('/canvas/'); } else { chosen = null; await readPages(); }
  },
});

// ---------- the controls ----------

const button = (label, onclick, attrs = {}) => el('button', { class: 'btn', type: 'button', onclick, ...attrs }, label);
const turns = { fail: null, wait: null };

/** The first line: how many requirements fail and how many things wait, and the way to each. */
function counts() {
  const boards = KIND === 'studio' ? data.boards : KIND === 'product' ? [boardOf(BOARD)] : [];
  const cards = KIND === 'own' ? scene.items.flatMap((i) => (i.board ? cardsOfBoard(i.board) : (i.stack ?? (i.card && !i.req ? [i.card] : [])).map((id) => data.cards[id]))) : boards.flatMap(cardsOfBoard);
  const failing = new Set([...cards.filter((c) => c.page).flatMap((c) => statusesOf(c.file)), ...scene.items.filter((i) => i.req).map((i) => states?.byReq.get(i.req)).filter(Boolean)].filter((x) => x.state === 'fail').map((x) => x.id)).size;
  const waiting = new Set(waitsOn(cards).map((c) => c.id)).size;
  const f = $('fails');
  f.textContent = !states ? 'Reading the runs…' : failing ? `${unread() ? 'At least ' : ''}${failing} failing` : unread() ? 'Failing: unknown' : 'None failing';
  f.title = unread() && !failing ? 'Results could not be read, so whether any requirement fails is not known' : 'Requirements that fail. Press to go to the next card with one';
  f.className = `btn${failing ? ' fails' : ''}`;
  f.disabled = !failing;
  const w = $('waits');
  w.textContent = waiting ? `${waiting} wait${waiting === 1 ? 's' : ''} for you` : 'Nothing waits for you';
  w.title = 'Questions, proposals and open items that wait for your answer. Press to go to the next one';
  w.className = `btn${waiting ? ' waits' : ''}`;
  w.disabled = !waiting;
  const runs = $('runs');
  const said = states?.unknown ? 'No results could be read, so every state from a run is shown as unknown.' : states?.problems.length ? `Some results could not be read, and what they would say is unknown: ${states.problems.join('; ')}.` : '';
  if (said && !runs) $('said').append(el('p', { id: 'runs', role: 'status', title: states.unknown ?? '' }, said)); else if (said) { runs.textContent = said; runs.title = states.unknown ?? ''; } else runs?.remove();
}
/** The cards a count is made of, in the order they are gone to: on the board, and in the stacks. */
function next(what) {
  const is = what === 'fail'
    ? (i) => (['product', 'requirement'].includes(i.kind) || data.cards[i.card]?.page) && i.face.failing
    : (i) => i.face.waiting > 0 && i.kind !== 'stack';
  const inStack = (id) => { const c = data.cards[id]; return what === 'fail' ? c.page && statusesOf(c.file).some((x) => x.state === 'fail') : c.waits; };
  const line = inReadingOrder(scene.items.filter((i) => i.kind !== 'frame')).flatMap((i) => (i.kind === 'stack' ? i.stack.filter(inStack).map((id) => ({ id, stack: i.key })) : is(i) ? [{ id: i.key }] : []));
  if (!line.length) return;
  const at = line[(line.findIndex((x) => x.id === turns[what]) + 1) % line.length];
  turns[what] = at.id;
  if (at.stack) goTo(at.id); else { if (opened) closeStack(false); go(at.id); }
}

let said = 0;
/** Says something once, for the eye and the ear. */
function say(text) {
  let e = $('word');
  if (!e) { e = el('p', { id: 'word', role: 'status' }); $('said').append(e); }
  e.textContent = text;
  clearTimeout(said);
  said = setTimeout(() => $('word')?.remove(), 5000);
}

let toolsFor = null;
/** The controls at the foot: what can be done with the board, and with what is chosen. */
function tools() {
  $('undo').disabled = !journal.past.length;
  $('redo').disabled = !journal.future.length;
  const item = chosen && scene.byKey.get(chosen);
  const edge = !item && chosen ? journal.now.edges.find((e) => e.id === chosen) : null;
  const sig = JSON.stringify([chosen, item?.kind, Boolean(edge), editable(), movable(item), removable(item)]);
  if (sig === toolsFor) {
    if ($('name')) fill($('name'), (item ? item.node.label : edge.label) ?? '');
    return;
  }
  toolsFor = sig;
  const box = $('chosen');
  if (!item && !edge) { box.replaceChildren(); return; }
  const live = () => scene.byKey.get(item?.key ?? '');
  const parts = [];
  if (item && !['frame', 'gone', 'other'].includes(item.kind)) parts.push(button(item.kind === 'note' ? 'Write' : 'Open', () => openItem(live()), item.kind === 'note' && !editable() ? { hidden: true } : {}));
  if (movable(item)) parts.push(button('Move', () => startMove(live()), { title: 'Then press where it goes. The arrow keys move it too' }));
  if (item?.node && editable()) parts.push(button('Arrow to…', () => startArrow(live())));
  if (sizable(item)) parts.push(...[['Wider', 40, 0], ['Narrower', -40, 0], ['Taller', 0, 40], ['Shorter', 0, -40]].map(([t, w, h]) => button(t, () => resize(live(), w, h, `size:${item.key}`))));
  if (editable() && (item?.kind === 'frame' || edge)) {
    const now = item ? item.node.label : edge.label;
    parts.push(el('label', {}, item ? 'Name' : 'Label', el('input', { id: 'name', type: 'text', value: now ?? '', maxlength: '200', oninput: (e) => (item ? change(setNode(journal.now, item.key, { label: e.target.value }), `name:${item.key}`) : change(setEdge(journal.now, edge.id, { label: e.target.value }), `name:${edge.id}`)) })));
  }
  if (item?.kind === 'board') parts.push(button('Rename', () => renameBoard(item.name)), button('Delete', () => deleteBoard(item.name)));
  if (item && KIND !== 'studio' && !['note', 'frame', 'stack', 'gone', 'other', 'link'].includes(item.kind)) parts.push(button('Copy a link', () => copyLink(live())));
  if (removable(item) || (edge && editable())) parts.push(button('Remove', removeChosen));
  box.replaceChildren(...parts);
}
const focusName = () => { const n = $('name'); n?.focus(); n?.select(); };
async function copyLink(item) {
  const link = new URL(addressOf(BOARD, nameOf(item)), location.href).href;
  try { await navigator.clipboard.writeText(link); say('The link is copied.'); } catch { askFor({ title: 'A link to this card', name: link, label: 'The link', yes: 'Close', doIt: () => {} }); }
}

function tidyMenu() {
  const board = boardOf(BOARD);
  const dialog = el('dialog', { id: 'tidying' }, el('h2', {}, 'Lay a frame out afresh'), el('p', {}, 'Its cards go back into their groups, and those that are gone are taken away. No other frame changes.'),
    el('div', { class: 'row' }, ...board.frames.map((f) => button(f.title, () => { dialog.close(); tidyFrame(f.id); }, { 'data-frame': f.id })), button('Cancel', () => dialog.close())));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** The page around the board. */
function furnish() {
  const board = KIND === 'product' ? boardOf(BOARD) : null;
  const name = KIND === 'studio' ? data.title : board?.title ?? BOARD;
  document.title = `${KIND === 'studio' ? 'The canvas' : name} · ${data.title}`;
  const input = el('input', { id: 'find', type: 'text', placeholder: 'Find a title or an id   /', 'aria-label': 'Find a card by its title or an id', autocomplete: 'off', spellcheck: 'false' });
  const listEl = el('ul', { class: 'found', id: 'found', hidden: true });
  const can = editable();
  document.body.replaceChildren(
    el('header', {},
      el('nav', { 'aria-label': 'Where this board is' }, ...(KIND === 'studio' ? [el('a', { href: '/' }, 'The pages')] : [el('a', { href: '/canvas/' }, 'All boards'), ...(board?.route ? [' · ', el('a', { href: board.route }, 'Its page')] : [])])),
      el('h1', {}, KIND === 'studio' ? `The canvas: ${name}` : name),
      el('button', { id: 'fails', class: 'btn', onclick: () => next('fail') }),
      el('button', { id: 'waits', class: 'btn', onclick: () => next('wait') }),
      el('span', { id: 'saved', role: 'status' }),
      el('div', { class: 'seg', role: 'group', 'aria-label': 'Lens' }, ...[['all', 'Everything'], ['proof', 'Proof'], ['wait', 'Waiting on me']].map(([id, text]) => el('button', { class: `btn${id === lens ? ' on' : ''}`, 'data-lens': id, 'aria-pressed': String(id === lens), onclick: () => setLens(id) }, text))),
      el('div', { class: 'finder' }, input, listEl)),
    el('div', { id: 'said' }),
    el('div', { id: 'tools', role: 'toolbar', 'aria-label': 'The board' },
      el('div', {}, button('See all', fit, { title: 'Shift and 1' }), button('−', () => stepBy(1 / 1.25), { 'aria-label': 'Further away', title: '-' }), button('+', () => stepBy(1.25), { 'aria-label': 'Closer', title: '+' })),
      el('div', KIND === 'studio' || !can ? { hidden: true } : {}, button('Undo', () => undo('undo'), { id: 'undo', title: 'Ctrl and Z' }), button('Redo', () => undo('redo'), { id: 'redo', title: 'Ctrl, Shift and Z' })),
      el('div', {}, ...(KIND === 'studio' ? data.local ? [button('New board', newBoard, { id: 'new-board' })] : []
        : !can ? []
          : KIND === 'product' ? [button('Add a note', addNote), button('Tidy…', tidyMenu), button('Copy to a board of my own', copyBoard)]
            : [button('Add a card', () => addCard()), button('Add a note', addNote), button('Add a frame', addFrame), button('Add a picture', () => addCard(true)), button('Rename', () => renameBoard(BOARD)), button('Delete the board', () => deleteBoard(BOARD))])),
      el('div', { id: 'chosen' })),
    viewEl, mini,
    el('div', { id: 'key', 'aria-label': 'What the signs mean' }, ...[['pass', '✓'], ['fail', '✕'], ['not run', '○'], ['no check', '–'], ['unknown', '?']].map(([t, m]) => el('span', {}, el('i', { class: `m ${t.replace(' ', '-')}`, 'aria-hidden': 'true' }, m), t)), ...(data.boards.some((b) => waitsOn(cardsOfBoard(b)).length) ? [el('span', {}, el('span', { class: 'count w' }, 'waits'), 'for you')] : [])),
    el('div', { id: 'away', role: 'status', hidden: true }, el('p', {}, 'No card is in view.'), button('Back to the cards', () => { fit(); viewEl.focus({ preventScroll: true }); })));
  viewEl.tabIndex = -1;
  toolsFor = null;
  if (!data.local) $('said').append(el('p', { id: 'looking' }, `For looking only. The pages were read on ${new Date(data.readAt).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}.`));
  if (data.local && locked.why) $('said').append(el('p', { id: 'locked', role: 'alert', class: 'loud' }, `This board is shown as it is and cannot be changed here: ${locked.why}. Nothing is written over it.`));
  const find = (q) => {
    const here = search(q, { only: KIND === 'studio' ? null : isHere });
    const others = here.length > 12 ? [] : search(q, { only: (id) => (KIND === 'studio' || !isHere(id)) && elsewhere(id) }).slice(0, 12).map((r) => { const b = elsewhere(r.id); return { ...r, to: addressOf(`products/${b}`, r.id), small: `${r.small} · on the board of ${data.boards.find((x) => x.id === b).title}` }; });
    return [...here, ...others];
  };
  const show = finder(input, listEl, find, (r) => {
    listEl.hidden = true;
    if (r.to) { location.href = r.to; return; }
    input.value = '';
    goTo(r.id);
  });
  input.addEventListener('focus', show);
  input.closest('.finder').addEventListener('focusout', (e) => { if (!input.closest('.finder').contains(e.relatedTarget)) listEl.hidden = true; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; listEl.hidden = true; viewEl.focus({ preventScroll: true }); e.stopPropagation(); } });
}
function setLens(id) {
  lens = id;
  for (const b of document.querySelectorAll('[data-lens]')) { b.classList.toggle('on', b.dataset.lens === id); b.setAttribute('aria-pressed', String(b.dataset.lens === id)); }
  select(null);
}

// ---------- the hand ----------

const at = (e) => { const r = viewEl.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };
const fingers = new Map();
let pinch = null;
let press = null;

viewEl.addEventListener('pointerdown', (e) => {
  tabbing = false;
  halt();
  if (e.target.closest('button') || (e.target.tagName === 'TEXTAREA' && !e.target.readOnly)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  viewEl.setPointerCapture(e.pointerId);
  if (fingers.size === 2) { press = null; pinch = grip(); return; }
  if (e.button > 1) return;
  if (document.activeElement?.tagName === 'TEXTAREA' || document.activeElement?.tagName === 'INPUT') document.activeElement.blur();
  const card = e.target.closest('.card, .frame.own');
  const item = card && looks.get(card);
  const edge = e.target.closest('.hand')?.dataset.edge ?? null;
  press = { id: e.pointerId, px: e.clientX, py: e.clientY, x: view.x, y: view.y, item, edge, corner: Boolean(e.target.closest('.corner')), pan: spare || e.button === 1 || Boolean(mode) || !movable(item), moved: false };
  e.preventDefault();
});
viewEl.addEventListener('pointermove', (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) {
    const now = grip();
    view.x += now.x - pinch.x;
    view.y += now.y - pinch.y;
    zoom(view.k * now.far / pinch.far, now.x, now.y);
    pinch = now;
    return;
  }
  if (!press || press.id !== e.pointerId) return;
  const dx = e.clientX - press.px;
  const dy = e.clientY - press.py;
  if (!press.moved && Math.hypot(dx, dy) < 5) return;
  if (!press.moved) { press.moved = true; if (press.pan) viewEl.classList.add('pan'); else hold(press); }
  if (press.pan) { view.x = press.x + dx; view.y = press.y + dy; apply(); } else drag(press, dx / view.k, dy / view.k);
});
const release = (e) => {
  fingers.delete(e.pointerId);
  if (pinch) { if (fingers.size < 2) pinch = null; press = null; return; }
  if (!press || press.id !== e.pointerId) return;
  const p = press;
  press = null;
  viewEl.classList.remove('pan');
  if (p.moved) { if (!p.pan) drop(p, e.type === 'pointercancel'); return; }
  if (e.type === 'pointercancel' || e.button !== 0) return;
  if (mode?.kind === 'move') { endMove(at(e)); return; }
  if (mode?.kind === 'arrow') { endArrow(p.item); return; }
  if (p.edge) { select(p.edge); return; }
  if (!p.item) { if (opened && !e.target.closest?.('#sheet')) closeStack(); else select(null); return; }
  els.get(p.item.key)?.focus({ preventScroll: true });
  const again = pressed && pressed.key === p.item.key && performance.now() - pressed.at < 500;
  pressed = again ? null : { key: p.item.key, at: performance.now() };
  if (again) openItem(scene.byKey.get(p.item.key) ?? p.item); else select(p.item.key);
};
let pressed = null;
viewEl.addEventListener('pointerup', release);
viewEl.addEventListener('pointercancel', release);
function grip() {
  const [a, b] = [...fingers.values()];
  const r = viewEl.getBoundingClientRect();
  return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top, far: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}

/** Takes hold of a card or a frame, with all that a frame carries. */
function hold(p) {
  p.keys = p.item.inStack ? new Set([p.item.key]) : carried(journal.now, p.item.key);
  p.from = new Map([...p.keys].map((k) => [k, scene.byKey.get(k)]).filter(([, i]) => i).map(([k, i]) => [k, { x: i.x, y: i.y, w: i.w, h: i.h }]));
  for (const k of p.from.keys()) els.get(k).classList.add('held');
}
function drag(p, dx, dy) {
  for (const [k, r] of p.from) {
    const i = scene.byKey.get(k);
    if (!i) continue;
    if (p.corner) { i.w = Math.max(80, r.w + dx); i.h = Math.max(60, r.h + dy); } else { i.x = r.x + dx; i.y = r.y + dy; }
    px(els.get(k), i);
    if (p.corner) break;
  }
  mark();
}
function drop(p, cancelled) {
  for (const k of p.from.keys()) els.get(k)?.classList.remove('held');
  const i = scene.byKey.get(p.item.key);
  const was = p.from.get(p.item.key);
  const to = { x: i.x, y: i.y, w: i.w, h: i.h };
  Object.assign(i, was);
  if (cancelled || (p.item.inStack && middleIn(to, scene.sheet))) { refresh(); return; }
  if (p.corner) resize(i, to.w - was.w, to.h - was.h); else { const key = place(i, to.x, to.y); if (chosen !== key && !p.item.inStack) refresh(); }
}

viewEl.addEventListener('wheel', (e) => {
  if (e.target.tagName === 'TEXTAREA' && !e.target.readOnly && !e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const step = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? viewEl.clientHeight : 1;
  if (e.ctrlKey || e.metaKey) {
    const r = viewEl.getBoundingClientRect();
    // A wheel turns in steps of a hundred and a pinch in ones: each comes closer at a pace the eye can follow.
    zoom(view.k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * step)) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.004)), e.clientX - r.left, e.clientY - r.top);
    return;
  }
  halt();
  view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * step;
  view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * step;
  apply();
}, { passive: false });
// The page itself is never zoomed by a pinch that begins on a control.
document.addEventListener('wheel', (e) => { if (e.ctrlKey && !e.target.closest?.('#panel, dialog')) e.preventDefault(); }, { passive: false });

function miniTo(e) {
  const r = mini.getBoundingClientRect();
  const m = miniScale();
  look((e.clientX - r.left) / m.s + m.x, (e.clientY - r.top) / m.s + m.y, view.k);
}
mini.addEventListener('pointerdown', (e) => { mini.setPointerCapture(e.pointerId); miniTo(e); });
mini.addEventListener('pointermove', (e) => { if (e.buttons) miniTo(e); });

// ---------- the keyboard ----------

addEventListener('keydown', (e) => {
  tabbing = e.key === 'Tab';
  pressed = null; // two presses with a key between them are not one press made twice
  const ctrl = e.ctrlKey || e.metaKey;
  const t = e.target;
  if (document.querySelector('dialog[open]')) return;
  if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); $('find').focus(); $('find').select(); return; }
  if (t.tagName === 'TEXTAREA' && !t.readOnly) { if (e.key === 'Escape') { t.blur(); t.closest('.card').focus({ preventScroll: true }); } return; }
  if (t.tagName === 'INPUT') { if (t.id === 'name' && (e.key === 'Enter' || e.key === 'Escape')) { journal.settleStep(); const back = chosen; t.blur(); (els.get(back) ?? svg.querySelector(`[data-edge="${CSS.escape(back ?? '')}"]`))?.focus({ preventScroll: true }); } return; }
  if (t.closest?.('#panel')) return;
  const card = t.closest?.('.card, .frame.own');
  const item = card && looks.get(card);
  const edge = t.closest?.('.hand')?.dataset.edge;
  const stop = () => e.preventDefault();
  if (ctrl && e.key.toLowerCase() === 'z') { stop(); undo(e.shiftKey ? 'redo' : 'undo'); return; }
  if (ctrl && e.key.toLowerCase() === 'y') { stop(); undo('redo'); return; }
  if (e.key === 'Escape') {
    if (mode) { mode = null; prompt(); } else if (chosen) select(null); else if (opened) closeStack();
    return;
  }
  if (e.key === 'Enter' && mode?.kind === 'move') { stop(); endMove(centre()); return; }
  if (e.key === 'Enter' && mode?.kind === 'arrow' && item) { stop(); endArrow(item); return; }
  if (e.code === 'Digit1' && e.shiftKey && !ctrl) { stop(); fit(); return; }
  if (e.code === 'Digit2' && e.shiftKey && !ctrl) { stop(); if (chosen && scene.byKey.has(chosen)) go(chosen); return; }
  if (ctrl || e.altKey) return;
  if (e.key === '/') { stop(); $('find').focus(); $('find').select(); return; }
  if (e.key === '+' || e.key === '=') { stop(); stepBy(1.25); return; }
  if (e.key === '-' || e.key === '_') { stop(); stepBy(1 / 1.25); return; }
  if (e.key === ' ' && t.tagName !== 'BUTTON') { stop(); if (!e.repeat) { spare = true; if (item) select(item.key); else if (edge) select(edge); } return; }
  if (e.key === 'Enter' && item) { stop(); if (chosen === item.key) openItem(item); else select(item.key); return; }
  if (e.key === 'Enter' && edge) { stop(); if (chosen === edge) focusName(); else select(edge); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && t.tagName !== 'BUTTON') { stop(); removeChosen(); return; }
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!way || t.tagName === 'BUTTON') return;
  stop();
  const it = chosen && !mode ? scene.byKey.get(chosen) : null;
  if (movable(it) && !it.inStack) {
    const step = e.shiftKey ? 100 : 20;
    place(it, it.x + way[0] * step, it.y + way[1] * step, `move:${it.key}`);
    bringIn(it.key);
    els.get(it.key)?.focus({ preventScroll: true });
    return;
  }
  if (it && !movable(it) && editable()) say(it.kind === 'item' ? 'An open item always lies in its group: it has no name of its own to be found by.' : it.kind === 'stack' ? 'A stack lies in its group. Open it to take a card out.' : 'Press Move to take this card out of its stack.');
  const { x, y, k } = aim();
  take({ k, x: x - way[0] * 90, y: y - way[1] * 90 }, true);
});
addEventListener('keyup', (e) => { if (e.key === ' ') spare = false; });
addEventListener('blur', () => { spare = false; });
addEventListener('resize', () => { if (isWhole()) fit(false); else apply(); });

// ---------- what changes while the board is open ----------

async function readPages(goto = null) {
  data = await ask('/canvas/data.json');
  resolve = resolver(data);
  faces.clear();
  if (states) states = statesOf(data.features, states);
  if (KIND === 'product' && !boardOf(BOARD)) { if (!locked.why) lock('this product is no longer in the pages', 'pages'); return; }
  if (locked.by === 'pages') lock(null);
  refresh();
  // The place that a new card was given is kept from now on, as every other's is.
  if (data.local && KIND !== 'studio' && saver.dirty()) saver.soon(false);
  if (goto) go(goto);
}
async function follow() {
  const turn = saver.turns;
  try {
    const now = await ask(`/canvas/now.json${KIND === 'studio' ? '' : `?board=${encodeURIComponent(BOARD)}`}`);
    if (now.version !== data.version && !press) await readPages();
    const mine = turn === saver.turns && !saver.busy && !saver.asking && !press;
    if (mine && data.local && KIND !== 'studio' && now.board !== undefined && now.board !== saver.base && !(now.board === null && saver.base === null)) {
      if (saver.dirty() && !locked.why) saver.save(); // the save finds out, and asks which to keep
      else {
        const theirs = now.board === null ? { version: null } : await ask(boardUrl());
        if (turn === saver.turns && (locked.why || !saver.dirty()) && theirs.version !== saver.base) {
          saver.meet(theirs);
          if (theirs.version && !locked.why) say('The file of this board has changed, and this is what it holds.');
        }
      }
    }
    $('lost')?.remove();
  } catch {
    if (!$('lost') && !saver.problem) $('said').append(el('p', { id: 'lost', role: 'status' }, 'The site does not answer. What is shown may be out of date.'));
  }
}
function every(ms, what) { const run = async () => { await what(); setTimeout(run, ms); }; setTimeout(run, ms); }

async function start() {
  const reading = ask('/canvas/data.json');
  const board = KIND === 'studio' ? Promise.resolve(null) : reading.then((d) => (d.local ? ask(boardUrl()).catch((e) => ({ error: e.message, none: true })) : null));
  data = await reading;
  resolve = resolver(data);
  const theirs = await board;
  const message = (text) => document.body.replaceChildren(el('main', { style: 'padding: 40px' }, el('p', {}, text), el('p', {}, el('a', { href: '/canvas/' }, 'All boards'))));
  if (KIND === 'product' && !boardOf(BOARD)) { message(`There is no board for ${BOARD.slice(9)}.`); return; }
  if (KIND === 'own' && !theirs?.version) { message(data.local ? `There is no board named ${BOARD}.` : 'There is no such board here.'); return; }
  if (theirs?.version) {
    saver.base = theirs.version;
    boardChanged = theirs.changed;
    try {
      if (theirs.error) throw new Error(theirs.error);
      journal = new Journal(docOf(theirs.doc));
      Object.assign(saver, { saved: journal.now, read: true });
    } catch (e) { Object.assign(locked, { why: `its file cannot be read: ${e.message}`, by: 'file' }); }
  } else if (theirs?.none) Object.assign(locked, { why: theirs.error, by: 'file' }); else saver.read = true;
  furnish();
  build();
  draw();
  counts();
  paint();
  const card = params.get('card');
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem(viewKey)); } catch { /* none kept */ }
  if (card && goTo(card)) { /* it is in the middle of the view */ } else if (kept && [kept.x, kept.y, kept.k].every(Number.isFinite)) look(kept.x, kept.y, kept.k); else fit(false);
  if (card && !chosen) say(`${card} is not on this board.`);
  if (data.local && saver.dirty() && KIND !== 'studio') saver.soon(false, 50); // the first opening keeps every place
  status();
  document.documentElement.dataset.ready = 'board';
  await readRuns();
  refresh();
  paint();
  document.documentElement.dataset.ready = 'all';
  if (!data.built) every(1500, follow);
  every(data.built ? 60_000 : 20_000, async () => { if (await readRuns() && !press) refresh(); });
}
start().catch((e) => { document.body.replaceChildren(el('main', { style: 'padding: 40px' }, el('p', { role: 'alert' }, `The canvas could not be drawn: ${e.message}.`), el('p', {}, el('a', { href: '/' }, 'The pages')))); throw e; });
