// What the site adds to the repository's Markdown as it renders it:
//   - a relative link to a .md page becomes the page's route;
//   - a ```mermaid block becomes a diagram;
//   - a page with requirements gets a line after its title saying what it is (its product, key and consumers), a line
//     at the end of How it is validated linking its generated test pages, and at its very end a Results table: each
//     requirement, how it is checked, and places the browser fills with its state and the tests that decided it.
//     Tests and their results are always the last thing on a page;
//   - a page the canvas has a card or a board for gets a link to it.
// Every reading of a page goes through tools/features/lib.mjs, as the CLI's does.

import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, SITE_CONFIG, featureKindOfPath, loadRepo, parseFeature, parseFrontmatter, placeOf, routeForPath, settingsOf, toPosix } from '../docs/lib.mjs';
import { testPagePath } from '../docs/tests.mjs';
import { canvasHref } from '../docs/cards.mjs';

const ROOT = REPO_ROOT;
const S = settingsOf(SITE_CONFIG);
const X = S.prefix; // the prefix of the site's classes: the kit's own name

// The repository read once for a burst of pages (a build renders hundreds), and again once it may have changed.
let cached = { at: 0, repo: null };
function repoNow() {
  if (!cached.repo || Date.now() - cached.at > 5000) cached = { at: Date.now(), repo: loadRepo(ROOT) };
  return cached.repo;
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function walk(node, visit, parent = null, index = 0) {
  visit(node, parent, index);
  (node.children ?? []).forEach((child, i) => walk(child, visit, node, i));
}

function rewriteLink(node, relPath) {
  const url = node.url ?? '';
  if (/^[a-z]+:/i.test(url) || url.startsWith('#') || url.startsWith('/')) return;
  const [file, anchor] = url.split('#');
  if (!file.toLowerCase().endsWith('.md')) return;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(relPath), file));
  node.url = routeForPath(target) + (anchor ? `#${anchor}` : '');
}

/**
 * The requirements and how each is checked. Each state, and the tests that decided it, are filled in by the browser
 * from the latest test runs (src/scripts/validation-states.mjs): the page holds no result.
 */
function glance(feature, place, toCanvas) {
  const rows = feature.requirements.map((r) => {
    const checks = feature.validation.filter((v) => v.reqs.includes(r.id) || v.reqs.includes('all'));
    const ways = [...new Set(checks.map((c) => c.way))].join(', ') || '—';
    const id = escapeHtml(r.id);
    const tests = `<details class="${X}-tests" data-req-tests="${id}" hidden></details>`;
    const state = checks.length
      ? `<span class="${X}-state" data-req="${id}">…</span>`
      : `<span class="${X}-state ${X}-state-no-check">no check</span>`;
    return `<tr><td class="${X}-id">${id}</td><td>${escapeHtml(r.priority)}</td><td>${escapeHtml(r.text)}${tests}</td><td>${escapeHtml(ways)}</td><td>${state}</td></tr>`;
  });
  const consumers = (feature.data.consumers ?? []).map((c) => `<span class="${X}-chip">${escapeHtml(c)}</span>`).join(' ');
  const kicker = `${escapeHtml(place)}${feature.kind === 'feature' ? ' feature' : ''} · ${feature.data.key} · ${consumers}`;
  const way = toCanvas ? `<p class="${X}-note">${toCanvas}</p>` : '';
  if (feature.data.stub) {
    return { top: `<div class="${X}-glance ${X}-stub not-content"><p class="${X}-kicker">${kicker}</p><p class="${X}-note">A stub: its place, its goal and its consumers are written; its requirements are not yet.</p>${way}</div>`, results: null };
  }
  const unchecked = feature.data.unchecked
    ? `<p class="${X}-note ${X}-unchecked">Written up from the feature record: its musts are still to be given checks.</p>`
    : '';
  const top = `<div class="${X}-glance not-content"><p class="${X}-kicker">${kicker}</p>${unchecked}${way}</div>`;
  const results = `<div class="${X}-glance not-content">
<table><thead><tr><th>Id</th><th>Priority</th><th>Requirement</th><th>Checked by</th><th>State</th></tr></thead>
<tbody>${rows.join('')}</tbody></table>
<p class="${X}-note">States come from the latest test runs, read as the page opens; <a href="/validation/status/">the validation status</a> names the runs.</p>
</div>`;
  return { top, results };
}

