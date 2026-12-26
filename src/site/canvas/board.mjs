// A board's file as the canvas holds it: which card each node stands for, the changes made to it, and the way back
// from each. The file is JSON Canvas 1.0 (https://jsoncanvas.org/spec/1.0/). A field the canvas does not know is kept
// as it was, in a node, an arrow or the file itself. Nothing here changes a document: each change gives a new one, so
// what it was before is still there to go back to. No browser and no Node, so it is tested as it runs.

import { middleIn, rectOf } from './arrange.mjs';

export const emptyDoc = () => ({ nodes: [], edges: [] });
/** A file's JSON as a document. Throws, in words for the owner, when it is no board. */
export function docOf(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('it is not a JSON Canvas file');
  for (const key of ['nodes', 'edges']) if (json[key] !== undefined && !Array.isArray(json[key])) throw new Error(`its ${key} are not a list`);
  const bad = (json.nodes ?? []).find((n) => typeof n?.id !== 'string' || ![n.x, n.y, n.width, n.height].every(Number.isFinite));
  if (bad !== undefined) throw new Error(`a node has no id, place or size: ${JSON.stringify(bad)?.slice(0, 80)}`);
  if (new Set((json.nodes ?? []).map((n) => n.id)).size !== (json.nodes ?? []).length) throw new Error('two nodes have the same id');
  return { ...json, nodes: json.nodes ?? [], edges: json.edges ?? [] };
}

/** A new id, as other tools for the format write them. */
export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------- which card a node is ----------

/**
 * What a `file` node stands for: {card} with the card's id, {req} as well when it is one requirement, {product} with a
 * product's id for its overview, or {gone} naming what is missing. Its `ref` is looked for first, so a page that has
 * moved is still found; the path is enough without.
 */
export function resolver({ cards, features, boards = [] }) {
  const byRef = new Map();
  const byFile = new Map();
  for (const c of Object.values(cards)) {
    if (c.ref && !byRef.has(c.ref)) byRef.set(c.ref, c.id);
    if (!c.of && c.kind !== 'item' && (!byFile.has(c.file) || c.page)) byFile.set(c.file, c.id);
  }
  const products = new Map(boards.filter((b) => b.file).map((b) => [b.file, b.id]));
  const reqs = new Map(features.flatMap((f) => f.requirements.map((r) => [r.id, f.path])));
  return (node) => {
    const file = String(node.file ?? '').replace(/\\/g, '/').replace(/^\.?\//, '');
    const ref = node.ref ? String(node.ref) : null;
    if (ref) {
      if (byRef.has(ref)) return { card: byRef.get(ref) };
      if (reqs.has(ref)) return { card: byFile.get(reqs.get(ref)), req: ref };
      // One requirement, picture, run or way of checking of a page is not its page: when it is gone, the card says so.
      if (/^[A-Z][A-Z0-9]*(-[A-Z]\d+|\/.+)$/.test(ref) || ref.includes('#')) return { gone: ref, file };
    }
    if (products.has(file)) return { product: products.get(file) };
    return byFile.has(file) ? { card: byFile.get(file) } : { gone: ref ?? file, file };
  };
}

/** The node that puts a card on a board, without its place: its file, and the name that never changes. */
export const nodeForCard = (card, req = null) => ({ type: 'file', file: card.file, ...(req ?? card.ref ? { ref: req ?? card.ref } : {}) });

// ---------- changes ----------

const each = (doc, ids, change) => ({ ...doc, nodes: doc.nodes.map((n) => (ids.has(n.id) ? change(n) : n)) });
export const setNode = (doc, id, patch) => each(doc, new Set([id]), (n) => ({ ...n, ...patch }));
export const without = (node, ...fields) => Object.fromEntries(Object.entries(node).filter(([k]) => !fields.includes(k)));
export const addNode = (doc, node) => ({ ...doc, nodes: [...doc.nodes, node] });
export const addEdge = (doc, edge) => ({ ...doc, edges: [...doc.edges, edge] });
export const setEdge = (doc, id, patch) => ({ ...doc, edges: doc.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
/** Nodes and arrows taken off, with every arrow that would be left hanging. */
export function remove(doc, ids) {
  const gone = new Set(ids);
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => !gone.has(n.id)),
    edges: doc.edges.filter((e) => !gone.has(e.id) && !gone.has(e.fromNode) && !gone.has(e.toNode)),
  };
}
/** What moves with a node: itself, and for a frame everything whose middle is inside it. */
export function carried(doc, id) {
  const node = doc.nodes.find((n) => n.id === id);
  if (node?.type !== 'group') return new Set([id]);
  return new Set([id, ...doc.nodes.filter((n) => n.id !== id && middleIn(rectOf(n), rectOf(node))
    // Of two frames around one another, the larger carries the smaller.
    && (n.type !== 'group' || n.width * n.height < node.width * node.height)).map((n) => n.id)]);
}
export const moveBy = (doc, ids, dx, dy) => each(doc, ids, (n) => ({ ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) }));

