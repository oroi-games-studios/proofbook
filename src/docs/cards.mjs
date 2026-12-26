// What the canvas lays out: every page, check, question, proposal, research note, mockup and open item as a card, the
// board, frame and group each belongs in, and how they are tied. Everything is read from what is written, by the same
// reader as the site and the command line (lib.mjs), and nothing here holds a state: the browser works those out from
// the runs, with match.mjs, as the pages do.
//
// A board is a product's (its folder's name), or THE STUDIO's, for what belongs to no product. What belongs to which
// product follows the folder it lies in. The work on the way to a page lies beside the pages, one folder to a product:
//   questions/<product>/[<part>/]<impact>/q012-a-few-words.md   a question for the owner; proposals/ holds proposed checks
//   proposals/<product>/<slug>.md                               a design the owner has not answered
//   research/<product>/<slug>.md                                a note with what was found
//   mockups/<product>/<name>.html                               a page or a picture that draws a design

import fs from 'node:fs';
import path from 'node:path';
import {
  featureKindOfPath, groupingOf, listSitePages, loadRepo, parseFrontmatter, requirementsIndex, routeForPath, settingsOf, toPosix,
} from './lib.mjs';

/** The board of what belongs to no product, and the folder such questions, proposals and notes lie in. */
export const STUDIO = 'studio';
/** The folders only the owner's own computer, or a reader with a role, is shown. They are read only when asked for. */
export const PRIVATE_DIRS = ['questions', 'proposals', 'research', 'boards'];

export const FRAMES = [
  { id: 'who', title: 'Who it is for' },
  { id: 'what', title: 'What it does' },
  { id: 'hear', title: 'How people hear of it' },
  { id: 'know', title: 'How we know' },
  { id: 'way', title: 'On the way' },
];
const WAY_TITLES = {
  picture: 'Pictures', autoplay: 'Runs', 'unit test': 'Unit tests', playtest: 'Playtests', customer: 'Customers', review: 'Reviews', metric: 'Metrics',
};
const DECIDE = 'To decide';
const DRAFTS = 'Drafts';
// What is on the way, in the order it is laid out: the groups that wait for the owner, then the drafts.
const ON_THE_WAY = [
  ['proposals', 'Proposals', DECIDE],
  ['critical', 'Critical questions', DECIDE],
  ['high', 'High questions', DECIDE],
  ['medium', 'Medium questions', DECIDE],
  ['low', 'Low questions', DECIDE],
  ['unsorted', 'Other questions', DECIDE],
  ['checks', 'Proposed checks', DECIDE],
  ['open', 'Open items', DECIDE],
  ['answered', 'Answered questions', DRAFTS],
  ['items', 'Other open items', DRAFTS],
  ['research', 'Research notes', DRAFTS],
  ['mockups', 'Mockups', DRAFTS],
];
const PICTURE_FILE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
const isReadme = (p) => /(^|\/)readme\.md$/i.test(p);
const capital = (s) => s.replace(/^./, (c) => c.toUpperCase());

// ---------- reading ----------

/** Every file under a folder of the repository, as paths from its root, in a settled order. */
function filesUnder(root, dir) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => toPosix(path.relative(root, path.join(e.parentPath ?? e.path, e.name))))
    .sort();
}
const readFile = (file) => fs.readFileSync(file, 'utf8');

/** Markdown as the plain words a card shows. */
export function plain(md) {
  return String(md)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<((?:https?:)[^>]+)>/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_](?!\s)([^*_\n]+)(?<!\s)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The text under a heading, up to the next heading as high or higher; null when there is none. Code is passed over. */
export function sectionOf(text, title) {
  let depth = 0;
  let inFence = false;
  let found = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h && found && h[1].length <= depth) break;
    if (h && !found && h[2].toLowerCase() === title.toLowerCase()) { depth = h[1].length; found = []; continue; }
    found?.push(line);
  }
  return found?.join('\n') ?? null;
}

/**
 * What the owner wrote under **Answer** in a question or a proposal: '' while it is empty. A comment or a rule left by
 * a template is not an answer.
 */
