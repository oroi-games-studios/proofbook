// Reads JUnit XML, which most test runners can write, into the one report format. A test names the requirements it
// checks in its own name: "adds a line [SHLIST-R1]".

import { requirementTags } from '../docs/match.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, x, d, n) => (x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(Number(d)) : ENTITIES[n] ?? all));
const attributes = (s) => Object.fromEntries([...s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], text(m[2] ?? m[3])]));

export function readJunit(xml) {
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  if (!/<testsuites?[\s>/]/.test(clean)) throw new Error('not a JUnit report: it has no <testsuite>');
  const tests = [];
  for (const m of clean.matchAll(/<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const a = attributes(m[1]);
    const inside = m[2] ?? '';
    const problem = /<(failure|error)\b((?:[^>"']|"[^"]*"|'[^']*')*)/.exec(inside);
    const full = [a.classname, a.name].filter(Boolean).join('.');
    const { ids, bare } = requirementTags(full);
    tests.push({
      name: bare, outcome: problem ? 'fail' : /<skipped\b/.test(inside) ? 'skip' : 'pass', requirements: ids,
      detail: problem ? (attributes(problem[2]).message ?? problem[1]).split('\n')[0] : '',
    });
  }
  return { format: 'proofbook-test-report/v1', tests };
}
