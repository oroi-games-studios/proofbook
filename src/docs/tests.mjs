// The tests the code repository holds, and which page each one belongs to.
//
// `proofbook tests` runs the studio's own reader (site.config.json, tests.reader), which reads the code
// repository at a ref, never its working tree, and returns what validation/tests.json holds:
//
//   { ref, label, commit, source, modulesFrom,
//     modules: [{ name, dir, deps, program, declared }],
//     tests:   [{ name, kind, module, also, file, line, about, description, runs, cases: [{ describe, it, skipped }] }] }
//
// `kind` is one of the kinds of test page the studio names (tests.kinds); `also` names the modules a test belongs to
// besides the one it lies in; `source` is the URL a test's file is linked under. `proofbook index` then
// writes, beside each page that has tests, one generated page per kind (unit-tests.md, …).
//
// A test belongs to a page when the page's "How it is validated" names it (or a prefix of it, or a part of it; a kind
// matched by name is named anywhere in the check), and to a module's page when it lies in that module or names it in
// `also`.

import path from 'node:path';

/**
 * The kinds of test page the studio names, each with the file it is written to, how it is titled, the column the
 * module map counts it in, the way a row that names it is checked by, how its tests run, and how they are matched:
 *   { unit: { file, title, heading, column, way, how, noun, match: 'path' | 'name', cases: true | false, runsLabel, runsNone } }
 */
export function testKindsOf(config) {
  const kinds = config?.tests?.kinds ?? {};
  return Object.fromEntries(Object.entries(kinds).map(([id, k]) => {
    const title = k.title ?? `${id} tests`;
    return [id, {
      file: k.file ?? `${id}-tests.md`,
      title,
      heading: k.heading ?? title.replace(/^./, (c) => c.toUpperCase()),
      column: k.column ?? id.replace(/^./, (c) => c.toUpperCase()),
      way: k.way ?? 'unit test',
      how: k.how ?? '',
      noun: k.noun ?? 'test',
      match: k.match ?? 'path',
      cases: k.cases ?? true,
      runsLabel: k.runsLabel ?? 'Runs with',
      runsNone: k.runsNone ?? 'any',
    }];
  }));
}

/** Whether a module's folder makes it a program: an executable of its own, not a module a host loads. */
export const isProgramDir = (dir) => /(^|\/)Programs\//.test(dir);

const under = (name, prefix) => name === prefix || name.startsWith(`${prefix}.`);
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a validation row's check names a test: the test, a prefix of it, or a part of it; a test of a kind matched
 * by name is named by its name anywhere in the check, as a word.
 */
export function rowNamesTest(check, test, kinds = {}) {
  if (kinds[test.kind]?.match === 'name') return new RegExp(String.raw`(^|[^A-Za-z0-9])${escapeRegExp(test.name)}([^A-Za-z0-9]|$)`).test(check);
  return under(test.name, check) || under(check, test.name);
}

/**
 * Each page's tests, by page path and kind: [{ test, reqs }], `reqs` the requirements on that page whose rows name it.
 * A capability has none of its own: its tests are its products'. `features` is lib.mjs's loadRepo().features.
 */
export function assignTests(features, catalogue, kinds) {
  const tests = (catalogue?.tests ?? []).filter((t) => kinds[t.kind]);
  const byModule = new Map(features.filter((f) => f.kind === 'module').map((f) => [f.module, f]));
  const pages = new Map();
  const add = (f, t, reqs) => {
    const byKind = pages.get(f.path) ?? Object.fromEntries(Object.keys(kinds).map((k) => [k, []]));
    const have = byKind[t.kind].find((e) => e.test.name === t.name);
    if (have) have.reqs = [...new Set([...have.reqs, ...reqs])];
    else byKind[t.kind].push({ test: t, reqs: [...reqs] });
    pages.set(f.path, byKind);
  };
  for (const f of features.filter((x) => !x.data.stub && x.kind !== 'capability')) {
    for (const t of tests) {
      const rows = f.validation.filter((v) => rowNamesTest(v.check, t, kinds));
      if (rows.length) add(f, t, rows.flatMap((r) => (r.reqs.includes('all') ? f.requirements.map((q) => q.id) : r.reqs)));
    }
  }
  for (const t of tests) {
    for (const name of [t.module, ...(t.also ?? [])]) {
      const home = name && byModule.get(name);
      if (home && !home.data.stub) add(home, t, []);
    }
  }
  for (const byKind of pages.values()) for (const list of Object.values(byKind)) list.sort((a, b) => a.test.name.localeCompare(b.test.name));
  return pages;
}

// ---------- the generated pages ----------

const escapeCell = (s) => String(s).replace(/\|/g, '\\|');
const sourceLink = (t, catalogue) => {
  const name = path.posix.basename(t.file);
  if (!catalogue.source) return name;
  return `[${name}](${catalogue.source}${t.file.split('/').map(encodeURIComponent).join('/')}${t.line ? `#L${t.line}` : ''})`;
};

/** The cases of a test, as a nested list under the groups (Describes) they lie in. */
function caseList(cases) {
  const out = [];
  let prev = [];
  for (const c of cases) {
    let same = 0;
    while (same < prev.length && same < c.describe.length && prev[same] === c.describe[same]) same++;
    for (let d = same; d < c.describe.length; d++) out.push(`${'  '.repeat(d)}- **${c.describe[d]}**`);
    out.push(`${'  '.repeat(c.describe.length)}- ${c.it}${c.skipped ? ' *(skipped)*' : ''}`);
    prev = c.describe;
  }
  return out.join('\n');
}