export function answerOf(text) {
  return (sectionOf(text, 'Answer') ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*(?:[-*_]\s*){3,}$/gm, '').trim();
}
/** Whether an answer only asks for evidence first, so that the question waits for an agent and not for the owner. */
export const asksForResearch = (answer) => /^[\s"'`*_]*research[\s"'`*_]*(?:$|[.,:;!\n])/i.test(answer);

/**
 * The items under a page's **Unresolved** heading: each its kind (Question, Needed, To confirm, Conflict), its text and
 * the lines under it. An example inside a code block is none.
 */
export function unresolvedItems(text) {
  const items = [];
  let inFence = false;
  let current = null;
  for (const line of (sectionOf(text, 'Unresolved') ?? '').split('\n')) {
    if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const start = /^- (?:\*\*([^*]+?)\.?\*\*\s*)?(.*)$/.exec(line);
    if (start) items.push(current = { kind: (start[1] ?? '').trim(), text: start[2] });
    else if (current && (/^\s+\S/.test(line) || line.trim() === '')) current.text += `\n${line.trim()}`;
    else current = null; // a heading or a paragraph between the items
  }
  return items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text || i.kind);
}

/** What waits for the owner under Unresolved: a choice only the owner makes, and an assumption to confirm. */
const WAITING_KINDS = ['question', 'to confirm'];

/**
 * What a text names: the ids it holds (SHOPLIST-R3, and the rest of "SHOPLIST-R1, R2 and R4 to R6"), and the pages, by
 * their key alone or by a link or a path to them. `pages` gives a page's key by its path and by its route.
 */
export function namesIn(text, from, keys, pages) {
  const ids = new Set();
  const named = new Set();
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,7})(?:-([A-Z])(\d+)((?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|to)\s+|\s*[–-]\s*)\2\d+\b)*))?(?![A-Za-z0-9]|-[A-Z]\d)/g)) {
    const [, key, letter, first, rest = ''] = m;
    if (!keys.has(key)) continue;
    if (!letter) { named.add(key); continue; }
    let last = Number(first);
    ids.add(`${key}-${letter}${last}`);
    for (const [, join, n] of rest.matchAll(/(,|and|or|to|–|-)\s*(?:and\s+|or\s+)?[A-Z](\d+)/g)) {
      const next = Number(n);
      if (/to|–|-/.test(join) && next > last && next - last < 200) for (let i = last + 1; i < next; i++) ids.add(`${key}-${letter}${i}`);
      ids.add(`${key}-${letter}${next}`);
      last = next;
    }
  }
  for (const p of linksIn(text, from)) if (pages.has(p)) named.add(pages.get(p));
  return { ids, pages: named };
}

