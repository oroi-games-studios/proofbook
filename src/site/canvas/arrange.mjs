// Where each card of a board lies. The site lays a board out once; from then on the board's file holds the places and
// this module only adds to them: a new card takes a free place in its group, and nothing that has a place is moved.
// No browser and no Node here, so the layout is tested as it runs.
//
// A board is laid out for being seen whole on one screen. Its names are drawn at a size that can be read from there, so
// each box is given room above it for its name at that size (`band`), and the frames are made as tall as shows the most.

/** Outside "What it does", a group with more cards than this that have no place of their own is one stack. */
export const STACK_OVER = 12;
export const GAP = 20;
export const PAD = 18;
const FRAME_GAP = 80;
/** The screen a board is laid out for: what a 1920 by 1080 one leaves beside the controls, with room to grow. */
const SCREEN = { w: 1640, h: 750 };
/** The size of each name on that screen, in pixels. */
export const PX = { frame: 18, group: 14, under: 12.5 };
export const LINE = 1.15;
/** A board grows, and is then seen smaller. What cannot be drawn over its own box, as a group's name can, has room for it. */
const HEAD = 1.3;

/** How large each kind of card is. A size never depends on the distance, so coming closer moves nothing. */
export function sizeOfKind(kind) {
  if (['feature', 'module', 'capability', 'strategy'].includes(kind)) return { w: 320, h: 280 };
  if (kind === 'product') return { w: 340, h: 240 };
  if (kind === 'picture' || kind === 'mockup') return { w: 280, h: 240 };
  if (kind === 'stack') return { w: 320, h: 220 };
  return { w: 280, h: 200 };
}
/**
 * How large a stack is on a board seen whole at `k`. It stands for many cards, so its name and its counts can be read
 * from there as a group's name can, and on a large board it needs more room for them.
 */
export function stackSize(k) {
  const least = sizeOfKind('stack');
  return { w: Math.round(Math.max(least.w, (74 * HEAD) / k + 30)), h: Math.round(Math.max(least.h, STACK.fixed + (STACK.lines * HEAD) / k)) };
}
/** The height of a stack: its edges, and two lines of its name over two of its counts. */
const STACK = { fixed: 40, lines: 2 * 12.5 * 1.1 + 2 * 12 * 1.35 };
/** The largest its words can be drawn, as a multiple of their size, and still stay in it. */
export const mostInStack = ({ h }) => (h - STACK.fixed) / STACK.lines;

