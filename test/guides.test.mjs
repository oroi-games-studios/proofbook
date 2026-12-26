// The guides against the code: every link leads somewhere, every example reads, every call and field the code knows is
// written up, and the extension the guide builds is taken from the page and run.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { METHODS } from '../src/core/extension.mjs';
import { readCards } from '../src/docs/cards.mjs';
import { NOT_MADE_YET, PLAY_DRIVERS, PLAY_FIELDS, PLAY_OUTCOMES, PROOF_FIELDS, WAYS, checkRepo, parseFeature, siteConfigOf } from '../src/docs/lib.mjs';
import { docOf, resolver } from '../src/site/canvas/board.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pages = ['README.md', 'CONTRIBUTING.md', 'docs', 'skills'].flatMap((f) => (f.endsWith('.md') ? [f] : fs.readdirSync(path.join(ROOT, f), { recursive: true }).filter((x) => x.endsWith('.md')).map((x) => path.posix.join(f, x.split(path.sep).join('/')))));
const blocks = (text) => [...text.matchAll(/^```(\w+)(?: file=(\S+))?\n([\s\S]*?)^```$/gm)].map(([, lang, file, code]) => ({ lang, file, code }));
const anchors = (text) => new Set([...text.replace(/^```[\s\S]*?^```$/gm, '').matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')));

describe('the guides', () => {
  test('every link leads somewhere, to the heading it names', () => {
    const broken = [];
    for (const page of pages) {
      for (const m of read(page).replace(/^```[\s\S]*?^```$/gm, '').matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^https?:/.test(m[1])) continue;
        const [file, anchor] = m[1].split('#');
        const target = file ? path.join(path.dirname(page), file) : page;
        if (!fs.existsSync(path.join(ROOT, target))) broken.push(`${page}: ${m[1]}`);
        else if (anchor && !anchors(read(target)).has(anchor)) broken.push(`${page}: ${m[1]} (no such heading)`);
      }
    }
    assert.deepEqual(broken, []);
  });

  test('every JSON and YAML example reads', () => {
    for (const page of pages) for (const { lang, code } of blocks(read(page))) {
      if (lang === 'json') assert.doesNotThrow(() => JSON.parse(code), `${page}: ${code.slice(0, 80)}`);
      if (lang === 'yaml') assert.doesNotThrow(() => YAML.parse(code), `${page}: ${code.slice(0, 80)}`);
    }
  });

  test('every call, field, outcome, driver and way the code knows is written up', () => {
    const has = (page, names) => names.forEach((n) => assert.ok(read(page).includes(n), `${page} says nothing of ${n}`));
    has('docs/protocol.md', METHODS.map((m) => `\`${m}\``));
    has('docs/asking-for-runs.md', [...PLAY_OUTCOMES, ...PLAY_DRIVERS.filter((d) => !NOT_MADE_YET.drivers.includes(d)), ...PLAY_FIELDS.filter((f) => !NOT_MADE_YET.playFields.includes(f))].map((x) => `\`${x}\``));
    has('docs/asking-for-pictures.md', PROOF_FIELDS.filter((f) => !NOT_MADE_YET.proofFields.includes(f)).map((x) => `\`${x}\``));
    has('docs/choosing-checks.md', WAYS.map((w) => `\`${w}\``));
    has('docs/limits.md', Object.values(NOT_MADE_YET).flat());
  });

  test('the board the guide shows opens, and every card on it is found', () => {
    const doc = docOf(JSON.parse(blocks(read('docs/canvas.md')).find((b) => b.lang === 'json').code));
    const resolve = resolver(readCards(path.join(ROOT, 'examples/shoplist/design')));
    assert.deepEqual(doc.nodes.filter((n) => n.type === 'file').map(resolve), [{ card: 'SHLIST' }, { card: 'SHLIST', req: 'SHLIST-R1' }]);
    assert.ok(doc.edges.every((e) => doc.nodes.some((n) => n.id === e.fromNode) && doc.nodes.some((n) => n.id === e.toNode)));
  });

  test('the feature page the guide shows whole passes check', () => {
    const page = blocks(read('docs/writing-pages.md')).find((b) => b.code.startsWith('---\ntitle')).code;
    const feature = parseFeature(page, 'products/shoplist/the-list.md', siteConfigOf());
    assert.equal(feature.requirements.length, 1);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-guide-'));
    fs.cpSync(path.join(ROOT, 'examples/shoplist/design'), root, { recursive: true });
    fs.writeFileSync(path.join(root, 'products/shoplist/the-list.md'), page);
    assert.deepEqual(checkRepo(root).errors, []);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('the extension the guide builds conforms, and finds what the guide says it finds', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-guide-'));
    fs.cpSync(path.join(ROOT, 'template/design'), path.join(root, 'design'), { recursive: true });
    for (const { file, code } of blocks(read('docs/extensions/any-language.md')).filter((b) => b.file)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), code);
    }
    const run = () => spawnSync(process.execPath, [path.join(ROOT, 'src/cli.mjs'), 'conformance', 'lock'], { cwd: root, encoding: 'utf8' });
    const good = run();
    assert.equal(good.status, 0, good.stdout + good.stderr);
    // "Leave turns out, and the solver would take them for the same": the conformance test says so.
    const file = path.join(root, 'proof/extension.py');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('state_hash([lock.dials, lock.turns])', 'state_hash([lock.dials])'));
    const bad = run();
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /for two states that differ/);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