/** A product's board as a board of one's own: its frames and cards where they lie, each with an id of its own. */
export function copyOf({ doc, frames, boxes, stacks }) {
  const ids = new Map();
  const id = (old) => { if (!ids.has(old)) ids.set(old, newId()); return ids.get(old); };
  const group = (r, label, extra = {}) => ({ id: id(r.id), type: 'group', x: r.x, y: r.y, width: r.w, height: r.h, label, ...extra });
  const inside = (box) => stacks.find((s) => middleIn(s, box));
  const own = doc.nodes.filter((n) => !(n.type === 'group' && n.id.startsWith('site:'))).map((n) => ({ ...without(n, 'new'), id: id(n.id) }));
  // An open item has no reference, so it cannot be put on a board of one's own, and a box of nothing else is left out.
  const refsOf = (b) => (!b.block && inside(b) ? doc.nodes.find((n) => n.id === b.id)?.stack ?? null : null);
  const holds = (b) => refsOf(b) || own.some((n) => n.type !== 'group' && middleIn(rectOf(n), b)) || (b.block && boxes.some((x) => !x.block && middleIn(x, b) && refsOf(x)));
  const nodes = [
    ...frames.map((f) => group({ ...f, id: `frame:${f.id}` }, f.title)),
    ...boxes.filter(holds).sort((a, b) => Number(Boolean(b.block)) - Number(Boolean(a.block))).map((b) => group(b, b.under ? `${b.under}: ${b.title}` : b.title, refsOf(b) ? { stack: refsOf(b) } : {})),
    ...own,
  ];
  return { nodes, edges: doc.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)).map((e) => ({ ...e, id: newId(), fromNode: id(e.fromNode), toNode: id(e.toNode) })) };
}

/**
 * Every change since the board was opened, to be undone and done again. A change made by the site itself, such as a
 * place for a new card, is no step of its own: `amend` makes it in every state there is to go back to.
 */
const PAUSE = 1500;
export class Journal {
  constructor(doc) { this.now = doc; this.past = []; this.future = []; this.merging = null; this.at = 0; }
  /** `merge` names a change that goes on, such as typing in one note: it stays one step until there is a pause. */
  change(doc, merge = null, at = Date.now()) {
    if (doc === this.now) return false;
    if (!merge || merge !== this.merging || at - this.at > PAUSE) this.past.push(this.now);
    this.merging = merge;
    this.at = at;
    this.now = doc;
    this.future = [];
    return true;
  }
  amend(change) {
    this.now = change(this.now);
    this.past = this.past.map(change);
    this.future = this.future.map(change);
  }
  settleStep() { this.merging = null; }
  undo() { return this.#step(this.past, this.future); }
  redo() { return this.#step(this.future, this.past); }
  #step(from, to) {
    if (!from.length) return false;
    to.push(this.now);
    this.now = from.pop();
    this.merging = null;
    return true;
  }
}