export const hit = (a, b, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;
export const middleIn = (a, box) => a.x + a.w / 2 >= box.x && a.x + a.w / 2 <= box.x + box.w && a.y + a.h / 2 >= box.y && a.y + a.h / 2 <= box.y + box.h;
export const rectOf = (n) => ({ x: n.x, y: n.y, w: n.width, h: n.height });
/** The box around all of these; null around nothing. */
export function around(rects) {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

// ---------- names ----------

/** About how wide a bold line is, never less than a browser makes it, so that a name always has the room it needs. */
export function textWidth(text, px) {
  let em = 0;
  for (const c of String(text)) em += /[iljtfrI.,:;'!|()[\] ]/.test(c) ? 0.38 : /[mwMW@%]/.test(c) ? 0.96 : /[A-ZÁÐÉÍÓÚÝÞÆÖ0-9]/.test(c) ? 0.72 : 0.6;
  return em * px;
}
/** The lines a text takes at a width, broken between words. */
export function linesOf(text, px, width) {
  let lines = 1;
  let at = 0;
  for (const word of String(text).split(/\s+/)) {
    const w = textWidth(word, px);
    const space = at ? textWidth(' ', px) : 0;
    if (at && at + space + w > width) { lines += 1; at = 0; }
    lines += Math.ceil(w / width) - 1;
    at += (at ? space : 0) + Math.min(w, width);
  }
  return lines;
}
export const longestWord = (text, px) => Math.max(...String(text).split(/\s+/).map((w) => textWidth(w, px)));
/** The narrowest box a name fits above in at most so many lines. */
function widthFor(text, px, lines) {
  let w = longestWord(text, px);
  while (linesOf(text, px, w) > lines) w += px;
  return w;
}

// ---------- a group ----------

/** As many columns as keep a group about as wide as it is tall. */
export function columnsFor(n, { w, h }) {
  let best = 1;
  let off = Infinity;
  for (let c = 1; c <= n; c++) {
    const d = Math.abs(c * (w + GAP) - Math.ceil(n / c) * (h + GAP));
    if (d < off) { off = d; best = c; }
  }
  return best;
}
const span = (n, side) => n * side + (n - 1) * GAP + 2 * PAD;
const cellOf = (sizes) => ({ w: Math.max(...sizes.map((s) => s.w)), h: Math.max(...sizes.map((s) => s.h)) });

/** The room a name needs above a box, in lines at the size it has when the board is seen at `k`. */
const bandFor = (names, w, k) => (names.reduce((sum, [text, px]) => sum + linesOf(text, px / k, w) * px, 0) * LINE + 6) / k;
const namesOf = (group) => [...(group.under ? [[group.under, PX.under]] : []), [group.title, PX.group]];

/**
 * A group's box for these cards, with the room its name needs above it. `room` is the width there is for it, where that
 * is given, and `lean` how much wider or narrower than square it is made.
 */
function groupShape(group, k, cols = null) {
  const { room = Infinity, lean = 1 } = group;
  const sizes = group.stacked ? [stackSize(k), ...(group.beside ?? [])] : group.sizes;
  const cell = cellOf(sizes);
  const inRoom = Math.max(1, Math.floor((room - 2 * PAD + GAP) / (cell.w + GAP)));
  const c = cols ?? Math.max(1, Math.min(inRoom, sizes.length, Math.round(columnsFor(sizes.length, cell) * lean)));
  const names = group.plain ? [] : namesOf(group);
  const w = Math.max(span(c, cell.w), ...names.map(([text, px]) => Math.min(room, widthFor(text, px / k, 2))));
  return { w, h: span(Math.ceil(sizes.length / c), cell.h), band: names.length ? bandFor(names, w, k) : 0, cell, cols: c };
}
/** The n-th place in a box. */
const slot = (box, cell, cols, i) => ({ x: box.x + PAD + (i % cols) * (cell.w + GAP), y: box.y + PAD + Math.floor(i / cols) * (cell.h + GAP), ...cell });

// ---------- a board laid out afresh ----------

/**
 * Boxes put one after another where they make the whole no wider than it must be, then furthest to the left, then
 * highest: so they read down and then across, and no column stands half empty.
 */
function pack(sizes, height) {
  const put = [];
  let wide = 0;
  for (const s of sizes) {
    const xs = [0, ...put.map((p) => p.x + p.w + GAP)].sort((a, b) => a - b);
    const ys = [0, ...put.map((p) => p.y + p.h + GAP / 2)].sort((a, b) => a - b);
    let best = null;
    for (const x of xs) {
      if (best && Math.max(wide, x + s.w) >= best.wide) continue;
      const y = ys.find((at) => (at === 0 || at + s.h <= height) && !put.some((p) => hit(p, { x, y: at, ...s }, 0)));
      if (y !== undefined) best = { x, y, wide: Math.max(wide, x + s.w) };
    }
    put.push({ x: best.x, y: best.y, w: s.w, h: s.h });
    wide = best.wide;
  }
  return { put, w: wide, h: Math.max(0, ...put.map((p) => p.y + p.h)) };
}

/** Two groups or more under one name, one after another, are laid in a box of their own. */
function unitsOf(groups) {
  const units = [];
  for (const g of groups) {
    const last = units.at(-1);
    if (g.under && last?.under === g.under) last.groups.push(g); else units.push({ under: g.under ?? null, groups: [g] });
  }
  return units;
}
const top = (band) => Math.max(band, PAD);

/** What a young product has little of and an old one much is given two cards' width, or it would grow into one long column. */
const ROOM = { what: span(2, 320) + 2 * PAD, know: span(2, 280) + 2 * PAD };

/** A frame's groups in a height: {boxes, blocks} with each its place in the frame, and the frame's width and height. */
function layFrame(frame, k, height) {
  const units = unitsOf(frame.groups).map((u) => {
    if (u.groups.length === 1) { const s = groupShape(u.groups[0], k); return { ...s, group: u.groups[0] }; }
    const groups = u.groups.map((g) => ({ ...g, under: null }));
    const shapes = groups.map((g) => groupShape(g, k));
    const name = widthFor(u.under, PX.group / k, 2);
    const p = pack(shapes.map((s) => ({ w: s.w, h: top(s.band) + s.h })), height - 2 * PAD - HEAD * (PX.group * LINE + 6) / k);
    const w = Math.max(p.w + 2 * PAD, name);
    return { w, h: p.h + PAD, band: bandFor([[u.under, PX.group]], w, k / HEAD), under: u.under, inner: shapes.map((s, i) => ({ ...s, group: groups[i], x: p.put[i].x + PAD, y: p.put[i].y + top(s.band) })) };
  });
  const p = pack(units.map((u) => ({ w: u.w, h: top(u.band) + u.h })), height - PAD);
  const boxes = [];
  const blocks = [];
  units.forEach((u, i) => {
    const at = { x: p.put[i].x + PAD, y: p.put[i].y + top(u.band), w: u.w, h: u.h, band: u.band };
    if (!u.inner) { boxes.push({ group: u.group, cell: u.cell, cols: u.cols, ...at }); return; }
    blocks.push({ under: u.under, ...at });
    for (const s of u.inner) boxes.push({ group: s.group, cell: s.cell, cols: s.cols, x: at.x + s.x, y: at.y + s.y, w: s.w, h: s.h, band: s.band });
  });
  return { boxes, blocks, inner: p.w + 2 * PAD, w: Math.max(p.w + 2 * PAD, widthFor(frame.title, PX.frame / k, 2), ROOM[frame.id] ?? span(1, 280)), h: p.h + PAD };
}

/** The least height worth trying for these groups: that of the highest one. In less they would lie in one long row. */
const leastHeight = (groups, k) => Math.max(300, ...groups.map((g) => { const s = groupShape({ ...g, under: null }, k); return s.h + top(s.band) + PAD; }));

/** The frames in rows, at the height that shows the board largest; `rows` is how many rows may be tried. */
function layBoard(frames, rows) {
  const at = (k, height, perRow) => {
    const laid = frames.map((f) => layFrame(f, k, height));
    const out = [];
    let y = 0;
    let width = 0;
    for (let i = 0; i < frames.length; i += perRow) {
      const row = laid.slice(i, i + perRow);
      const h = Math.max(...row.map((l) => l.h), 260);
      const band = Math.max(...row.map((l, j) => bandFor([[frames[i + j].title, PX.frame]], l.w, k)));
      y += band;
      let x = 0;
      row.forEach((l, j) => { out.push({ frame: frames[i + j], ...l, x, y, h, band }); x += l.w + FRAME_GAP; });
      width = Math.max(width, x - FRAME_GAP);
      y += h + FRAME_GAP / 2;
    }
    const tall = y - FRAME_GAP / 2;
    return { out, w: width, h: tall, k: Math.min(1, SCREEN.w / width, SCREEN.h / tall) };
  };
  const best = (k) => {
    const least = leastHeight(frames.flatMap((f) => f.groups), k);
    let found = null;
    for (let r = 1; r <= rows; r++) {
      let worse = 0;
      for (let h = least; worse < 10; h *= 1.07) {
        const l = at(k, h, Math.ceil(frames.length / r));
        if (!found || l.k > found.k * 1.001) { found = l; worse = 0; } else worse += 1;
      }
    }
    return found;
  };
  return settled(best);
}
/** The room for the names depends on how large the board is seen, and that on the room: a few turns settle it. */
function settled(best) {
  let k = 0.5;
  let found = best(k);
  for (let turn = 0; turn < 10 && !(found.k >= k && found.k < k * 1.04); turn++) { k = Math.min(1, found.k < k ? found.k * 0.995 : (k + found.k) / 2); found = best(k); }
  return found;
}

// ---------- a board and its file ----------

const site = (frame, group) => `site:${frame}${group === undefined ? '' : `/${group}`}`;
export const isSite = (node) => node.type === 'group' && String(node.id).startsWith('site:');
const isFrame = (n) => isSite(n) && !n.id.includes('/');
/** A box around the groups under one name: "site:way/=To decide". */
const isBlock = (n) => isSite(n) && n.id.includes('/=');
const isBox = (n) => isSite(n) && !isFrame(n) && !isBlock(n);
/** Which group a box of the site's is for: "site:way/high" and a second one, "site:way/high+2", are both way/high's. */
const groupId = (node) => node.id.replace(/\+\d+$/, '');
const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) });
const boxNode = (id, label, r, extra = {}) => ({ id, type: 'group', ...round(r), label, band: Math.round(r.band), ...extra });
const withBand = (n) => ({ x: n.x, y: n.y - (n.band ?? 0), w: n.width, h: n.height + (n.band ?? 0) });
/** The nodes of a frame's boxes, with the frame's corner at `at`. */
const nodesOf = (laid, id, at) => [
  ...laid.blocks.map((b) => boxNode(site(id, `=${b.under}`), b.under, { ...b, x: b.x + at.x, y: b.y + at.y })),
  ...laid.boxes.map((b) => boxNode(site(id, b.group.id), b.group.title, { ...b, x: b.x + at.x, y: b.y + at.y }, b.group.under ? { under: b.group.under } : {})),
];