/** The page's generated test pages (proofbook index), each linked with its count; null when it has none. */
function testPagesLine(relPath) {
  const links = Object.entries(S.TEST_KINDS).flatMap(([kind, k]) => {
    const rel = testPagePath(relPath, kind, S.TEST_KINDS);
    if (!fs.existsSync(path.join(ROOT, rel))) return [];
    const counted = /: ([^:]+)\.$/.exec(parseFrontmatter(fs.readFileSync(path.join(ROOT, rel), 'utf8')).data.description ?? '')?.[1];
    return [`<a href="${routeForPath(rel)}">${escapeHtml(k.heading)}</a>${counted ? ` (${escapeHtml(counted)})` : ''}`];
  });
  return links.length ? `<p class="${X}-test-pages"><strong>Every test in the code repository that checks it:</strong> ${links.join(' · ')}</p>` : null;
}

/** The links from a page to where it lies on the canvas; null for one that has no place there. */
function canvasLinks(relPath) {
  const repo = repoNow();
  const href = canvasHref(repo, relPath);
  if (!href) return null;
  // A whole product is a board, and a card among the others.
  const product = repo.products.find((p) => p.path === relPath);
  const link = (to, words) => `<a class="${X}-on-canvas" href="${escapeHtml(to)}">${words}</a>`;
  return product ? `${link(href, 'Its board on the canvas')} · ${link(`/canvas/?card=${encodeURIComponent(product.id)}`, `Among the other ${escapeHtml(S.P.many)}`)}` : link(href, 'On the canvas');
}

export default function remarkFeatures() {
  return (tree, file) => {
    const relPath = toPosix(path.relative(ROOT, file.path));

    walk(tree, (node, parent, index) => {
      if (node.type === 'link') rewriteLink(node, relPath);
      if (node.type === 'code' && node.lang === 'mermaid' && parent) {
        parent.children[index] = { type: 'html', value: `<pre class="mermaid not-content">${escapeHtml(node.value)}</pre>` };
      }
    });

    const toCanvas = canvasLinks(relPath);
    const feature = featureKindOfPath(relPath) ? parseFeature(fs.readFileSync(file.path, 'utf8'), relPath) : null;
    if (!feature?.kind) {
      if (toCanvas) tree.children.unshift({ type: 'html', value: `<p class="${X}-note not-content">${toCanvas}</p>` });
      return;
    }
    const { top, results } = glance(feature, placeOf(repoNow(), feature), toCanvas);
    // At the end of How it is validated: the page's test pages.
    const line = testPagesLine(relPath);
    if (line) {
      const headings = tree.children.map((n, i) => (n.type === 'heading' && n.depth === 2 ? i : -1)).filter((i) => i >= 0);
      const validated = headings.find((i) => tree.children[i].children?.[0]?.value === 'How it is validated');
      if (validated !== undefined) tree.children.splice(headings.find((i) => i > validated) ?? tree.children.length, 0, { type: 'html', value: line });
    }
    // The results go last, under a heading of their own, so they are in the page's contents.
    if (results) {
      tree.children.push(
        { type: 'heading', depth: 2, children: [{ type: 'text', value: 'Results' }] },
        { type: 'html', value: results },
      );
    }
    const first = tree.children.findIndex((n) => n.type === 'heading' && n.depth === 2);
    tree.children.splice(first < 0 ? 0 : first, 0, { type: 'html', value: top }); // before the Goal
  };
}
