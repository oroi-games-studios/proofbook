// The files of the boards: boards/products/<product>.canvas holds where a product's cards lie, and boards/<name>.canvas
// is a board of one's own. This module is the only one that writes them, and it writes nothing else. A file that has
// changed since it was read is never written over: the caller is given what it holds, and decides.

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const BOARDS_DIR = 'boards';
const END = '.canvas';
/** What a name may not be on one system or another. A name that is fine here and no file elsewhere is no name. */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])(\.|$)/i;
const versionOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 20);

export class BoardError extends Error {
  constructor(status, message, more = {}) { super(message); this.status = status; this.more = more; }
}

/** Why a name cannot be a board's, or null when it can. */
export function nameProblem(name) {
  if (typeof name !== 'string' || !name.trim()) return 'a board needs a name';
  if (name !== name.trim() || name.endsWith('.') || name.startsWith('.')) return 'a name neither starts nor ends with a dot or a space';
  if (name.length > 80) return 'a name has at most 80 letters';
  if (/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(name)) return 'a name cannot hold any of < > : " / \\ | ? *';
  if (RESERVED.test(name)) return `${name} is a name the system keeps for itself`;
  return null;
}

/** The path of a board's file: "products/<product>" for a product that exists, or a name of one's own. */
function fileOf(root, id, products) {
  const m = /^products\/([^/]+)$/.exec(String(id));
  if (m ? !products.includes(m[1]) || nameProblem(m[1]) : nameProblem(id)) throw new BoardError(400, m ? `there is no board for ${m[1]}` : nameProblem(id));
  return path.join(root, BOARDS_DIR, ...(m ? ['products', `${m[1]}${END}`] : [`${id}${END}`]));
}

/**
 * Makes sure a file lies in boards/ itself. A folder or a file that is a link to somewhere else is not followed, so
 * nothing outside boards/ is read as a board or written.
 */
function inBoards(root, file) {
  const real = path.join(fs.realpathSync(root), BOARDS_DIR);
  for (const p of [path.join(root, BOARDS_DIR), path.dirname(file), file]) {
    if (!fs.existsSync(p) && !fs.lstatSync(p, { throwIfNoEntry: false })) continue;
    if (fs.lstatSync(p).isSymbolicLink()) throw new BoardError(400, `${path.relative(root, p)} is a link to another place`);
    const at = fs.realpathSync(p);
    if (at !== real && !at.startsWith(real + path.sep)) throw new BoardError(400, `${path.relative(root, p)} is not in ${BOARDS_DIR}/`);
  }
  return file;
}

/** A board as its file holds it: {version, text, doc}, {version, text, error} for one that is no JSON, null for none. */
export function readBoard(root, id, products) {
  const file = inBoards(root, fileOf(root, id, products));
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const changed = fs.statSync(file).mtime.toISOString();
  try {
    // An empty file is an empty board, as other tools for the format read it.
    return { version: versionOf(text), text, changed, doc: text.trim() ? JSON.parse(text.replace(/^\uFEFF/, '')) : { nodes: [], edges: [] } };
  } catch (e) {
    return { version: versionOf(text), text, changed, error: e.message };
  }
}

/** The boards of one's own, by name. */
export function listBoards(root) {
  const dir = path.join(root, BOARDS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(END) && !nameProblem(e.name.slice(0, -END.length)))
    .map((e) => ({ name: e.name.slice(0, -END.length), changed: fs.statSync(path.join(dir, e.name)).mtime.toISOString() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The board of one's own whose name another disk would take for this one, or the eye: one in other capitals, or with
 * an é written in the other of its two ways.
 */
const twinOf = (root, name) => { const plain = (x) => x.normalize('NFC').toLowerCase(); return listBoards(root).find((b) => b.name !== name && plain(b.name) === plain(name)) ?? null; };
const taken = (name) => new BoardError(409, `there is a board named ${name} already`, { board: null });
const isSameFile = (a, b) => { const [x, y] = [a, b].map((f) => fs.statSync(f, { bigint: true, throwIfNoEntry: false })); return Boolean(x && y && x.dev === y.dev && x.ino === y.ino); };

/** A document as text, written as the file was: its indentation, its line ends and its last line. */
function textOf(doc, before = '') {
  const indent = /\n([ \t]+)\S/.exec(before)?.[1] ?? (before.trim() ? 0 : '\t');
  const text = JSON.stringify(doc, null, indent) + (!before || /\n$/.test(before) ? '\n' : '');
  return /\r\n/.test(before) ? text.replace(/\n/g, '\r\n') : text;
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Puts one file in the place of another at once, so a reader never sees half of one. Another program may hold it a moment. */
function replaceFile(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      pause(25);
    }
  }
}

/**
 * Saves a board. `base` is the version it was read at, or null for a board that has no file yet. When the file is no
 * longer at that version nothing is written, and the error (409) carries what the file holds.
 */
export function writeBoard(root, id, { base = null, doc }, products) {
  const file = fileOf(root, id, products);
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new BoardError(400, 'not a board');
  inBoards(root, file);
  const same = () => {
    const at = readBoard(root, id, products);
    if ((at?.version ?? null) !== base) throw new BoardError(409, at ? 'the file of this board has changed since it was read' : 'the file of this board is gone', { board: at });
    return at;
  };
  const before = same();
  const twin = !before && !String(id).includes('/') && twinOf(root, id);
  if (twin) throw taken(twin.name);
  const text = textOf(doc, before?.text);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  inBoards(root, file);
  if (!before) {
    // A new file is made only where there is none, whatever has happened since we looked.
    try { fs.writeFileSync(file, text, { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') same(); throw e; }
    return { version: versionOf(text) };
  }
  const draft = path.join(path.dirname(file), `.${randomBytes(6).toString('hex')}.tmp`);
  fs.writeFileSync(draft, text, { flag: 'wx' });
  try { same(); replaceFile(draft, file); } catch (e) { fs.rmSync(draft, { force: true }); throw e; }
  return { version: versionOf(text) };
}

const ownOnly = (id) => { if (String(id).includes('/')) throw new BoardError(400, "a product's board is the site's own: it has no other name, and is not deleted"); };

/** Gives a board of one's own another name. A name already in use is refused, and both files stay. */
export function renameBoard(root, id, to, products) {
  ownOnly(id);
  if (nameProblem(to)) throw new BoardError(400, nameProblem(to));
  const from = inBoards(root, fileOf(root, id, products));
  const file = fileOf(root, to, products);
  if (!fs.existsSync(from)) throw new BoardError(404, `there is no board named ${id}`);
  // Another way to write its own name is no other board: on many a disk the two are one file.
  if (fs.existsSync(file) && !isSameFile(from, file)) throw taken(to);
  const twin = twinOf(root, to);
  if (twin && twin.name !== id) throw taken(twin.name);
  replaceFile(from, file);
}

/** Deletes a board of one's own, only as it was when the owner was asked. */
export function deleteBoard(root, id, base, products) {
  ownOnly(id);
  const at = readBoard(root, id, products);
  if (!at) throw new BoardError(404, `there is no board named ${id}`);
  if (at.version !== base) throw new BoardError(409, 'the file of this board has changed since it was read', { board: at });
  fs.rmSync(fileOf(root, id, products));
}
