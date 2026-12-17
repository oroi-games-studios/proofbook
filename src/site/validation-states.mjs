// Fills in the states a page leaves places for, from the latest test runs, in the browser. The pages hold no result:
// they say where a requirement's state goes (data-req), where a feature's counts go (data-features), where its tests
// go (data-req-tests) and where the runs read are named (data-proofbook-runs). Matching is match.mjs's, as the CLI's is.

import { countStates, loadLatest, requirementStatus, resultsOfRuns } from '../docs/match.mjs';
import { captureViews, failuresFirst, pictureUrl } from './pictures.mjs';

// The prefix of the site's classes and attributes. The page names it, since a site may choose its own.
const P = document.querySelector('meta[name="proofbook-prefix"]')?.content ?? 'proofbook';

const OUTCOME = { pass: 'pass', fail: 'fail', skip: 'skipped' };

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) {
    let reason = `${r.status}`;
    try { reason = (await r.json()).error ?? reason; } catch { /* not JSON */ }
    throw new Error(reason);
  }
  return r.json();
}

const el = (tag, attrs = {}, text = '') => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};

function setState(span, state, title = '') {
  span.textContent = state;
  span.className = `${P}-state ${P}-state-${state.replace(' ', '-')}`;
  if (title) span.title = title;
}

function fillCounts(span, statuses) {
  const c = countStates(statuses);
  span.replaceChildren(...['pass', 'fail', 'not run', 'no check'].filter((s) => c[s]).map((s) => {
    const part = el('span', { class: `${P}-count ${P}-state-${s.replace(' ', '-')}` }, `${c[s]} ${s}`);
    return part;
  }));
  if (!statuses.length) span.textContent = '—';
}

/**
 * The tests that decided one requirement, check by check, in a list folded until it is opened; a check no run has
 * reached says so, so a state of "not run" shows what is missing.
 */
