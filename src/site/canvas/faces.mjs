// What a card shows at each of the three distances. A card is given its words by the pages and its states by the runs,
// and every word is put in as text, never as markup, since a page can hold anything. The size of a card is not decided
// here: what does not fit is counted, and the card stays as it is.

import { countStates } from '../../docs/match.mjs';
import { SIGNS } from '../states.mjs';

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

export const KINDS = {
  person: 'person', feature: 'feature', module: 'module', capability: 'capability', strategy: 'strategy', brand: 'brand', picture: 'picture', run: 'run', check: 'check',
  proposal: 'proposal', question: 'question', item: 'open item', research: 'research note', mockup: 'mockup', product: 'product', board: 'your board', stack: 'stack',
  requirement: 'requirement', note: 'note', gone: 'missing', link: 'link', other: 'other',
};
const ORDER = ['fail', 'not run', 'unknown', 'no check', 'pass'];
/** The states that need looking at first. */
export const weight = (state) => { const i = ORDER.indexOf(state); return i < 0 ? ORDER.length : i; };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const daysSince = (day, now = new Date()) => Math.max(0, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000));
export const waitWords = (face) => (face.since ? `waits ${plural(daysSince(face.since), 'day')}` : 'waits for you');

/** How many of each state, in the order the pages give them: [state, how many], the empty ones left out. */
export function countsOf(states) {
  const c = countStates(states.filter((s) => s.state !== 'unknown'));
  c.unknown = states.filter((s) => s.state === 'unknown').length;
  return ['pass', 'fail', 'not run', 'no check', 'unknown'].filter((s) => c[s]).map((s) => [s, c[s]]);
}
export const countWords = (counts) => counts.map(([s, n]) => `${n} ${s}`).join(', ');

/** Where a state comes from: the run and its day. */
const from = (r) => (r?.run ? `run ${r.run}${r.date ? `, ${String(r.date).slice(0, 10)}` : ''}` : null);
export const checkWords = (c, unknown) => `${c.way === 'no check' ? '' : `${c.way}: `}${c.check} · ${unknown ? 'unknown, no results could be read' : c.result ? `${c.result.result}, ${from(c.result) ?? 'a run with no name'}` : 'no run has reached it'}`;
const stateTitle = (s, unknown) => `${s.id ? `${s.id}: ` : ''}${s.state}${s.checks?.length ? `\n${s.checks.map((c) => checkWords(c, unknown)).join('\n')}` : ''}`;

export const sign = (state, title = state, attrs = {}) => el('i', { class: `m ${state.replace(' ', '-')}`, title, role: 'img', 'aria-label': state, ...attrs }, SIGNS[state]);
const sums = (counts) => counts.map(([s, n]) => el('span', { class: 'count', title: `${n} ${s}` }, sign(s, `${n} ${s}`), String(n)));

/** What a card says of itself in one line, for a reader who hears it. */
export function wordsOf(f) {
  return [
    [f.isNew && 'new', f.word ?? KINDS[f.kind], f.label].filter(Boolean).join(' '), f.title, f.counts?.length ? countWords(f.counts) : '',
    f.stack ? plural(f.stack.n, 'card') : '', f.waiting > 1 || (f.stack && f.waiting) ? `${f.waiting} wait for you` : f.waiting ? waitWords(f) : '', f.answer, f.gone ? `missing: ${f.gone}` : '',
  ].filter(Boolean).join('. ');
}

function kindRow(f) {
  return el('div', { class: 'kind' },
    el('span', {}, [f.word ?? KINDS[f.kind] ?? f.kind, f.label].filter(Boolean).join(' · ')),
    f.isNew && el('span', { class: 'new' }, 'new'),
    f.waiting && !f.stack && f.kind !== 'product' ? el('span', { class: 'w' }, waitWords(f)) : f.answer ? el('span', {}, f.answer) : null);
}
/** The bottom line of a card: its count of states, and what waits. Far away there is room for a word or two. */
function sumParts(f, far) {
  const many = f.stack || f.kind === 'product';
  return [
    f.stack && f.waiting !== f.stack.n && el('b', { class: 'n' }, String(f.stack.n)),
    ...sums(f.counts ?? []),
    f.waiting && many && el('span', { class: `count w${f.stack && f.waiting === f.stack.n ? ' n' : ''}` }, `${f.waiting} wait${f.waiting === 1 ? 's' : ''}`),
    far && f.waiting && !many && el('span', { class: 'count w' }, f.since ? `waits ${daysSince(f.since)} d` : 'waits'),
    far && f.isNew && el('span', { class: 'new' }, 'new'),
    f.stack?.fresh ? el('span', { class: 'new' }, `${f.stack.fresh} new`) : null,
  ].filter(Boolean);
}
const sumRow = (f, far) => { const parts = sumParts(f, far); return parts.length ? el('p', { class: 'sum' }, ...parts) : null; };
/** How many lines that is when a card this wide is far away, so that its title is given the rest. */
export function sumRows(f, width, em = 37) {
  // In ems of the line, at the size it has with a large board in view. A sign and its number stay together.
  const room = (width - 28) / em;
  const chip = (words) => 0.7 + words.length * 0.56;
  const far = (f.stack ? f.waiting === f.stack.n ? [chip(`${f.waiting} wait`) * 1.35] : [String(f.stack.n).length * 0.85] : [])
    .concat((f.counts ?? []).map(([, n]) => 1.6 + String(n).length * 0.62))
    .concat(f.waiting && !(f.stack && f.waiting === f.stack.n) ? [chip(f.stack || f.kind === 'product' ? `${f.waiting} wait` : f.since ? 'waits 10 d' : 'waits')] : [])
    .concat(f.isNew ? [chip('new')] : f.stack?.fresh ? [chip(`${f.stack.fresh} new`)] : []);
  let rows = 0;
  let left = 0;
  for (const w of far) { if (w > left) { rows += 1; left = room; } left -= w + 0.6; }
  return Math.min(3, rows);
}