/**
 * A board with a place for every card: what the file holds is kept, and what it lacks is added.
 *
 * `board` is a board of cards.mjs's reader, `doc` its file's {nodes, edges}. `help` says of a card its size
 * (`sizeOf(id)`), its node when none is there yet (`nodeFor(id)`), whether it can have a place at all (`isFixed(id)`),
 * and which node of the file is which card (`placed`, a Map from a card to its node).
 *
 * Gives the document with what was added, and what is drawn: `frames`, `boxes`, `spots` (a Map from a card to its
 * place), `stacks` and `added` (the nodes this call gave a place, which the caller saves).
 */
export function settle(board, doc, help, { rows = 1 } = {}) {
  const nodes = [...doc.nodes];
  const added = new Set();
  const spots = new Map();
  const stacks = [];
  const fresh = !nodes.some(isSite);
  const put = (node) => { const i = nodes.findIndex((n) => n.id === node.id); if (i < 0) nodes.push(node); else nodes[i] = node; added.add(node.id); return node; };
  // What a card may not cover: every card and note with a place.
  const taken = nodes.filter((n) => n.type !== 'group').map(rectOf);
  for (const [id, n] of help.placed) spots.set(id, rectOf(n));

  // Each group with what is placed, what is not, and whether that makes a stack.
  const plan = board.frames.map((f) => ({
    id: f.id, title: f.title,
    groups: f.groups.map((g) => {
      const loose = g.cards.filter((id) => !help.placed.has(id));
      const stacked = f.id !== 'what' && f.stacks !== false && loose.length > STACK_OVER;
      return { ...g, plain: g.plain && f.groups.length === 1, frame: f.id, loose, stacked, known: nodes.find((n) => n.id === site(f.id, g.id)) };
    }),
  }));
  const groups = plan.flatMap((f) => f.groups);
  const spotFor = (id, r, isNew) => {
    const place = { x: Math.round(r.x), y: Math.round(r.y), ...help.sizeOf(id) };
    spots.set(id, place);
    taken.push(place);
    if (!help.isFixed(id)) put({ ...help.nodeFor(id), ...round(place), ...(isNew ? { new: true } : {}) });
  };
  const stackIn = (g, r) => {
    const place = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    taken.push(place);
    stacks.push({ id: `${g.frame}/${g.id}`, title: g.title, short: g.short ?? g.title, under: g.under ?? null, cards: g.loose, ...place });
  };

  const missing = plan.filter((f) => !nodes.some((n) => n.id === site(f.id)));
  if (missing.length) {
    const laid = layBoard(missing.map((f) => ({
      ...f, groups: f.groups.filter((g) => g.loose.length).map((g) => ({ ...g, sizes: g.loose.map(help.sizeOf) })),
    })), rows);
    // A frame the file does not hold goes to the right of the rest, so that it covers nothing.
    const rest = fresh ? null : around(nodes.filter(isSite).map(rectOf));
    for (const f of laid.out) {
      const at = { x: f.x + (rest ? rest.x + rest.w + FRAME_GAP : 0), y: f.y + (rest ? rest.y : 0) };
      put(boxNode(site(f.frame.id), f.frame.title, { ...at, w: f.w, h: f.h, band: f.band }));
      for (const n of nodesOf(f, f.frame.id, at)) put(n);
      for (const b of f.boxes) {
        const box = { x: b.x + at.x, y: b.y + at.y, w: b.w, h: b.h };
        const g = groups.find((x) => x.frame === f.frame.id && x.id === b.group.id);
        if (g.stacked) { stackIn(g, slot(box, b.cell, 1, 0)); continue; }
        g.left = [...g.loose];
        for (let i = 0; g.left.length; i++) {
          const r = slot(box, b.cell, b.cols, i);
          if (r.y + r.h > box.y + box.h) break; // something put there first is in the way of the rest: they find a place below
          if (!taken.some((t) => hit(t, r))) spotFor(g.left.shift(), r, false);
        }
      }
    }
  }

  // What the file lacked: a free place in its group, or more room for the group where there is some.
  const node = (id) => nodes.find((n) => n.id === id);
  const blockOf = (g) => (g.under ? node(site(g.frame, `=${g.under}`)) : null);
  const boxesOf = (g) => nodes.filter((n) => isBox(n) && groupId(n) === site(g.frame, g.id));
  const within = (n, c) => middleIn(rectOf(n), rectOf(c));
  /** Whether a box, or the box around it, can reach down to `bottom` with no other in the way. */
  const canReach = (c, bottom) => isFrame(c) || c.y + c.height >= bottom + PAD
    || !nodes.some((n) => (isBox(n) || isBlock(n)) && n.id !== c.id && !within(n, c) && hit(withBand(n), withBand({ ...c, height: bottom + PAD - c.y })));
  const reach = (c, bottom) => {
    if (c.y + c.height < bottom + PAD) put({ ...c, height: Math.round(bottom + PAD - c.y) });
    if (isBlock(c)) { const f = node(c.id.split('/')[0]); reach(f, Math.max(bottom + PAD, c.y + c.height)); }
  };
  const holderOf = (box, g) => { const b = blockOf(g); return b && within(box, b) ? b : node(site(g.frame)); };
  const freeIn = (box, cell) => {
    const cols = Math.max(1, Math.floor((box.width - 2 * PAD + GAP) / (cell.w + GAP)));
    for (let i = 0; ; i++) {
      const r = slot(box, cell, cols, i);
      if (r.y + r.h > box.y + box.height) return null;
      if (!taken.some((t) => hit(t, r))) return r;
    }
  };
  /** The place of a stack in a box it was laid in before: as large as it was, or as the box has room for. */
  const stackPlace = (g) => {
    const [w, h] = g.known?.stackSize ?? [];
    const want = w > 0 && h > 0 ? { w, h } : stackSize(scaleOf(nodes));
    const least = sizeOfKind('stack');
    for (const box of boxesOf(g)) {
      const fits = { w: Math.max(least.w, Math.min(want.w, box.width - 2 * PAD)), h: Math.max(least.h, Math.min(want.h, box.height - 2 * PAD)) };
      const r = freeIn(box, fits) ?? freeIn(box, least);
      if (r) return r;
    }
    return roomFor(g, want, 1);
  };
  /**
   * A free place for one more of a group's cards. With none left in its box, the box is made larger, or the group is
   * given another where that leaves the frame lower by more than a row, since a taller board is seen smaller.
   */
  const roomFor = (g, cell, waiting) => {
    for (const box of boxesOf(g)) { const r = freeIn(box, cell); if (r) return r; }
    const row = cell.h + GAP;
    const foot = (bottom) => { const f = node(site(g.frame)); return Math.max(f.y + f.height, bottom + PAD); };
    let larger = null;
    for (const box of boxesOf(g)) {
      const taller = { ...box, height: box.height + row };
      const holder = holderOf(box, g);
      const clear = !nodes.some((n) => (isBox(n) || (isBlock(n) && n.id !== holder.id)) && n.id !== box.id && hit(withBand(n), withBand(taller)));
      const r = clear && within(box, node(site(g.frame))) && canReach(holder, taller.y + taller.height) && freeIn(taller, cell);
      if (!r) continue;
      const cols = Math.max(1, Math.floor((box.width - 2 * PAD + GAP) / (cell.w + GAP)));
      larger = { foot: foot(box.y + box.height + Math.ceil(waiting / cols) * row), make() { put(taller); reach(holder, taller.y + taller.height); return r; } };
      break;
    }
    const other = anotherBox(g, cell, waiting, foot);
    return (!larger || (other && other.foot + row < larger.foot) ? other : larger)?.make() ?? null;
  };
  /** Where another box for a group's cards would lie: {foot, make}, with how low its frame then reaches. */
  const anotherBox = (g, cell, waiting, foot) => {
    const k = scaleOf(nodes);
    for (const c of [blockOf(g), node(site(g.frame))].filter(Boolean)) {
      const names = { ...g, plain: false, stacked: false, under: isBlock(c) ? null : g.under, sizes: Array(waiting).fill(cell) };
      const most = Math.max(1, Math.floor((c.width - 4 * PAD + GAP) / (cell.w + GAP)));
      const shapeOf = (cols) => {
        const shape = groupShape(names, k, Math.min(most, cols));
        const w = Math.min(shape.w, Math.max(c.width - 2 * PAD, span(1, cell.w)));
        const band = bandFor(namesOf(names), w, k);
        return { w, band, box: shape.h, h: shape.h + band };
      };
      const blocks = [...nodes.filter((n) => (isBox(n) || isBlock(n)) && n.id !== c.id).map(withBand), ...taken];
      let at = null;
      let whole = null;
      for (const cols of new Set([columnsFor(waiting, cell), waiting, 1])) {
        whole = shapeOf(cols);
        for (let y = c.y; !at && y + whole.h + PAD <= c.y + c.height; y += 30) for (let x = c.x + PAD; !at && x + whole.w + PAD <= c.x + c.width; x += 30) if (!blocks.some((b) => hit(b, { x, y, w: whole.w, h: whole.h }, GAP / 2))) at = { x, y };
        if (at) break;
      }
      if (!at) {
        // Beneath the lowest thing in it, in as few rows as it is wide enough for.
        whole = shapeOf(waiting);
        const over = blocks.filter((b) => b.x < c.x + c.width && c.x < b.x + b.w && b.y < c.y + c.height && b.y + b.h > c.y).map((b) => b.y + b.h);
        at = { x: c.x + PAD, y: Math.max(c.y, ...over) + GAP / 2 };
        if (!canReach(c, at.y + whole.h)) continue;
      }
      const make = () => {
        let n = 1;
        const id = () => `${site(g.frame, g.id)}${n > 1 ? `+${n}` : ''}`;
        while (node(id())) n += 1;
        const box = put(boxNode(id(), g.title, { x: at.x, y: at.y + whole.band, w: whole.w, h: whole.box, band: whole.band }, names.under ? { under: names.under } : {}));
        reach(c, box.y + box.height);
        return freeIn(box, cell) ?? slot(rectOf(box), cell, 1, 0);
      };
      return { foot: foot(at.y + whole.h), make };
    }
    return null;
  };
  for (const g of groups) {
    if (g.stacked) {
      if (!stacks.some((s) => s.id === `${g.frame}/${g.id}`)) stackIn(g, stackPlace(g));
      continue;
    }
    const before = new Set(g.known?.stack ?? []);
    const waiting = g.left ?? g.loose;
    // The most of a group that was a stack comes out of it at once, so it is given a box of its own.
    const cell = waiting.length ? cellOf(g.cards.map(help.sizeOf)) : null;
    waiting.forEach((id, i) => spotFor(id, roomFor(g, cell, waiting.length - i), !g.left && !before.has(help.refOf(id))));
  }

  // Which cards a stack held when it was last seen, so that a new one among them can be told from the rest, and how
  // large it was, so that it stays so however the board grows.
  for (const g of groups) {
    const box = node(site(g.frame, g.id));
    if (!box) continue;
    const refs = g.stacked ? g.loose.filter((id) => !help.isFixed(id)).map(help.refOf) : [];
    const at = g.stacked && stacks.find((s) => s.id === `${g.frame}/${g.id}`);
    const size = at ? [at.w, at.h] : [];
    if (JSON.stringify([box.stack ?? [], box.stackSize ?? []]) === JSON.stringify([refs, size])) continue;
    const { stack, stackSize: _, new: marked = [], ...rest } = box;
    const news = stack ? refs.filter((r) => !stack.includes(r) || marked.includes(r)) : [];
    put({ ...rest, ...(at ? { stackSize: size } : {}), ...(refs.length ? { stack: refs } : {}), ...(news.length ? { new: news } : {}) });
  }

  const inUse = [...spots.values(), ...stacks];
  const titles = new Map(groups.map((g) => [site(g.frame, g.id), g]));
  const frames = plan.map((f) => ({ id: f.id, title: f.title, ...rectOf(node(site(f.id))), band: node(site(f.id)).band ?? 0, empty: !f.groups.some((g) => g.cards.length) }));
  // A box whose cards have all gone elsewhere is kept in the file, for the next that comes, and not drawn.
  const boxes = nodes.filter((n) => (isBox(n) || isBlock(n)) && inUse.some((r) => middleIn(r, rectOf(n))))
    .map((n) => ({ id: n.id, block: isBlock(n), title: titles.get(groupId(n))?.title ?? n.label ?? '', under: n.under ?? null, plain: !(n.band > 0), ...rectOf(n), band: n.band ?? 0 }));
  return { doc: { ...doc, nodes }, frames, boxes, spots, stacks, added };
}