const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The text of one generated test page: the tests of one kind that belong to `feature`. */
export function renderTestPage(feature, kind, entries, catalogue, kinds) {
  const k = kinds[kind];
  const back = `../${path.posix.basename(feature.path)}`;
  const title = `${feature.data.title}: ${k.title}`;
  const at = catalogue.label ?? catalogue.ref;
  const caseCount = entries.reduce((n, e) => n + (e.test.cases?.length ?? 0), 0);
  const counted = k.cases ? `${plural(entries.length, k.noun)}, ${plural(caseCount, 'case')}` : plural(entries.length, k.noun);
  const req = (id) => `[${id}](${back}#requirements)`;
  const lines = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(`The ${k.title} on ${at} that check ${feature.data.title}: ${counted}.`)}`,
    'generated: tests',
    'sidebar:',
    `  label: ${JSON.stringify(k.heading)}`,
    `  order: ${Object.keys(kinds).indexOf(kind) + 1}`,
    '---',
    '',
    `The ${k.title} on ${at} (commit \`${catalogue.commit.slice(0, 10)}\`) that check [${feature.data.title}](${back}).${k.how ? ` ${k.how}` : ''}`,
    'A test that a requirement names is listed with it; the others are the module\'s own, which no requirement claims yet.',
    '',
    '_Generated by `proofbook index` from the code repository\'s tests, which `proofbook tests` reads; never edited by hand._',
    '',
  ];
  if (!k.cases) {
    lines.push(`| Test | What it does | ${k.runsLabel} | Requirements | Source |`, '|---|---|---|---|---|');
    for (const { test: t, reqs } of entries) {
      lines.push(`| \`${t.name}\` | ${escapeCell(t.description ?? t.about ?? '')} | ${(t.runs ?? []).map((x) => `\`${x}\``).join(', ') || k.runsNone} | ${reqs.map(req).join(', ') || '—'} | ${sourceLink(t, catalogue)} |`);
    }
    return `${lines.join('\n')}\n`;
  }
  lines.push('| Test | Cases | Requirements | Source |', '|---|---|---|---|');
  for (const { test: t, reqs } of entries) lines.push(`| [\`${t.name}\`](#${anchor(t.name)}) | ${t.cases?.length || '—'} | ${reqs.map(req).join(', ') || '—'} | ${sourceLink(t, catalogue)} |`);
  for (const { test: t, reqs } of entries) {
    lines.push('', `### ${t.name}`, '');
    lines.push(`${t.module ? `In ${t.module}` : 'In'} · ${sourceLink(t, catalogue)}${reqs.length ? ` · checks ${reqs.map(req).join(', ')}` : ''}`, '');
    if (t.about) lines.push(`> ${t.about}`, '');
    lines.push(t.cases?.length ? caseList(t.cases) : 'A single test, with no cases of its own.');
  }
  return `${lines.join('\n')}\n`;
}

/** The heading anchor Starlight gives a test's name. */
export const anchor = (name) => name.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/ /g, '-');

/** Where a page's test pages lie: in a folder named as the page, beside it. */
export const testPagePath = (featurePath, kind, kinds) => `${featurePath.replace(/\.md$/, '')}/${kinds[kind].file}`;

/** Every generated test page, by path. */
export function renderTestPages(features, catalogue, kinds) {
  const out = {};
  if (!catalogue || !Object.keys(kinds).length) return out;
  for (const [page, byKind] of assignTests(features, catalogue, kinds)) {
    const f = features.find((x) => x.path === page);
    for (const kind of Object.keys(kinds)) if (byKind[kind].length) out[testPagePath(page, kind, kinds)] = renderTestPage(f, kind, byKind[kind], catalogue, kinds);
  }
  return out;
}

// ---------- the module map ----------

/** The modules' layers: a module is one above the highest it builds on; the transitive edges are dropped. */
export function moduleLayers(modules) {
  const byName = new Map(modules.map((m) => [m.name, m]));
  const layer = new Map();
  const visiting = new Set();
  const depth = (name) => {
    if (layer.has(name)) return layer.get(name);
    if (visiting.has(name)) return 0; // a cycle: a build refuses one, so a malformed description read
    visiting.add(name);
    const d = Math.max(-1, ...(byName.get(name)?.deps ?? []).filter((x) => byName.has(x)).map(depth)) + 1;
    visiting.delete(name);
    layer.set(name, d);
    return d;
  };
  modules.forEach((m) => depth(m.name));
  const reach = new Map();
  const reachOf = (name) => {
    if (reach.has(name)) return reach.get(name);
    const set = new Set();
    reach.set(name, set);
    for (const d of byName.get(name)?.deps ?? []) if (byName.has(d)) { set.add(d); reachOf(d).forEach((x) => set.add(x)); }
    return set;
  };
  const direct = new Map(modules.map((m) => {
    const deps = m.deps.filter((d) => byName.has(d));
    return [m.name, deps.filter((d) => !deps.some((o) => o !== d && reachOf(o).has(d)))];
  }));
  return { layer, direct };
}
