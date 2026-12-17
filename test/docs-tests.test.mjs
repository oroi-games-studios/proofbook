// The code repository's tests on the pages: which page a test belongs to, the generated test pages, and the module
// map. A studio's own reader of its code (site.config.json, tests.reader) is tested in the studio's repository.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { featureKindOfPath, parseFeature, renderModuleMap, settingsOf, siteConfigOf } from '../src/docs/lib.mjs';
import {
  assignTests, isProgramDir, moduleLayers, renderTestPage, renderTestPages, rowNamesTest, testKindsOf, testPagePath,
} from '../src/docs/tests.mjs';

// A studio with two kinds of test page: unit specs, matched by path and listed with their cases, and play tests,
// matched by name anywhere in a check and listed with the levels they run on.
const CONFIG = siteConfigOf({
  title: 'A studio',
  tests: {
    kinds: {
      unit: { title: 'unit tests', noun: 'spec', how: 'Run by `npm test`.' },
      play: { title: 'play tests', way: 'autoplay', match: 'name', cases: false, runsLabel: 'Levels', runsNone: 'any level' },
    },
  },
});
const KINDS = settingsOf(CONFIG).TEST_KINDS;

const page = (rel, data, validation = '') => parseFeature(`---
${Object.entries(data).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}
---

## Requirements

- **${data.key}-R1** (must · spec) One.
- **${data.key}-R2** (must · spec) Two.

## How it is validated

| Req | Way | Check |
|---|---|---|
${validation}
`, rel, CONFIG);

const CORE = page('products/game/modules/GameCore.md', { title: 'GameCore', key: 'CORE', kind: 'module' },
  '| CORE-R1 | unit test | `Game.Unit.Core.Score` |\n| CORE-R2 | autoplay | PlayBoot on the first level |');
const HOST = page('products/game/modules/GameTestHost.md', { title: 'GameTestHost', key: 'HOST', kind: 'module' });
const FEATURE = page('products/game/scoring.md', { title: 'Scoring', key: 'SCO', kind: 'feature' },
  '| SCO-R2 | unit test | `Game.Unit.Core.Score.A score` |');
const CATALOGUE = {
  commit: '0123456789abcdef',
  label: 'main',
  source: 'https://example.com/code/blob/main/',
  modules: [],
  tests: [
    { name: 'Game.Unit.Core.Score', kind: 'unit', module: 'GameCore', file: 'src/core/score.test.js', line: 7, about: 'Scores.', cases: [{ describe: ['A score'], it: 'starts at nought', skipped: false }] },
    { name: 'Game.Unit.Core.Timer', kind: 'unit', module: 'GameCore', file: 'src/core/timer.test.js', line: 3, about: '', cases: [] },
    { name: 'Game.Unit.Core.Hosted', kind: 'unit', module: 'GameTestHost', also: ['GameCore'], file: 'src/host/hosted.test.js', line: 9, about: '', cases: [] },
    { name: 'PlayBoot', kind: 'play', module: 'GameTestHost', file: 'src/host/boot.js', line: null, description: 'Boots the game.', runs: [], cases: [] },
    { name: 'Other.Thing', kind: 'lint', module: 'GameCore', file: 'src/core/lint.js', line: 1, cases: [] },
  ],
};

describe('the kinds of test page', () => {
  it('fills in what a studio leaves out', () => {
    const { lint } = testKindsOf({ tests: { kinds: { lint: {} } } });
    assert.deepEqual(lint, {
      file: 'lint-tests.md', title: 'lint tests', heading: 'Lint tests', column: 'Lint', way: 'unit test', how: '', noun: 'test',
      match: 'path', cases: true, runsLabel: 'Runs with', runsNone: 'any',
    });
  });

  it('names none for a studio with no tests', () => {
    assert.deepEqual(testKindsOf({}), {});
    assert.deepEqual(testKindsOf(siteConfigOf()), {});
  });
});