const PATH_LETTER = /[\w./-]/;
/** Every file a text links to or names by its path, as paths from the root; a route of the site is kept as it is. */
export function linksIn(text, from) {
  const found = new Set();
  const dir = path.posix.dirname(from);
  const targets = [
    ...[...text.matchAll(/\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)].map((m) => m[1]),
    ...[...text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]),
  ];
  for (const raw of targets) {
    let target = raw.split(/[#?]/)[0];
    try { target = decodeURI(target); } catch { /* left as written */ }
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    // An address from the site's root is a page's route, or a mockup: mockups/ is served at the root.
    if (target.startsWith('/')) { found.add(target); found.add(path.posix.join('mockups', target)); continue; }
    found.add(path.posix.normalize(path.posix.join(dir, target)));
    // A mockup is served with mockups/ as the root, so its links to a page climb one folder less.
    if (from.startsWith('mockups/')) found.add(`/${path.posix.normalize(path.posix.join(path.posix.dirname(from.slice('mockups/'.length)), target)).replace(/^(\.\.\/)+/, '')}`);
  }
  // A path in the words, such as a/b/page.md: found from its end, since a long mockup holds few ends and many starts.
  for (const m of text.matchAll(/\.(?:md|html)\b/g)) {
    let from = m.index;
    while (from > 0 && PATH_LETTER.test(text[from - 1])) from -= 1;
    const name = text.slice(from, m.index);
    if (/^(?:[\w-]+\/)+[\w-]+$/.test(name)) found.add(name + m[0]);
  }
  return found;
}

/** The pages a text names by their key alone. */
function keysAlone(text, keys) {
  return new Set([...text.matchAll(/\b([A-Z][A-Z0-9]{1,7})\b(?!-[A-Z]\d)/g)].map((m) => m[1]).filter((k) => keys.has(k)));
}

// ---------- the cards ----------

/**
 * Every card, board and tie of a repository. With `priv` the questions, proposals and research notes are read as well;
 * without it none of those files is opened, so nothing said about them, a count included, can reach a reader.
 * `since` gives the day a file or an item first appeared: (path, itemText?) -> 'YYYY-MM-DD' or null. `read` and
 * `once` are as loadRepo has them.
 */
export function readCards(root, { priv = false, since = () => null, read = readFile, once } = {}) {
  const repo = loadRepo(root, undefined, { read, once });
  const readText = (rel) => read(path.join(root, rel)).replace(/^\uFEFF/, '');
  const s = settingsOf(repo.config);
  const P = s.P;
  const cards = new Map();
  const add = (card) => { cards.set(card.id, card); return card; };
  const products = repo.products;
  const productIds = new Set(products.map((p) => p.id));
  // A product may have the name the studio's board goes by; the studio's then takes another.
  const studio = productIds.has(STUDIO) ? 'the-studio' : STUDIO;
  const partOwner = new Map(repo.parts.map((p) => [p.id, p.product]));
  // The product, and the part of it, that a folder's name stands for: a product, or a part named on its own.
  const ownerOf = (name, sub) => {
    if (productIds.has(name)) return { board: name, part: products.find((p) => p.id === name).parts.some((x) => x.id === sub) ? sub : null };
    if (partOwner.has(name)) return { board: partOwner.get(name), part: name };
    return { board: studio, part: null };
  };
  const titleOfPart = (board, part) => repo.parts.find((p) => p.product === board && p.id === part)?.data.title ?? part;

  // The pages with requirements.
  // A page whose front matter does not read is still laid out, as what its folder says it is.
  const pageCards = repo.features.map((f) => {
    const kind = f.kind ?? featureKindOfPath(f.path, repo.config);
    const owner = kind === 'strategy' ? ownerOf(f.area) : f.product ? { board: f.product, part: f.part } : { board: studio, part: null };
    const key = f.data.key && !cards.has(String(f.data.key)) ? String(f.data.key) : null;
    return add({
      id: key ?? f.path, kind, file: f.path, ref: key, title: String(f.data.title ?? f.path), goal: plain(f.data.description ?? ''),
      route: routeForPath(f.path), page: true, ...(f.data.stub === true ? { stub: true } : {}), ...owner, f,
    });
  });
  const keys = new Map(pageCards.filter((c) => c.ref).map((c) => [c.ref, c]));
  const pagesByPath = new Map(pageCards.filter((c) => c.ref).flatMap((c) => [[c.file, c.ref], [c.route, c.ref], [c.route.replace(/\/$/, ''), c.ref]]));
  const names = (text, from) => namesIn(text, from, keys, pagesByPath);
  // What a question or an open item holds up: the ids and keys it names, and the pages it links after "Holds up".
  const holdsUp = (words, from) => {
    const at = words.search(/\bHolds up\b/i);
    return { ids: names(words, from).ids, pages: new Set([...keysAlone(words, keys), ...(at < 0 ? [] : names(words.slice(at), from).pages)]) };
  };

  for (const p of repo.people) add({ id: p.path, kind: 'person', file: p.path, ref: null, title: String(p.data.title ?? p.id), goal: plain(p.data.description ?? ''), route: routeForPath(p.path), person: p.id });
  for (const file of filesUnder(root, 'brand').filter((f) => f.endsWith('.md') && !isReadme(f) && f.split('/').length === 2)) {
    const { data } = parseFrontmatter(readText(file));
    const id = path.posix.basename(file, '.md');
    add({ id: file, kind: 'brand', file, ref: null, title: String(data.title ?? id), goal: plain(data.description ?? ''), route: routeForPath(file), ...ownerOf(id) });
  }

  // How each page is checked: a card for each picture and run it asks for, and one for each other way it is checked.
  for (const c of pageCards) {
    c.checks = [];
    const f = c.f;
    const asked = new Set();
    const request = (p, kind, way) => {
      if (!p.id || cards.has(p.id)) return;
      asked.add(p.id);
      c.checks.push(p.id);
      const cited = f.validation.some((v) => v.check === p.id);
      add({ id: p.id, kind, file: f.path, ref: p.id, title: p.show || p.id, goal: c.title, route: c.route, way, checks: [{ way, check: p.id }], of: c.id, cited });
    };
    for (const p of f.proof) request(p, 'picture', 'picture');
    for (const p of f.play) request(p, 'run', 'autoplay');
    for (const way of new Set(f.validation.filter((v) => !asked.has(v.check)).map((v) => v.way))) {
      const id = `${c.id}/${way}`;
      const rows = f.validation.filter((v) => v.way === way && !asked.has(v.check));
      c.checks.push(id);
      add({
        id, kind: 'check', file: f.path, ref: c.ref ? id : null, title: c.title, goal: '', route: c.route, way, of: c.id, cited: true,
        checks: [...new Set(rows.map((v) => v.check))].map((check) => ({ way, check })),
      });
    }
  }

  // The mockups: every page of them, and every picture no such page shows.
  const mockupFiles = filesUnder(root, 'mockups').filter((f) => !f.split('/').some((x) => /^[_.]/.test(x)));
  const mockupText = new Map(mockupFiles.filter((f) => /\.(html?|css)$/i.test(f)).map((f) => [f, readText(f)]));
  const drawn = [...mockupText.values()].join('\n');
  const pictures = mockupFiles.filter((f) => PICTURE_FILE.test(f));
  const mockupOwner = (file) => { const [, name, sub, last] = file.split('/'); return ownerOf(sub === undefined ? '' : name, last === undefined ? undefined : sub); };
  const mockup = (file) => ({
    id: file, kind: 'mockup', file, ref: null, goal: '', url: encodeURI(file.slice('mockups'.length)),
    title: plain(/<title>([^<]*)<\/title>/i.exec(mockupText.get(file) ?? '')?.[1] ?? '').replace(/&amp;/g, '&') || path.posix.basename(file), ...mockupOwner(file),
  });
  for (const file of mockupFiles.filter((f) => /\.html?$/i.test(f))) add(mockup(file));
  for (const file of pictures) add({ ...mockup(file), picture: true, inside: drawn.includes(path.posix.basename(file)) });

  // The work that only the owner, or a reader with a role, is shown.
  const files = (dir) => (priv ? filesUnder(root, dir).filter((f) => f.endsWith('.md') && !isReadme(f) && f.split('/').length > 2) : []);
  const texts = new Map();
  const text = (file) => { if (!texts.has(file)) texts.set(file, readText(file)); return texts.get(file); };
  const asked = new Map(); // what each product's question files name
  const order = new Map(); // a list of questions names them in the order to answer them
  for (const file of files('questions')) {
    const [, name, ...rest] = file.split('/');
    const owner = ownerOf(name, rest[0]);
    const folder = rest.length > 1 ? rest.at(-2) : '';
    const body = text(file);
    const number = /^q0*(\d+)/i.exec(path.posix.basename(file))?.[1];
    const impact = ['critical', 'high', 'medium', 'low'].find((x) => x === folder) ?? /\*\*Impact:\*\*\s*(critical|high|medium|low)/i.exec(body)?.[1].toLowerCase() ?? 'unsorted';
    const answer = answerOf(body);
    const heading = plain(/^#\s+(.+)$/m.exec(body)?.[1] ?? path.posix.basename(file, '.md'));
    // A part numbers its questions on its own, so its name goes into the reference.
    const ref = number ? `${owner.part && rest[0] === owner.part ? `${name}/${owner.part}` : name}/Q${number}` : null;
    const listFile = path.posix.join(path.posix.dirname(path.posix.dirname(file)), 'README.md');
    if (!order.has(listFile)) order.set(listFile, fs.existsSync(path.join(root, listFile)) ? [...linksIn(readText(listFile), listFile)] : []);
    const at = order.get(listFile).indexOf(file);
    const n = names(body, file);
    if (!asked.has(owner.board)) asked.set(owner.board, []);
    asked.get(owner.board).push(n);
    add({
      id: ref && !cards.has(ref) ? ref : file, kind: 'question', file, ref, title: heading.replace(/^Q\d+\.\s*/i, ''), number: number ? `Q${number}` : '',
      goal: plain((sectionOf(body, 'Recommendation') ?? '').split(/\n\s*\n/).find((x) => x.trim()) ?? ''), impact, check: folder === 'proposals',
      waits: !answer, answer: answer ? (asksForResearch(answer) ? 'waits for an agent' : 'answered') : '', since: answer ? null : since(file),
      names: holdsUp(body, file), at: at < 0 ? 1e6 + Number(number ?? 0) : at, ...owner,
    });
  }
  for (const file of files('proposals')) {
    const [, name, sub] = file.split('/');
    const body = text(file);
    const intro = sectionOf(body, 'In short') ?? body.replace(/^---[\s\S]*?\n---/, '').replace(/^#.*$/m, '');
    add({
      id: file, kind: 'proposal', file, ref: null, title: plain(/^#\s+(.+)$/m.exec(body)?.[1] ?? path.posix.basename(file, '.md')),
      goal: plain(intro.split(/\n\s*\n/).find((x) => x.trim() && !/^\s*[|`#]/.test(x)) ?? ''), waits: true, answer: answerOf(body) ? 'answered in part' : '', since: since(file), names: names(body, file), ...ownerOf(name, sub),
    });
  }
  for (const file of files('research')) {
    const [, name, sub] = file.split('/');
    const body = text(file);
    const { data } = parseFrontmatter(body);
    add({
      id: file, kind: 'research', file, ref: null, title: plain(/^#\s+(.+)$/m.exec(body)?.[1] ?? path.posix.basename(file, '.md')), goal: plain(data.question ?? ''),
      superseded: data.status === 'superseded', usedBy: Array.isArray(data.used_by) ? data.used_by.map(String) : data.used_by ? [String(data.used_by)] : [], ...ownerOf(name, sub),
    });
  }

  // The items under Unresolved, on a product's overview, a part's, or any other page that holds the section.
  const D = `${P.dir}/`;
  const isPage = new Set(repo.features.map((f) => f.path));
  for (const page of listSitePages(root, repo.config).filter((p) => !isPage.has(p))) {
    const body = readText(page);
    if (!/^#{1,6}\s+Unresolved\s*$/mi.test(body)) continue;
    const [, name, sub] = page.startsWith(D) ? page.split('/') : [];
    const owner = page.split('/').length > 2 && name ? ownerOf(name, sub) : { board: studio, part: null };
    unresolvedItems(body).forEach((item, i) => {
      const words = plain(item.text.split(/\n\s*[-*]\s+\*Found\.?\*|\n\*Found\.?\*/)[0]);
      const n = names(item.text, page);
      const covered = (asked.get(owner.board) ?? []).some((q) => [...n.ids].some((x) => q.ids.has(x)) || [...n.pages].some((x) => q.pages.has(x)));
      const waits = WAITING_KINDS.includes(item.kind.toLowerCase()) && !covered;
      const title = /^(.{12,110}?[.?!])(?:\s|$)/.exec(words)?.[1] ?? words;
      add({
        id: `item:${page}#${i + 1}`, kind: 'item', file: page, ref: null, fixed: true, what: item.kind, title, goal: words.slice(title.length).trim(), route: `${routeForPath(page)}#unresolved`,
        waits, ...(covered ? { covered } : {}), since: waits ? since(page, item.text) : null, names: holdsUp(item.text, page), ...owner,
      });
    });
  }

  // ---------- the boards ----------

  const boards = [];
  const all = [...cards.values()];
  const usersOf = (p) => [...new Set([...(p.data.users ?? []), ...p.parts.flatMap((x) => x.data.users ?? [])])];
  const usedPeople = new Set(products.flatMap(usersOf));
  const presents = (id) => pageCards.filter((c) => c.kind === 'capability' && (c.f.data[P.many] ?? []).includes(id));
  const presented = new Set(products.flatMap((p) => presents(p.id).map((c) => c.id)));

  const layBoard = (id, product) => {
    const mine = all.filter((c) => c.board === id);
    const frames = Object.fromEntries(FRAMES.map((f) => [f.id, []]));
    const put = (frame, group, title, list, extra = {}) => { if (list.length) frames[frame].push({ id: group, title, cards: list.map((c) => c.id), ...extra }); };

    const people = product ? usersOf(product).map((u) => repo.people.find((p) => p.id === u)).filter(Boolean) : repo.people.filter((p) => !usedPeople.has(p.id));
    put('who', 'people', 'People', people.map((p) => cards.get(p.path)), { plain: true });

    const pages = mine.filter((c) => c.page && c.kind !== 'strategy');
    const features = pages.filter((c) => c.kind === 'feature');
    for (const part of [null, ...(product?.parts ?? []).map((x) => x.id)]) {
      const grouping = product && groupingOf(product, part && product.parts.find((x) => x.id === part));
      const own = features.filter((c) => c.part === part);
      const sections = grouping ? Object.entries(grouping.titles) : [];
      const under = part ? { under: titleOfPart(id, part) } : {};
      for (const [key, title] of sections) put('what', `${part ?? ''}/${key}`, title, own.filter((c) => c.f.data[grouping.field] === key), under);
      const rest = own.filter((c) => !sections.some(([key]) => c.f.data[grouping.field] === key));
      // A part whose pages name no section is one group, under the part's own name.
      if (sections.length && !(part && rest.length === own.length)) put('what', `${part ?? ''}/`, 'Others', rest, under);
      else put('what', `${part ?? ''}/`, part ? titleOfPart(id, part) : capital(`${P.featureKind}s`), rest, part ? {} : { plain: true });
    }
    put('what', 'modules', 'Modules', pages.filter((c) => c.kind === 'module'));
    const capabilities = product ? presents(id) : pageCards.filter((c) => c.kind === 'capability' && !presented.has(c.id));
    put('what', 'capabilities', product ? 'Capabilities it presents' : 'Capabilities', capabilities);

    const hear = [...mine.filter((c) => c.kind === 'strategy'), ...mine.filter((c) => c.kind === 'brand')];
    put('hear', 'strategy', 'Strategy and brand', hear, { plain: true });

    // Every check of every page the board shows, by its way.
    const shown = [...new Set([...frames.what.flatMap((g) => g.cards), ...hear.map((c) => c.id)])];
    const checks = shown.flatMap((x) => cards.get(x).checks ?? []).map((x) => cards.get(x));
    for (const way of new Set([...Object.keys(WAY_TITLES), ...checks.map((c) => c.way)])) {
      put('know', way, WAY_TITLES[way] ?? capital(way), checks.filter((c) => c.way === way));
    }

    const groupOnTheWay = (c) => (c.kind === 'proposal' ? 'proposals'
      : c.kind === 'question' ? (!c.waits ? 'answered' : c.check ? 'checks' : c.impact)
        : c.kind === 'item' ? (c.waits ? 'open' : 'items')
          : c.kind === 'research' ? 'research' : c.kind === 'mockup' && !c.inside ? 'mockups' : null);
    for (const part of [null, ...(product?.parts ?? []).map((x) => x.id)]) {
      const own = mine.filter((c) => (c.part ?? null) === part);
      for (const [key, title, under] of ON_THE_WAY) {
        const list = own.filter((c) => groupOnTheWay(c) === key);
        if (key !== 'open' && key !== 'items') list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id));
        put('way', part ? `${part}/${key}` : key, part ? `${titleOfPart(id, part)}: ${title.toLowerCase()}` : title, list, { under, ...(part ? { short: title } : {}) });
      }
    }
    // The groups that wait come first, a part's among them.
    frames.way.sort((a, b) => Number(a.under === DRAFTS) - Number(b.under === DRAFTS));
    boards.push({
      id, title: product ? String(product.data.title ?? id) : 'The studio', goal: product ? plain(product.data.description ?? '') : `What belongs to no ${P.one}`,
      group: product ? s.groupOf(product) ?? '' : null, route: product?.path ? routeForPath(product.path) : null, file: product?.path ?? null,
      frames: FRAMES.map((f) => ({ ...f, groups: frames[f.id] })),
    });
  };
  for (const p of products) layBoard(p.id, p);
  layBoard(studio, null);

  // ---------- the ties ----------

  const ties = new Map();
  const tie = (from, to, how, ids = []) => {
    if (!from || !to || from === to) return;
    const id = `${from}\n${to}\n${how}`;
    const same = ties.get(id);
    // The requirements a tie is about go with it, so that one requirement's card has its own ties.
    if (!same) ties.set(id, { from, to, how, ids: [...ids] });
    else same.ids = [...new Set([...same.ids, ...ids])];
  };
  const pageOf = (id) => keys.get(id.replace(/-[A-Z]\d+$/, ''))?.id;
  for (const c of pageCards) {
    const f = c.f;
    for (const who of f.data.consumers ?? []) tie(repo.people.find((p) => p.id === who)?.path, c.id, 'uses');
    const reqsOf = (rows) => [...new Set(rows.flatMap((v) => (v.reqs.includes('all') ? f.requirements.map((r) => r.id) : v.reqs)))];
    for (const id of c.checks) {
      const check = cards.get(id);
      const rows = f.validation.filter((v) => check.checks.some((x) => x.check === v.check && x.way === v.way));
      if (rows.length) tie(c.id, id, 'proved by', reqsOf(rows));
    }
    const words = f.sections.flatMap((x) => x.lines.map((l) => l.text)).join('\n');
    for (const target of linksIn(words, f.path)) {
      if (pagesByPath.has(target)) tie(c.id, keys.get(pagesByPath.get(target)).id, 'relies on');
      const other = cards.get(target);
      if (other?.kind === 'mockup') tie(other.id, c.id, 'draws');
      if (other?.kind === 'research') tie(other.id, c.id, 'grounds');
    }
  }
  for (const c of cards.values()) {
    if (c.names) {
      const how = c.kind === 'proposal' ? 'changes' : 'holds up';
      for (const id of c.names.ids) tie(c.id, pageOf(id), how, [id]);
      for (const key of c.names.pages) tie(c.id, keys.get(key).id, how);
    }
    if (c.kind === 'mockup' && mockupText.has(c.file)) for (const t of linksIn(mockupText.get(c.file), c.file)) if (pagesByPath.has(t)) tie(c.id, keys.get(pagesByPath.get(t)).id, 'draws');
    if (c.kind === 'research') {
      for (const t of [...linksIn(text(c.file), c.file), ...c.usedBy]) if (pagesByPath.has(t)) tie(c.id, keys.get(pagesByPath.get(t)).id, 'grounds');
    }
  }

  // What the browser is sent: the pages' requirements and rows as requirements.json holds them, and the cards.
  const on = new Map();
  for (const b of boards) for (const id of b.frames.flatMap((f) => f.groups.flatMap((g) => g.cards))) on.set(id, [...(on.get(id) ?? []), b.id]);
  const sent = {};
  for (const c of cards.values()) {
    const { f: _f, names: _names, usedBy: _usedBy, at: _at, board: _board, part: _part, checks, ...card } = c;
    sent[c.id] = { ...card, on: on.get(c.id) ?? [], ...(!c.page && checks ? { checks } : {}) };
  }
  return {
    title: repo.config.title, prefix: s.prefix, studio, one: P.one, many: P.many,
    groups: s.GROUPS.map((id) => ({ id, title: s.GROUP_TITLES[id] })), boards, cards: sent, ties: [...ties.values()],
    // Their words are shown as a card shows words. Nothing is matched by them.
    features: requirementsIndex(repo).features.map((f) => ({ ...f, requirements: f.requirements.map((r) => ({ ...r, text: plain(r.text) })) })),
  };
}

/**
 * Where a page lies on the canvas: the address of its board, on its own card. Null for a page with no place on it, such
 * as a section's overview. `repo` is loadRepo's.
 */
export function canvasHref(repo, relPath) {
  const s = settingsOf(repo.config);
  const rel = toPosix(relPath);
  const ids = new Set(repo.products.map((p) => p.id));
  const studio = ids.has(STUDIO) ? 'the-studio' : STUDIO;
  const to = (board, card) => `/canvas/?${new URLSearchParams({ product: board, ...(card ? { card } : {}) })}`;
  const boardOf = (name) => (ids.has(name) ? name : repo.parts.find((p) => p.id === name)?.product ?? studio);
  const f = repo.features.find((x) => x.path === rel);
  if (f?.kind) {
    const card = f.data.key ?? rel;
    if (f.kind === 'strategy') return to(boardOf(f.area), card);
    if (f.kind === 'capability') return to((f.data[s.P.many] ?? []).find((x) => ids.has(x)) ?? studio, card);
    return to(f.product, card);
  }
  const inProducts = rel.startsWith(`${s.P.dir}/`) && rel.split('/').length > 2 ? rel.split('/')[1] : null;
  if (inProducts && ids.has(inProducts)) return to(inProducts);
  if (/^brand\/[^/]+\.md$/.test(rel) && !isReadme(rel)) return to(boardOf(path.posix.basename(rel, '.md')), rel);
  if (/^people\/[^/]+\.md$/.test(rel) && !isReadme(rel)) {
    const id = path.posix.basename(rel, '.md');
    const user = repo.products.find((p) => [p, ...p.parts].some((x) => (x.data.users ?? []).includes(id)));
    return to(user?.id ?? studio, rel);
  }
  return null;
}