/** The requirements or checks of a card, each on a line: the one asked for, then the failing, then as the page has them. */
function list(f) {
  const rows = (f.states ?? []).map((s, i) => [s, i]).sort(([a, i], [b, j]) => Number(b.id === f.asked) - Number(a.id === f.asked) || Number(b.state === 'fail') - Number(a.state === 'fail') || i - j);
  return el('ul', { class: 'reqs' }, ...rows.map(([s]) => el('li', { class: s.id && s.id === f.asked ? 'asked' : null },
    sign(s.state, stateTitle(s, f.unknown)),
    el('span', {}, s.id ? el('code', {}, s.id) : null, s.id ? ' ' : null, s.text ?? '', ...(s.checks?.length ? s.checks.map((c) => el('small', {}, checkWords(c, f.unknown))) : [el('small', {}, 'no check')])))));
}

/** The children of a card at a distance: "far", "mid" or "near". */
export function drawFace(f, distance) {
  if (f.kind === 'note') return null; // a note is written in, so its own element is kept
  // The name of a stack's part stands above the stack, so far away the stack gives the rest of its name.
  const title = el('h3', { title: f.title }, distance === 'far' ? f.short ?? f.title : f.title);
  if (distance === 'far') return [title, sumRow(f, true)].filter(Boolean);
  const states = f.states ?? [];
  const out = [kindRow(f), title];
  if (f.gone) out.push(el('p', { class: 'goal' }, `This is no longer in the pages: ${f.gone}`));
  if (f.shows) out.push(f.shows());
  if (distance === 'near' && states.length) out.push(list(f), el('p', { class: 'more', hidden: true }));
  else {
    if (f.goal) out.push(el('p', { class: 'goal' }, f.goal));
    if (states.length) out.push(el('div', { class: 'marks' }, ...states.map((s) => sign(s.state, stateTitle(s, f.unknown)))));
    if (distance === 'near' && f.file && f.private) out.push(el('p', { class: 'path' }, f.file));
  }
  out.push(sumRow(f, false));
  return out.filter(Boolean);
}

/** After a card is drawn: counts the lines that do not fit, and gives the marks a size at which all of them do. */
export function measure(card) {
  const ul = card.querySelector('.reqs');
  if (ul) {
    const room = ul.clientHeight;
    const left = [...ul.children].filter((li) => li.offsetTop - ul.offsetTop + li.offsetHeight > room + 1);
    // A requirement taller than the card is shown as far as it goes, rather than not at all.
    const hidden = left.length === ul.children.length ? left.slice(1) : left;
    return () => {
      for (const li of hidden) li.hidden = true;
      const more = card.querySelector('.more');
      if (hidden.length) { more.textContent = `and ${hidden.length} more`; more.hidden = false; }
    };
  }
  const marks = card.querySelector('.marks');
  if (marks) {
    const { clientWidth: w, clientHeight: h, childElementCount: n } = marks;
    let side = 26;
    while (side > 6 && Math.ceil(n / Math.max(1, Math.floor((w + 4) / (side + 4)))) * (side + 4) - 4 > h) side -= 1;
    return () => marks.style.setProperty('--side', `${side}px`);
  }
  // Where the words of a card leave no room for what stands under them, they are cut by whole lines.
  const goal = card.querySelector('.goal');
  const last = card.lastElementChild;
  if (goal && last !== goal) {
    const over = last.offsetTop + last.offsetHeight - (card.clientHeight - parseFloat(getComputedStyle(card).paddingBottom));
    const line = parseFloat(getComputedStyle(goal).lineHeight);
    const lines = Math.floor((goal.clientHeight - over + 1) / line);
    if (over > 1) return () => { goal.hidden = lines < 1; goal.style.webkitLineClamp = lines; };
  }
  return null;
}