describe('which page a test belongs to', () => {
  it('a row names a test by itself, a prefix, a part of it, or a test matched by name as a word', () => {
    const unit = CATALOGUE.tests[0];
    assert.ok(rowNamesTest('Game.Unit.Core.Score', unit, KINDS));
    assert.ok(rowNamesTest('Game.Unit.Core', unit, KINDS));
    assert.ok(rowNamesTest('Game.Unit.Core.Score.A score', unit, KINDS));
    assert.ok(!rowNamesTest('Game.Unit.Core.Sco', unit, KINDS));
    assert.ok(rowNamesTest('PlayBoot on the first level', CATALOGUE.tests[3], KINDS));
    assert.ok(!rowNamesTest('PlayBootFast', CATALOGUE.tests[3], KINDS));
  });

  it("gives a module the tests in it and those that name it in also, and a page the tests its rows name", () => {
    const pages = assignTests([CORE, HOST, FEATURE], CATALOGUE, KINDS);
    const names = (p, kind) => pages.get(p.path)[kind].map((e) => `${e.test.name}${e.reqs.length ? ` ${e.reqs.join(',')}` : ''}`);
    assert.deepEqual(names(CORE, 'unit'), ['Game.Unit.Core.Hosted', 'Game.Unit.Core.Score CORE-R1', 'Game.Unit.Core.Timer']);
    assert.deepEqual(names(CORE, 'play'), ['PlayBoot CORE-R2']);
    assert.deepEqual(names(HOST, 'unit'), ['Game.Unit.Core.Hosted']);
    assert.deepEqual(names(HOST, 'play'), ['PlayBoot']);
    assert.deepEqual(names(FEATURE, 'unit'), ['Game.Unit.Core.Score SCO-R2']);
    assert.deepEqual(names(FEATURE, 'play'), []);
  });

  it('gives every requirement to a test a row names for all of them', () => {
    const all = page('products/game/all.md', { title: 'All', key: 'ALL', kind: 'feature' }, '| all | unit test | `Game.Unit.Core.Timer` |');
    assert.deepEqual(assignTests([all], CATALOGUE, KINDS).get(all.path).unit.map((e) => e.reqs), [['ALL-R1', 'ALL-R2']]);
  });

  it('ignores a test of a kind the studio does not name', () => {
    const pages = assignTests([CORE], CATALOGUE, KINDS);
    assert.equal(Object.values(pages.get(CORE.path)).flat().some((e) => e.test.name === 'Other.Thing'), false);
  });

  it("gives a capability nothing, even a test its rows name: its tests are its products'", () => {
    const cap = page('capabilities/scores.md', { title: 'Scores', key: 'SCORE', kind: 'capability' }, '| SCORE-R1 | unit test | `Game.Unit.Core.Score` |');
    assert.equal(assignTests([cap], CATALOGUE, KINDS).has(cap.path), false);
  });

  it('gives a stub nothing', () => {
    const stub = { ...CORE, data: { ...CORE.data, stub: true } };
    assert.equal(assignTests([stub], CATALOGUE, KINDS).has(stub.path), false);
  });
});