/** How large a laid-out board is seen when the whole of it is in view on the screen it is laid out for. */
export function scaleOf(nodes) {
  const all = around(nodes.map(rectOf));
  return all ? Math.min(1, SCREEN.w / all.w, SCREEN.h / all.h) : 1;
}

/** The fields of a card's node, and of a box's, that say where it lies: what the site writes, and may write anew. */
const OF_CARD = new Set(['id', 'type', 'file', 'ref', 'x', 'y', 'width', 'height', 'new']);
const OF_BOX = ['under', 'stack', 'stackSize', 'new'];

/**
 * One frame laid out afresh, and nothing outside it moved: its cards go back into its groups, and the marks of cards
 * that are gone are taken off it. The frame keeps its place, and is made no wider than leaves the next one free. A card
 * stays the node it was, with every field in it, and only where it lies and how large it is are written anew. One that
 * holds more than its place, such as the end of an arrow or a field of someone else's, is not put away into a stack,
 * since that would be lost with it.
 */
export function tidy(board, doc, frameId, help) {
  const frame = board.frames.find((f) => f.id === frameId);
  const old = doc.nodes.find((n) => n.id === site(frameId));
  if (!frame || !old) return doc;
  const ends = new Set(doc.edges.flatMap((e) => [e.fromNode, e.toNode]));
  const holdsMore = (n) => ends.has(n.id) || Object.keys(n).some((field) => !OF_CARD.has(field));
  const own = new Set(frame.groups.flatMap((g) => g.cards));
  const ours = new Map([...help.placed].filter(([id]) => own.has(id)));
  const ourNodes = new Set([...ours.values()].map((n) => n.id));
  const isOwnBox = (n) => isSite(n) && n.id.startsWith(`${site(frameId)}/`);
  const isOver = (n) => help.isGone(n) && !holdsMore(n) && middleIn(rectOf(n), rectOf(old));
  const kept = doc.nodes.filter((n) => !isOwnBox(n) && !ourNodes.has(n.id) && !isOver(n));
  const sized = frame.groups.map((g) => {
    const beside = g.cards.filter((id) => ours.has(id) && holdsMore(ours.get(id)));
    const stacked = frameId !== 'what' && g.cards.length - beside.length > STACK_OVER;
    return { ...g, plain: g.plain && frame.groups.length === 1, stacked, holds: new Set(beside), out: stacked ? beside : g.cards.filter((id) => !help.isFixed(id)), beside: beside.map(help.sizeOf), sizes: g.cards.map(help.sizeOf) };
  });
  // It is given the shape that shows the board largest: as wide as it was, or wider as far as what lies to its right,
  // and with nothing there as wide as it needs. How large the board is seen says how much room the names need, and that
  // how large it is seen: so what is laid is what holds true of itself. Only the frames count for it, since a card that
  // lies far out would make a frame as large as the way to it.
  const others = kept.filter((n) => isFrame(n) && n.id !== old.id);
  const right = Math.min(...kept.map(rectOf).filter((r) => r.x >= old.x + old.width && r.y < old.y + old.height && r.y + r.h > old.y).map((r) => r.x));
  const widest = Math.max(old.width, right - FRAME_GAP / 2 - old.x);
  const wide = (l) => (right === Infinity ? l.w : Math.max(old.width, l.inner));
  const seenAt = (l) => { const all = around([...others.map(rectOf), { x: old.x, y: old.y, w: wide(l), h: l.h }]); return Math.min(1, SCREEN.w / all.w, SCREEN.h / all.h); };
  const best = (k) => {
    let found = null;
    for (const lean of [1, 0.5, 2, 4]) {
      const groups = sized.map((g) => ({ ...g, lean, room: widest - (g.under ? 4 : 2) * PAD }));
      let worse = 0;
      for (let h = leastHeight(groups, k); h < 80_000 && worse < 10; h *= 1.05) {
        const l = layFrame({ ...frame, groups }, k, h);
        if (l.inner > widest + 1) continue;
        l.k = seenAt(l);
        if (!found || l.k > found.k * 1.02) { found = l; worse = 0; } else worse += 1;
      }
    }
    return found ?? { ...layFrame({ ...frame, groups: sized }, k, 80_000), k };
  };
  const laid = settled(best);
  const nodes = kept.map((n) => (n.id === old.id ? { ...n, width: Math.round(wide(laid)), height: Math.round(Math.max(laid.h, ...others.map((o) => o.height))) } : n));
  const taken = nodes.filter((n) => n.type !== 'group').map(rectOf);
  // A box that is laid again is the node it was too, and one an arrow ends at is not taken away.
  const was = new Map(doc.nodes.filter(isOwnBox).map((n) => [n.id, n]));
  const boxes = nodesOf(laid, frameId, old).map((n) => ({ ...Object.fromEntries(Object.entries(was.get(n.id) ?? {}).filter(([field]) => !OF_BOX.includes(field))), ...n }));
  nodes.push(...boxes, ...[...was.values()].filter((n) => ends.has(n.id) && !boxes.some((b) => b.id === n.id)));
  for (const b of laid.boxes) {
    const g = sized.find((x) => x.id === b.group.id);
    const box = { x: b.x + old.x, y: b.y + old.y, w: b.w, h: b.h };
    const node = nodes.find((n) => n.id === site(frameId, g.id));
    let cards = [...g.out];
    let rest = []; // those with no room find a place as new cards do, beside what is in the way
    // The first place of a stack's box is the stack's own.
    if (g.stacked) taken.push(slot(box, b.cell, b.cols, 0));
    for (let i = 0; cards.length; i++) {
      const r = slot(box, b.cell, b.cols, i);
      if (r.y + r.h > box.y + box.h && !rest.length) {
        rest = cards.filter((id) => !g.holds.has(id));
        cards = cards.filter((id) => g.holds.has(id));
        if (!cards.length) break;
      }
      if (taken.some((t) => hit(t, r))) continue;
      const id = cards.shift();
      const place = { ...r, ...help.sizeOf(id) };
      taken.push(place);
      nodes.push({ ...(ours.get(id) ?? help.nodeFor(id)), ...round(place) });
    }
    // What is in a stack, or had no room, is known all the same: only what was new to the board is new still.
    const inside = g.stacked ? g.cards.filter((id) => !g.out.includes(id) && !help.isFixed(id)) : rest;
    const news = (was.get(node.id)?.new ?? []).filter((ref) => inside.some((id) => help.refOf(id) === ref));
    if (inside.length) Object.assign(node, { stack: inside.map(help.refOf), ...(news.length ? { new: news } : {}), ...(g.stacked ? { stackSize: [b.cell.w, b.cell.h].map(Math.round) } : {}) });
  }
  return { ...doc, nodes };
}