function fillTests(details, status) {
  if (!status.checks.length) return;
  const all = status.checks.flatMap((c) => c.result?.names ?? []);
  const failed = all.filter((t) => t.outcome === 'fail').length;
  const skipped = all.filter((t) => t.outcome === 'skip').length;
  const unrun = status.checks.filter((c) => !c.result).length;
  const counts = [
    all.length ? `${all.length} test${all.length === 1 ? '' : 's'}` : '',
    failed ? `${failed} failed` : '',
    skipped ? `${skipped} skipped` : '',
    unrun ? `${unrun} check${unrun === 1 ? '' : 's'} with no result` : '',
  ].filter(Boolean);
  const parts = [el('summary', {}, counts.join(', '))];
  // The failed checks first, then those with no result, then those that passed.
  const rank = (c) => (c.result?.result === 'fail' ? 0 : c.result?.result === 'pass' ? 2 : 1);
  const checks = status.checks.map((c, i) => [c, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([c]) => c);
  for (const c of checks) {
    parts.push(el('p', { class: `${P}-tests-check` }, `${c.way}: ${c.check}`));
    if (!c.result) {
      parts.push(el('p', { class: `${P}-tests-none` }, 'No result: no published run reached it.'));
      continue;
    }
    const pictures = c.way === 'picture';
    const list = el('ul', pictures ? { class: `${P}-tests-pictures` } : {});
    for (const t of pictures ? failuresFirst(c.result.names ?? []) : c.result.names ?? []) {
      const li = el('li');
      li.append(el('span', { class: `${P}-outcome ${P}-outcome-${t.outcome}` }, OUTCOME[t.outcome] ?? t.outcome), ` ${t.name.slice(c.check.length).replace(/^\./, '') || t.name}`);
      if (pictures && c.result.run) {
        li.append(el('div', { class: `${P}-pictures`, 'data-pictures-run': t.from?.run ?? c.result.run, 'data-pictures-proof': t.name }));
      }
      list.append(li);
    }
    if (!c.result.names?.length) list.append(el('li', {}, c.result.result));
    parts.push(list);
  }
  details.replaceChildren(...parts);
  if (failed) details.classList.add(`${P}-tests-failed`);
  details.hidden = false;
  // The pictures are read only when the list is first opened, so a page with many stays quick and calm.
  if (details.querySelector(`.${P}-pictures`)) {
    details.addEventListener('toggle', () => {
      if (details.open) for (const box of details.querySelectorAll(`.${P}-pictures:not([data-read])`)) fillPictures(box);
    });
  }
}

/** The captures of one picture test, from its record: a thumbnail each, the failed first, each opening full size. */
async function fillPictures(box) {
  box.dataset.read = '';
  const { picturesRun: run, picturesProof: proof } = box.dataset;
  let views;
  try {
    views = captureViews(await getJson(pictureUrl('/results', run, `artifacts/${proof}/record.json`)));
  } catch (e) {
    box.replaceChildren(el('p', { class: `${P}-tests-none` }, `No pictures: ${e.message}`));
    return;
  }
  if (!views.length) {
    box.replaceChildren(el('p', { class: `${P}-tests-none` }, 'No pictures in this run.'));
    return;
  }
  box.replaceChildren(...views.map((v) => {
    const figure = el('figure', { class: `${P}-picture${v.failed ? ` ${P}-picture-failed` : ''}` });
    const link = el('a', { href: pictureUrl('/results', run, v.full), target: '_blank', rel: 'noopener', title: `${v.label}: open full size` });
    link.append(el('img', { src: pictureUrl('/results', run, v.thumb), alt: `${proof}, ${v.label}${v.marked ? ', each problem marked' : ''}`, loading: 'lazy', decoding: 'async' }));
    const caption = el('figcaption', {}, v.label);
    for (const f of v.failures) caption.append(el('span', { class: `${P}-picture-problem`, title: `${f.rule}: ${f.detail}` }, `${f.rule}: ${f.detail}`));
    figure.append(link, caption);
    return figure;
  }));
}

function fillRuns(box, runs, problems) {
  const items = runs.map((r) => {
    const li = el('li');
    li.append(el('code', {}, r.run), ` ${r.date ?? ''} · commit ${String(r.commit ?? '?').slice(0, 10)}${r.dirty ? ', with uncommitted changes' : ''} · ${r.suites.join(', ')}`);
    return li;
  });
  const parts = [el('p', {}, runs.length ? 'The states below come from these runs, the latest of each suite:' : 'No test run has been published yet.')];
  if (items.length) {
    const list = el('ul');
    list.append(...items);
    parts.push(list);
  }
  for (const p of problems) parts.push(el('p', { class: `${P}-runs-problem` }, `Not read: ${p}`));
  box.replaceChildren(...parts);
}

function unavailable(reason) {
  for (const span of document.querySelectorAll('[data-req]')) setState(span, 'unknown', `No results: ${reason}`);
  for (const span of document.querySelectorAll('[data-features]')) span.textContent = '—';
  for (const box of document.querySelectorAll(`[data-${P}-runs]`)) {
    box.replaceChildren(el('p', { class: `${P}-runs-problem` }, `No test results could be read (${reason}). The requirements and their checks stand; their states are unknown.`));
  }
}

async function main() {
  if (!document.querySelector(`[data-req], [data-features], [data-${P}-runs]`)) return;
  let index;
  let latest;
  try {
    index = await getJson('/requirements.json');
    latest = await loadLatest((p) => getJson(`/results/${p}`));
  } catch (e) {
    unavailable(e.message);
    return;
  }
  const { results } = resultsOfRuns(index.features, latest.runs, latest.tests);
  const byReq = new Map();
  const byPath = new Map();
  for (const f of index.features) {
    const statuses = requirementStatus(f, results);
    byPath.set(f.path, statuses);
    for (const s of statuses) byReq.set(s.id, s);
  }
  for (const span of document.querySelectorAll('[data-req]')) {
    const s = byReq.get(span.dataset.req);
    if (s) setState(span, s.state, s.checks.map((c) => `${c.way}: ${c.check} — ${c.result?.result ?? 'no result'}`).join('\n'));
  }
  for (const details of document.querySelectorAll('[data-req-tests]')) {
    const s = byReq.get(details.dataset.reqTests);
    if (s) fillTests(details, s);
  }
  for (const span of document.querySelectorAll('[data-features]')) {
    fillCounts(span, span.dataset.features.split(' ').flatMap((p) => byPath.get(p) ?? []));
  }
  for (const box of document.querySelectorAll(`[data-${P}-runs]`)) fillRuns(box, latest.runs, latest.problems);
}

main();