describe('the generated pages', () => {
  it('lies in a folder named as its page, which is no page of its own', () => {
    assert.equal(testPagePath('products/game/scoring.md', 'unit', KINDS), 'products/game/scoring/unit-tests.md');
    assert.equal(featureKindOfPath('products/game/scoring/unit-tests.md', CONFIG), null);
    assert.equal(featureKindOfPath('products/game/modules/GameCore/play-tests.md', CONFIG), null);
  });

  it('lists each test with its requirements, source and cases, and links back to its page', () => {
    const text = renderTestPages([CORE, HOST, FEATURE], CATALOGUE, KINDS)['products/game/modules/GameCore/unit-tests.md'];
    assert.match(text, /^---\ntitle: "GameCore: unit tests"\n/);
    assert.match(text, /generated: tests/);
    assert.match(text, /label: "Unit tests"\n  order: 1\n/);
    assert.match(text, /3 specs, 1 case\./);
    assert.match(text, /The unit tests on main \(commit `0123456789`\) that check \[GameCore\]\(\.\.\/GameCore\.md\)\. Run by `npm test`\./);
    assert.match(text, /\| \[CORE-R1\]\(\.\.\/GameCore\.md#requirements\) \|/);
    assert.match(text, /\(https:\/\/example\.com\/code\/blob\/main\/src\/core\/score\.test\.js#L7\)/);
    assert.match(text, /### Game\.Unit\.Core\.Score\n\n.*\n\n> Scores\.\n\n- \*\*A score\*\*\n  - starts at nought/);
    assert.match(text, /A single test, with no cases of its own\./);
  });

  it('lists a test with no cases as a table of what it does and what it runs with', () => {
    const text = renderTestPage(CORE, 'play', [{ test: CATALOGUE.tests[3], reqs: ['CORE-R2'] }], CATALOGUE, KINDS);
    assert.match(text, /label: "Play tests"\n  order: 2\n/);
    assert.match(text, /\| Test \| What it does \| Levels \| Requirements \| Source \|/);
    assert.match(text, /\| `PlayBoot` \| Boots the game\. \| any level \| \[CORE-R2\]/);
    assert.match(text, /: 1 test\./);
  });

  it('names a source file without a link where the catalogue has no source', () => {
    const text = renderTestPage(CORE, 'play', [{ test: CATALOGUE.tests[3], reqs: [] }], { ...CATALOGUE, source: undefined }, KINDS);
    assert.match(text, /\| — \| boot\.js \|/);
  });

  it('writes no page with no catalogue or no kinds', () => {
    assert.deepEqual(renderTestPages([CORE], null, KINDS), {});
    assert.deepEqual(renderTestPages([CORE], CATALOGUE, {}), {});
  });
});

describe('the module map', () => {
  it('layers each module above what it builds on and drops the edges reached through another', () => {
    const { layer, direct } = moduleLayers([
      { name: 'Core', deps: [] },
      { name: 'Model', deps: ['Core'] },
      { name: 'Game', deps: ['Core', 'Model', 'Elsewhere'] },
    ]);
    assert.deepEqual(Object.fromEntries(layer), { Core: 0, Model: 1, Game: 2 });
    assert.deepEqual(direct.get('Game'), ['Model']);
  });

  it('survives a cycle', () => {
    const { layer } = moduleLayers([{ name: 'A', deps: ['B'] }, { name: 'B', deps: ['A'] }]);
    assert.deepEqual([...layer.keys()].sort(), ['A', 'B']);
  });

  it('tells a program by its Programs folder', () => {
    assert.ok(isProgramDir('Source/Programs/Compiler'));
    assert.ok(!isProgramDir('Source/Compiler'));
  });

  const mod = (name) => page(`products/game/modules/${name}.md`, { title: name, key: name.toUpperCase().slice(0, 8), kind: 'module' });

  it("draws programs apart, the modules outside the product under the studio's name for them, and names a module nothing declares", () => {
    const pages = ['Core', 'Model', 'Probe', 'Compiler', 'Stub', 'Gone'].map(mod);
    const repo = { config: siteConfigOf({ ...CONFIG, modules: { outside: 'Outside: the engine' } }), features: pages, tests: { commit: '0123456789abcdef', label: 'main', tests: [], modules: [
      { name: 'Core', dir: 'P/Core', deps: [], program: false, declared: true },
      { name: 'Model', dir: 'P/Model', deps: ['Core'], program: false, declared: true },
      { name: 'Probe', dir: 'P/Probe', deps: ['Model', 'Engine'], program: false, declared: true },
      { name: 'Compiler', dir: 'G/Programs/Compiler', deps: ['Model'], program: true, declared: true },
      { name: 'Stub', dir: 'P/Stub', deps: ['Core'], program: false, declared: false },
      { name: 'Engine', dir: 'G/Engine', deps: [], program: false, declared: true },
    ] } };
    const text = renderModuleMap(repo, { path: 'products/game/README.md' }, pages);
    assert.match(text, /subgraph Programs\[[^\]]*\]\n    Compiler\n  end/);
    assert.match(text, /subgraph Outside\["Outside: the engine"\]\n    Engine\n  end/);
    assert.match(text, / {2}Probe -\.-> Engine/);
    assert.match(text, / {2}Model --> Core/);
    assert.match(text, /\| program \| \[Compiler\]\(modules\/Compiler\.md\)/);
    assert.match(text, /\| 2 \| \[Probe\][^\n]*\| Engine \|/);
    assert.match(text, /\| Layer \| Module \| Builds on \| Built on by \| Outside \| Unit \| Play \|/);
    assert.match(text, /declared by nothing that loads it: Stub\./);
    assert.match(text, /Not found in the code repository: Gone\./);
    assert.doesNotMatch(text, / {4}Stub\n/);
    assert.match(text, /at main \(commit `0123456789`\)/);
  });

  it('links a module\'s count of tests to its test page', () => {
    const core = page('products/game/modules/Core.md', { title: 'Core', key: 'CORE', kind: 'module' });
    const repo = { config: CONFIG, features: [core], tests: { commit: '0123456789abcdef', label: 'main', modules: [{ name: 'Core', dir: 'P/Core', deps: [] }], tests: [
      { name: 'Game.Unit.Core.A', kind: 'unit', module: 'Core', file: 'a.js', line: 1, cases: [] },
      { name: 'Game.Unit.Core.B', kind: 'unit', module: 'Core', file: 'b.js', line: 1, cases: [] },
    ] } };
    assert.match(renderModuleMap(repo, { path: 'products/game/README.md' }, [core]), /\| \[2\]\(modules\/Core\/unit-tests\.md\) \| — \|/);
  });

  it('treats a catalogue written before programs were read by the folder, and every module as declared', () => {
    const pages = ['Model', 'Compiler'].map(mod);
    const repo = { config: CONFIG, features: pages, tests: { commit: '0123456789abcdef', tests: [], modules: [
      { name: 'Model', dir: 'P/Model', deps: [] },
      { name: 'Compiler', dir: 'G/Programs/Compiler', deps: ['Model'] },
    ] } };
    const text = renderModuleMap(repo, { path: 'products/game/README.md' }, pages);
    assert.match(text, /\| program \| \[Compiler\]/);
    assert.doesNotMatch(text, /declared by nothing/);
  });
});
