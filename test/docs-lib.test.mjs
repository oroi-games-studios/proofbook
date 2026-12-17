import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkRepo, contentIdForPath, featureKindOfPath, latestReading, latestResult, loadLatest, loadRepo, matchRun,
  metricsReport, parseFeature, parseMetric, proofFingerprint, readScreens, requestFingerprint, parseRequirementLine, partOfPath, placeOf, readReport, readRunFolder,
  readSiteConfig, renderBlocks, replaceBlock, requirementsIndex, requirementStatus, requirementTags, resultsOfRuns, routeForPath,
  scaffold, suiteOfReport, tokensCss, updateLatest, writeKeepingEndings,
} from '../src/docs/lib.mjs';
import { resultsBytesGetter, resultsGetter, resultsSource, safePicturePath, safeResultsPath } from '../src/docs/s3.mjs';
import { resultsMiddleware } from '../src/site/results-route.mjs';

// The studio these tests write their pages for: its own site.config.json, so the kit's tests pass in any studio's
// repository, whatever that studio's own configuration.
export const KIT_CONFIG = {
  title: 'A studio',
  product: { dir: 'products', one: 'product', many: 'products', title: 'Products', featureKind: 'feature' },
  groups: { games: 'Games', apps: 'Apps', teaching: 'Teaching', studio: 'The studio', tools: "The studio's own tools", dormant: 'Dormant' },
  sold: ['games', 'apps', 'teaching', 'studio'],
  proofTool: 'lookbook',
  playTool: 'proving-ground',
};

const CAPABILITY = `---
title: Thing
description: A thing.
key: THG
kind: capability
consumers: [player]
products: [game]
retired: [THG-R9]
---

## Goal

Goal.

## Who uses it

The player.

## How it works

It works.

## Requirements

- **THG-R1** (must · spec) It does one thing.
- **THG-R2** (should · assumption #12) It does another.

## Not part of it

None.

## Decisions

None.

## How it is validated

| Req | Way | Check |
|---|---|---|
| THG-R1 | unit test | \`Spec.Thing\` |
`;

// A feature: the same page, of the other kind, in the product "game".
const FEATURE = CAPABILITY.replace('kind: capability', 'kind: feature').replace('key: THG', 'key: GMF')
  .replace(/THG-R/g, 'GMF-R').replace('products: [game]\n', '');
const FEATURE_PATH = 'products/game/thing.md';

// A strategy page of the area "game": an audience, an approach and a metric check.
const STRATEGY = CAPABILITY.replace('kind: capability', 'kind: strategy').replace('key: THG', 'key: GMMGOAL')
  .replace(/THG-R/g, 'GMMGOAL-R').replace('products: [game]\n', '').replace('[player]', '[player, follower]')
  .replace('## Who uses it', '## Audience').replace('## How it works', '## Approach')
  .replace('| GMMGOAL-R1 | unit test | `Spec.Thing` |', '| GMMGOAL-R1 | metric | Steam / Wishlists >= 1000 |');
const STRATEGY_PATH = 'strategy/game/goals.md';

// A stub: a page whose place, goal and consumers are written, and whose requirements are not yet.
const STUB = `---
title: Later
description: Still to come.
key: LTR
kind: feature
consumers: [player]
stub: true
---

## Goal

Goal.

## Who uses it

The player.

## How it works

Not written up yet.

## Requirements

Not written up yet.

## Not part of it

Not written up yet.

## Decisions

None.

## How it is validated

Not written up yet.
`;

/** A minimal repository in a temp folder: two people, a product, a capability; any page replaced or added. */
function fixture(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-pages-'));
  const all = {
    'README.md': '---\ntitle: Home\n---\n',
    'people/README.md': '---\ntitle: People\n---\n\n<!-- features:people:start -->\n<!-- features:people:end -->\n',
    'capabilities/README.md': '---\ntitle: Capabilities\n---\n',
    'products/README.md': '---\ntitle: Products\n---\n',
    'people/player.md': '---\ntitle: Player\n---\n',
    'people/follower.md': '---\ntitle: Follower\n---\n',
    'products/game/README.md': '---\ntitle: Game\nusers: [player]\ngroup: games\n---\n',
    'capabilities/thing.md': CAPABILITY,
    'site.config.json': JSON.stringify(KIT_CONFIG),
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

const messages = (root) => checkRepo(root).errors.map((e) => e.message);
// The fixture's configuration, as the kit reads it, for what is not read from a repository (scaffold, parseFeature).
const CFG = readSiteConfig(fixture());
const AREA = { 'strategy/README.md': '---\ntitle: Strategy\n---\n', 'strategy/game/README.md': '---\ntitle: Game marketing\n---\n' };

describe('a requirement line', () => {
  test('is read into its id, priority, source, issue and text', () => {
    assert.deepEqual(parseRequirementLine('- **THG-R2** (should · assumption #12) It does another.'), {
      id: 'THG-R2', key: 'THG', letter: 'R', priority: 'should', source: 'assumption', issue: 12, text: 'It does another.',
    });
    assert.equal(parseRequirementLine('- THG-R2 should do it'), null);
  });
});

describe('check', () => {
  test('a well-formed capability, feature and strategy page pass', () => {
    assert.deepEqual(messages(fixture({ [FEATURE_PATH]: FEATURE, [STRATEGY_PATH]: STRATEGY, ...AREA })), []);
  });

  test('a must with no check fails, unless the page is marked unchecked, which then warns', () => {
    const bare = FEATURE.replace('| GMF-R1 | unit test | `Spec.Thing` |\n', '');
    assert.match(messages(fixture({ [FEATURE_PATH]: bare })).join('\n'), /GMF-R1 is a must with no check/);
    const marked = bare.replace('kind: feature', 'kind: feature\nunchecked: true');
    const { errors, warnings } = checkRepo(fixture({ [FEATURE_PATH]: marked }));
    assert.deepEqual(errors, []);
    assert.match(warnings.map((w) => w.message).join('\n'), /1 must\(s\) with no check yet/);
  });

  test('a page marked unchecked whose musts all have checks is told to drop the mark', () => {
    const marked = FEATURE.replace('kind: feature', 'kind: feature\nunchecked: true');
    assert.match(messages(fixture({ [FEATURE_PATH]: marked })).join('\n'), /remove "unchecked: true"/);
  });

  test('an unknown way, a bad metric check and a requirement of another key fail', () => {
    const bad = FEATURE.replace('| GMF-R1 | unit test |', '| GMF-R1 | gauntlet |')
      .replace('- **GMF-R2**', '- **XYZ-R2**');
    const found = messages(fixture({ [FEATURE_PATH]: bad })).join('\n');
    assert.match(found, /unknown way "gauntlet"/);
    assert.match(found, /XYZ-R2 does not carry the page's key GMF/);
    const metric = STRATEGY.replace('Steam / Wishlists >= 1000', 'lots of wishlists');
    assert.match(messages(fixture({ [STRATEGY_PATH]: metric, ...AREA })).join('\n'), /a metric check reads/);
  });

  test("a strategy page's sections are Goal, Audience, Approach and the rest, and its consumers are people", () => {
    const wrong = STRATEGY.replace('## Audience', '## Who uses it');
    assert.match(messages(fixture({ [STRATEGY_PATH]: wrong, ...AREA })).join('\n'), /sections must be, in order: Goal, Audience, Approach/);
    const product = STRATEGY.replace('[player, follower]', '[game]');
    assert.match(messages(fixture({ [STRATEGY_PATH]: product, ...AREA })).join('\n'), /unknown consumer "game" \(a person in people\/\)/);
  });

  test("a feature may name its product as a consumer; a strategy page needs its area's README", () => {
    assert.deepEqual(messages(fixture({ [FEATURE_PATH]: FEATURE.replace('[player]', '[player, game]') })), []);
    assert.match(messages(fixture({ [STRATEGY_PATH]: STRATEGY, 'strategy/README.md': '---\ntitle: S\n---\n' })).join('\n'), /strategy area game has no README\.md/);
  });

  test('a product with an unknown group or user, and a key used twice, fail', () => {
    const found = messages(fixture({
      'products/game/README.md': '---\ntitle: Game\nusers: [nobody]\ngroup: sold\n---\n',
      [FEATURE_PATH]: FEATURE.replace('key: GMF', 'key: THG').replace(/GMF-R/g, 'THG-R').replace('retired: [THG-R9]', 'retired: []'),
    })).join('\n');
    assert.match(found, /unknown user "nobody"/);
    assert.match(found, /group is one of games, apps, teaching, studio, tools, dormant/);
    assert.match(found, /key THG is also/);
  });

  test('a product that names no group fails', () => {
    const found = messages(fixture({ 'products/game/README.md': '---\ntitle: Game\nusers: [player]\n---\n' })).join('\n');
    assert.match(found, /group is one of games, apps, teaching, studio, tools, dormant/);
  });

  test("a game's features each name a known aspect", () => {
    const game = '---\ntitle: Game\nusers: [player]\ngroup: games\nlayout: game\n---\n';
    const missing = messages(fixture({ 'products/game/README.md': game, [FEATURE_PATH]: FEATURE })).join('\n');
    assert.match(missing, /a feature of a game names its aspect/);
    const unknown = messages(fixture({ 'products/game/README.md': game, [FEATURE_PATH]: FEATURE.replace('kind: feature', 'kind: feature\naspect: story') })).join('\n');
    assert.match(unknown, /aspect is one of mechanics, content, presentation, interface, platforms/);
    assert.deepEqual(messages(fixture({ 'products/game/README.md': game, [FEATURE_PATH]: FEATURE.replace('kind: feature', 'kind: feature\naspect: mechanics') })), []);
  });

  test("a product that names sections has every feature in one of them, listed under it", () => {
    const tool = '---\ntitle: Game\nusers: [player]\ngroup: tools\nsections:\n  plan: Plan\n  post: Post\n---\n';
    const missing = messages(fixture({ 'products/game/README.md': tool, [FEATURE_PATH]: FEATURE })).join('\n');
    assert.match(missing, /section is one of plan, post/);
    const stray = messages(fixture({ [FEATURE_PATH]: FEATURE.replace('kind: feature', 'kind: feature\nsection: plan') })).join('\n');
    assert.match(stray, /section is named only where the overview names sections/);
    const repo = loadRepo(fixture({ 'products/game/README.md': tool, [FEATURE_PATH]: FEATURE.replace('kind: feature', 'kind: feature\nsection: post') }));
    assert.match(renderBlocks(repo)['products/game/README.md'].product, /#### Post\n\n\| Feature [\s\S]*\[Thing\]/);
  });

  test('a section with no overview, and a broken link, fail', () => {
    const found = messages(fixture({ 'people/README.md': null, 'people/player.md': '---\ntitle: P\n---\n\n[x](nowhere.md)\n' })).join('\n');
    assert.match(found, /a section of the site has a README\.md: its overview/);
    assert.match(found, /broken link: nowhere\.md/);
  });

  test('a stub has no requirements, and a page with none is a stub', () => {
    assert.deepEqual(messages(fixture({ 'products/game/later.md': STUB })), []);
    assert.match(messages(fixture({ 'products/game/later.md': STUB.replace('stub: true\n', '') })).join('\n'), /no requirements/);
  });
});

describe('proof requests', () => {
  // A feature of "game" that asks for one still and checks GMF-R1 with it, and the tool's overview.
  const PROOF = `proof:\n  - id: GMF-P1\n    subject: screen:title\n    show: The title screen on a first run\n    kind: still\n    settings: { resolution: 1920x1080 }\n`;
  const ASKS = FEATURE.replace('retired: [GMF-R9]\n', `retired: [GMF-R9]\n${PROOF}`)
    .replace('| GMF-R1 | unit test | `Spec.Thing` |', '| GMF-R1 | unit test | `Spec.Thing` |\n| GMF-R1 | picture | GMF-P1 |');
  const TOOL = {
    'products/lookbook/README.md': '---\ntitle: Lookbook\nusers: [player]\ngroup: tools\n---\n\n<!-- features:proofs:start -->\n<!-- features:proofs:end -->\n',
  };

  test('a request names its id, subject, what it shows and its kind; a picture row checks with it', () => {
    const { errors, warnings } = checkRepo(fixture({ [FEATURE_PATH]: ASKS, ...TOOL }));
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
    const p = parseFeature(ASKS, FEATURE_PATH, CFG).proof[0];
    assert.deepEqual([p.id, p.product, p.subject, p.kind], ['GMF-P1', 'game', 'screen:title', 'still']);
  });

  test('a bad id, kind or subject, a missing show and an unknown product fail', () => {
    const bad = ASKS.replace('id: GMF-P1', 'id: XYZ-P1').replace('kind: still', 'kind: poster')
      .replace('subject: screen:title', 'subject: title').replace('show: The title screen on a first run', 'show: ""')
      .replace('    settings:', '    product: nowhere\n    settings:');
    const found = messages(fixture({ [FEATURE_PATH]: bad, ...TOOL })).join('\n');
    assert.match(found, /proof XYZ-P1 does not carry the page's key GMF/);
    assert.match(found, /kind is one of still, turntable, video/);
    assert.match(found, /subject reads "<kind>:<name>"/);
    assert.match(found, /say what it shows/);
    assert.match(found, /unknown product "nowhere"/);
    assert.match(found, /picture GMF-P1 names no proof this page asks for/);
  });

  test('a request on a page of no product names its product', () => {
    const cap = CAPABILITY.replace('retired: [THG-R9]\n', `retired: [THG-R9]\n${PROOF.replace('GMF-P1', 'THG-P1')}`);
    assert.match(messages(fixture({ 'capabilities/thing.md': cap, ...TOOL })).join('\n'), /proof THG-P1: name its product/);
    const named = cap.replace('    kind: still', '    product: game\n    kind: still');
    assert.deepEqual(messages(fixture({ 'capabilities/thing.md': named, ...TOOL })), []);
  });

  test('a proof id in a row of another way fails; one asked for and never checked warns', () => {
    const otherWay = ASKS.replace('| GMF-R1 | picture | GMF-P1 |', '| GMF-R1 | review | GMF-P1 |');
    assert.match(messages(fixture({ [FEATURE_PATH]: otherWay, ...TOOL })).join('\n'), /GMF-P1 is a proof: its way is picture/);
    const unused = ASKS.replace('\n| GMF-R1 | picture | GMF-P1 |', '');
    const { warnings } = checkRepo(fixture({ [FEATURE_PATH]: unused }));
    const said = warnings.map((w) => w.message).join('\n');
    assert.match(said, /proof GMF-P1 is asked for, and no picture row checks with it/);
  });

  test('a page cites only a proof that is asked for, and not in code', () => {
    const found = messages(fixture({
      [FEATURE_PATH]: ASKS, ...TOOL,
      'people/player.md': '---\ntitle: P\n---\n\n<figure class="kit-proof" data-proof="GMF-P1"></figure>\n<figure class="kit-proof" data-proof="GMF-P7"></figure>\n\nWritten as \`data-proof="GMF-P8"\`, it cites nothing.\n',
    })).join('\n');
    assert.match(found, /cites proof GMF-P7, which no page asks for/);
    assert.doesNotMatch(found, /GMF-P1, which|GMF-P8/);
  });

  test('a product names the screens it supports on its overview, and a request asks for them all or by name', () => {
    const overview = '---\ntitle: Game\nusers: [player]\ngroup: games\nscreens:\n  - { name: mobile, size: 390x844 }\n  - { name: desktop, size: 1440x900 }\n---\n';
    const all = ASKS.replace('settings: { resolution: 1920x1080 }', 'settings: { screens: supported }');
    assert.deepEqual(messages(fixture({ 'products/game/README.md': overview, [FEATURE_PATH]: all, ...TOOL })), []);
    const named = ASKS.replace('settings: { resolution: 1920x1080 }', 'settings: { screens: [mobile, tablet] }');
    assert.match(messages(fixture({ 'products/game/README.md': overview, [FEATURE_PATH]: named, ...TOOL })).join('\n'), /game supports no screen "tablet"/);
    assert.match(messages(fixture({ [FEATURE_PATH]: all, ...TOOL })).join('\n'), /asks for screens, and game names none it supports/);
    const bad = overview.replace('size: 1440x900', 'size: wide');
    assert.match(messages(fixture({ 'products/game/README.md': bad, ...TOOL })).join('\n'), /screen "desktop": size reads/);
    assert.deepEqual(readScreens([{ name: 'hd', size: '1920x1080', scale: 150 }]).screens, [{ name: 'hd', width: 1920, height: 1080, scale: 150 }]);
    assert.match(readScreens([{ name: 'Big', size: 'large', scale: 900 }]).problems.join('\n'), /kebab-case[\s\S]*size reads[\s\S]*scale is the interface scale/);
    const index = requirementsIndex(loadRepo(fixture({ 'products/game/README.md': overview, [FEATURE_PATH]: all, ...TOOL })));
    assert.deepEqual(index.screens.game.map((s) => s.name), ['mobile', 'desktop']);
  });

  test('the fingerprint follows what is asked for, not how it is written', () => {
    const a = { product: 'game', subject: 'screen:title', show: 'x', kind: 'still', settings: { a: 1, b: 2 } };
    assert.equal(proofFingerprint(a), proofFingerprint({ ...a, settings: { b: 2, a: 1 } }));
    assert.notEqual(proofFingerprint(a), proofFingerprint({ ...a, kind: 'video' }));
  });

  test('requirements.json carries each request with its fingerprint and the requirements it checks; the tool lists them', () => {
    const repo = loadRepo(fixture({ [FEATURE_PATH]: ASKS, ...TOOL }));
    const p = requirementsIndex(repo).features.find((f) => f.key === 'GMF').proof[0];
    assert.deepEqual([p.id, p.reqs, p.fingerprint.length], ['GMF-P1', ['GMF-R1'], 16]);
    const block = renderBlocks(repo)['products/lookbook/README.md'].proofs;
    assert.match(block, /#### Game/);
    assert.match(block, /\| GMF-P1 \| The title screen on a first run \| `screen:title` \| still \|/);
  });
});

describe('run requests', () => {
  // A feature of "game" that asks for every level to be won, and checks GMF-R1 with it; the Proving ground's overview.
  const PLAY = `play:\n  - id: GMF-A1\n    subject: level:*\n    show: Every campaign level is won by a replayed line\n    outcome: win\n    driver: replay\n`;
  const ASKS = FEATURE.replace('retired: [GMF-R9]\n', `retired: [GMF-R9]\n${PLAY}`)
    .replace('| GMF-R1 | unit test | `Spec.Thing` |', '| GMF-R1 | unit test | `Spec.Thing` |\n| GMF-R1 | autoplay | GMF-A1 |');
  const GROUND = {
    'products/proving-ground/README.md': '---\ntitle: Proving ground\nusers: [player]\ngroup: tools\n---\n\n<!-- features:plays:start -->\n<!-- features:plays:end -->\n',
  };

  test('a run names its id, subject (one, or every one with *), what it plays and its outcome; an autoplay row checks with it', () => {
    const { errors, warnings } = checkRepo(fixture({ [FEATURE_PATH]: ASKS, ...GROUND }));
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
    const p = parseFeature(ASKS, FEATURE_PATH, CFG).play[0];
    assert.deepEqual([p.id, p.product, p.subject, p.outcome, p.driver], ['GMF-A1', 'game', 'level:*', 'win', 'replay']);
  });

  test('a bad id, outcome, driver or subject, and a reach with no state, fail', () => {
    const bad = ASKS.replace('id: GMF-A1', 'id: XYZ-A1').replace('outcome: win', 'outcome: triumph')
      .replace('driver: replay', 'driver: luck').replace('subject: level:*', 'subject: everything');
    const found = messages(fixture({ [FEATURE_PATH]: bad, ...GROUND })).join('\n');
    assert.match(found, /run XYZ-A1 does not carry the page's key GMF/);
    assert.match(found, /outcome is one of win, lose, complete, reach, survive, impossible/);
    assert.match(found, /driver is one of replay, script, solver, random/);
    assert.match(found, /subject reads "<kind>:<name>" or "<kind>:\*"/);
    assert.match(found, /autoplay GMF-A1 names no run this page asks for/);
    const reach = ASKS.replace('outcome: win', 'outcome: reach');
    assert.match(messages(fixture({ [FEATURE_PATH]: reach, ...GROUND })).join('\n'), /an outcome of reach names the state/);
    const named = reach.replace('    driver: replay\n', '    driver: replay\n    settings: { state: credits }\n');
    assert.deepEqual(messages(fixture({ [FEATURE_PATH]: named, ...GROUND })), []);
  });

  test('a run id in a row of another way fails; one asked for and never checked warns', () => {
    const otherWay = ASKS.replace('| GMF-R1 | autoplay | GMF-A1 |', '| GMF-R1 | picture | GMF-A1 |');
    assert.match(messages(fixture({ [FEATURE_PATH]: otherWay, ...GROUND })).join('\n'), /GMF-A1 is a run: its way is autoplay/);
    const unused = ASKS.replace('\n| GMF-R1 | autoplay | GMF-A1 |', '');
    assert.match(checkRepo(fixture({ [FEATURE_PATH]: unused })).warnings.map((w) => w.message).join('\n'), /run GMF-A1 is asked for, and no autoplay row checks with it/);
  });

  test('requirements.json carries each run with its fingerprint; the Proving ground lists them; a driver changes the fingerprint', () => {
    const repo = loadRepo(fixture({ [FEATURE_PATH]: ASKS, ...GROUND }));
    const p = requirementsIndex(repo).features.find((f) => f.key === 'GMF').play[0];
    assert.deepEqual([p.id, p.reqs, p.outcome, p.driver, p.fingerprint.length], ['GMF-A1', ['GMF-R1'], 'win', 'replay', 16]);
    const block = renderBlocks(repo)['products/proving-ground/README.md'].plays;
    assert.match(block, /\| GMF-A1 \| Every campaign level is won by a replayed line \| `level:\*` \| win \|/);
    const { id, ...rest } = parseFeature(ASKS, FEATURE_PATH, CFG).play[0];
    assert.notEqual(requestFingerprint(rest), requestFingerprint({ ...rest, driver: 'solver' }));
  });
});

describe('where a page lies', () => {
  test("a page's kind, product, part and area come from where it lies", () => {
    assert.equal(featureKindOfPath('capabilities/sign-in.md', CFG), 'capability');
    assert.equal(featureKindOfPath('products/game/shared-lists.md', CFG), 'feature');
    assert.equal(featureKindOfPath('products/game/mcp/list-tools.md', CFG), 'feature');
    assert.equal(featureKindOfPath('products/game/mcp/deeper/x.md', CFG), null);
    assert.equal(featureKindOfPath('products/game/README.md', CFG), null);
    assert.equal(featureKindOfPath('strategy/game/goals.md', CFG), 'strategy');
    assert.equal(featureKindOfPath('strategy/game/README.md', CFG), null);
    assert.equal(featureKindOfPath('people/player.md', CFG), null);
    assert.equal(partOfPath('products/game/mcp/list-tools.md', CFG), 'mcp');
    assert.equal(partOfPath('products/game/shared-lists.md', CFG), null);
    const s = parseFeature(STRATEGY, STRATEGY_PATH, CFG);
    assert.deepEqual([s.kind, s.area, s.product], ['strategy', 'game', null]);
  });

  test('a page route and its content id agree', () => {
    assert.equal(routeForPath('README.md'), '/');
    assert.equal(routeForPath('products/game/README.md'), '/products/game/');
    assert.equal(routeForPath('strategy/game/goals.md'), '/strategy/game/goals/');
    assert.equal(contentIdForPath('README.md'), 'index');
    assert.equal(contentIdForPath('products/game/README.md'), 'products/game/index');
  });

  test('a place is said in words', () => {
    const repo = loadRepo(fixture({ [FEATURE_PATH]: FEATURE, [STRATEGY_PATH]: STRATEGY, ...AREA }));
    assert.deepEqual(repo.features.map((f) => placeOf(repo, f)), ['Capability', 'Game', 'Strategy · Game marketing']);
  });
});

describe('generated blocks', () => {
  test('products are listed by group; a product lists its features and its strategy area', () => {
    const repo = loadRepo(fixture({
      [FEATURE_PATH]: FEATURE, [STRATEGY_PATH]: STRATEGY, ...AREA,
      'products/tool/README.md': '---\ntitle: Tool\ngroup: tools\nusers: [player]\n---\n',
    }));
    const blocks = renderBlocks(repo);
    const all = blocks['products/README.md'].products;
    assert.ok(all.indexOf('### Games') < all.indexOf("### The studio's own tools"));
    assert.match(blocks['products/game/README.md'].product, /\[Thing\]\(thing\.md\)[\s\S]*\[Game marketing\]\(\.\.\/\.\.\/strategy\/game\/README\.md\): 1 pages/);
    assert.match(blocks['strategy/README.md'].strategy, /\| \[Game marketing\]\(game\/README\.md\) \|  \| 1 \| 2 \|/);
    assert.match(blocks['strategy/game/README.md'].area, /\[Thing\]\(goals\.md\)/);
  });

  test("a game's overview lists its features under their aspects", () => {
    const repo = loadRepo(fixture({
      'products/game/README.md': '---\ntitle: Game\nusers: [player]\ngroup: games\nlayout: game\n---\n',
      [FEATURE_PATH]: FEATURE.replace('kind: feature', 'kind: feature\naspect: interface'),
    }));
    const block = renderBlocks(repo)['products/game/README.md'].product;
    assert.match(block, /#### Interface\n\n\| Feature [\s\S]*\[Thing\]\(thing\.md\)/);
    assert.doesNotMatch(block, /#### Mechanics/);
  });

  test("a person's page lists what they can do by product, and the strategy pages that reach them", () => {
    const repo = loadRepo(fixture({ [FEATURE_PATH]: FEATURE, [STRATEGY_PATH]: STRATEGY, ...AREA }));
    const block = renderBlocks(repo)['people/follower.md'].person;
    assert.match(block, /Nothing is written up for them yet/);
    assert.match(block, /\[Thing\]\(\.\.\/strategy\/game\/goals\.md\)/);
    assert.match(renderBlocks(repo)['people/player.md'].person, /\*\*Capabilities\*\*[\s\S]*\*\*Game\*\*/);
  });

  test('a stub is counted as a stub and holds no state', () => {
    const blocks = renderBlocks(loadRepo(fixture({ 'products/game/later.md': STUB })));
    assert.match(blocks['products/game/README.md'].product, /\| \[Later\]\(later\.md\) \| Still to come\. \| stub \| — \|/);
    assert.match(blocks['validation/status.md'].status, /Still to be written up[\s\S]*\[Later\]/);
  });

  test('replaceBlock rewrites only between the markers, and refuses a page without them', () => {
    const text = 'a\n<!-- features:x:start -->\nold\n<!-- features:x:end -->\nb';
    assert.equal(replaceBlock(text, 'x', 'new'), 'a\n<!-- features:x:start -->\nnew\n<!-- features:x:end -->\nb');
    assert.throws(() => replaceBlock('nothing', 'x', 'new'));
  });
});

describe('metric checks', () => {
  const readings = [
    { date: '2026-11-01', channel: 'Steam', metric: 'Wishlists', value: 400 },
    { date: '2026-12-01', channel: 'Steam', metric: 'Wishlists', value: 1200 },
    { date: '2026-12-02', channel: 'Steam', metric: 'Store page visits', value: 9 },
  ];

  test('a metric check is read into its area, channel, metric, comparison and target', () => {
    assert.deepEqual(parseMetric('Steam / Wishlists >= 1000'), { area: null, channel: 'Steam', metric: 'Wishlists', op: '>=', target: 1000 });
    assert.deepEqual(parseMetric('team: X / Followers > 459'), { area: 'team', channel: 'X', metric: 'Followers', op: '>', target: 459 });
    assert.equal(parseMetric('many wishlists'), null);
  });

  test('the latest reading is by date, matched without regard to case', () => {
    assert.equal(latestReading(readings, 'steam', 'wishlists').value, 1200);
    assert.equal(latestReading(readings, 'Steam', 'Reviews'), null);
  });

  test('each metric row becomes a report entry named by its check: pass, fail, or skip with no reading', () => {
    const page = STRATEGY.replace('| GMMGOAL-R1 | metric | Steam / Wishlists >= 1000 |',
      '| GMMGOAL-R1 | metric | Steam / Wishlists >= 1000 |\n| GMMGOAL-R2 | metric | Steam / Store page visits >= 100 |\n| GMMGOAL-R2 | metric | other: X / Followers >= 1 |');
    const repo = loadRepo(fixture({ [STRATEGY_PATH]: page, ...AREA }));
    const report = metricsReport(repo, (area) => (area === 'game' ? readings : null));
    assert.equal(report.format, 'proofbook-test-report/v1');
    assert.deepEqual(report.tests.map((t) => [t.name, t.outcome, t.requirements]), [
      ['Steam / Wishlists >= 1000', 'pass', ['GMMGOAL-R1']],
      ['Steam / Store page visits >= 100', 'fail', ['GMMGOAL-R2']],
      ['other: X / Followers >= 1', 'skip', ['GMMGOAL-R2']],
    ]);
    const { results, errors } = matchRun(repo.features, readReport(report), { run: 'm1', date: '2026-12-05' });
    assert.deepEqual(errors, []);
    assert.deepEqual(requirementStatus(repo.features.find((f) => f.kind === 'strategy'), results).map((s) => s.state), ['pass', 'fail']);
  });
});

describe('matching test reports', () => {
  const twoRows = CAPABILITY.replace('| THG-R1 | unit test | `Spec.Thing` |', '| THG-R1 | unit test | `Spec.Thing` |\n| THG-R2 | unit test | `Live.Thing` |\n| all | review | Someone reads it |');
  const repoOf = () => loadRepo(fixture({ 'capabilities/thing.md': twoRows }));
  const engine = (tests) => ({ succeeded: 0, tests: tests.map(([fullTestPath, state, tags = []]) => ({ fullTestPath, state, tags })) });
  const live = (tests) => ({ format: 'proofbook-test-report/v1', tests: tests.map(([name, outcome, requirements]) => ({ name, outcome, requirements })) });
  const meta = { run: 'r1', date: '2026-12-04T10:00:00Z' };

  test("a tag in a test's name is read, and the name is kept without it", () => {
    assert.deepEqual(requirementTags('Spec.Thing.the scope [THG-R1].refuses a write [THG-R2]'), { ids: ['THG-R1', 'THG-R2'], bare: 'Spec.Thing.the scope.refuses a write' });
  });

  test('both report formats are read; any other file is none', () => {
    const [a, b, c] = readReport(engine([['Spec.Thing.x [THG-R1]', 'Success'], ['Spec.Thing.y', 'Fail', ['THG-R2']], ['Spec.Thing.z', 'NotRun']]));
    assert.deepEqual([a.outcome, a.requirements, b.outcome, b.requirements, c.outcome], ['pass', ['THG-R1'], 'fail', ['THG-R2'], 'skip']);
    assert.equal(readReport({ results: [] }), null);
  });

  test('a unit-test row is passed by the tests under its check that name the requirement', () => {
    const tests = readReport(engine([['Spec.Thing.a [THG-R1]', 'Success'], ['Spec.Thing.b [THG-R1]', 'Success'], ['Spec.Thingamajig.c [THG-R1]', 'Fail']]));
    const { results, errors } = matchRun(repoOf().features, tests, meta);
    assert.deepEqual(errors, []);
    assert.deepEqual(results.map((r) => [r.req, r.result, r.tests]), [['THG-R1', 'pass', { pass: 2, fail: 0, skip: 0 }]]);
  });

  test('a row of another way is settled only by an entry named exactly as its check', () => {
    const tests = readReport(live([['Someone reads it', 'pass', ['THG-R1', 'THG-R2']], ['Someone reads it again', 'fail', ['THG-R1']]]));
    const { results } = matchRun(repoOf().features, tests, meta);
    assert.deepEqual(results.filter((r) => r.way === 'review').map((r) => [r.req, r.result]), [['THG-R1', 'pass'], ['THG-R2', 'pass']]);
  });

  test('a row whose tests ran but none names the requirement gives a warning', () => {
    const { results, warnings } = matchRun(repoOf().features, readReport(engine([['Spec.Thing.a', 'Success']])), meta);
    assert.deepEqual(results, []);
    assert.match(warnings.join('\n'), /THG-R1, Spec\.Thing: 1 test\(s\) ran, none names THG-R1/);
  });

  test('a test naming an id no page holds is an error; one no row reaches is a warning', () => {
    const { errors, warnings } = matchRun(repoOf().features, readReport(engine([['Spec.Thing.a [THG-R7]', 'Success'], ['Other.b [THG-R1]', 'Success']])), meta);
    assert.deepEqual(errors, ['Spec.Thing.a names THG-R7, which no page holds']);
    assert.ok(warnings.includes('Other.b names THG-R1, but no row of capabilities/thing.md reaches it'));
  });

  test('an imported result is for its own requirement only', () => {
    const r = { req: 'THG-R1', way: 'unit test', check: 'Spec.Thing', result: 'pass', date: '2026-12-04' };
    assert.equal(latestResult([r], 'unit test', 'Spec.Thing', 'THG-R2'), null);
    assert.equal(latestResult([r], 'unit test', 'Spec.Thing', 'THG-R1'), r);
  });

  test('a run folder is read whole, each report with its suite', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
    fs.mkdirSync(path.join(dir, 'specs', 'Spec.Thing'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'metrics'));
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(meta));
    fs.writeFileSync(path.join(dir, 'specs', 'Spec.Thing', 'index.json'), `\uFEFF${JSON.stringify(engine([['Spec.Thing.a [THG-R1]', 'Success']]))}`);
    fs.writeFileSync(path.join(dir, 'metrics', 'marketing.json'), JSON.stringify(live([['Someone reads it', 'pass', ['THG-R2']]])));
    fs.writeFileSync(path.join(dir, 'other.json'), '{"x": 1}');
    const run = readRunFolder(dir);
    assert.deepEqual(run.reports.map((r) => [r.suite, r.file]).sort(), [['metrics:marketing', 'metrics/marketing.json'], ['specs:Spec.Thing', 'specs/Spec.Thing/index.json']]);
    assert.equal(run.tests.length, 2);
  });

  test('a suite is named by where its report lies in the run', () => {
    assert.equal(suiteOfReport('specs/TD.Rules/index.json'), 'specs:TD.Rules');
    assert.equal(suiteOfReport('tests/shop-api.json'), 'tests:shop-api');
    assert.equal(suiteOfReport('stray.json'), 'other:stray.json');
  });
});

describe('the latest runs', () => {
  const store = (files) => async (p) => {
    if (!(p in files)) throw new Error(`${p}: (404) Not Found`);
    return files[p];
  };
  const live = (tests) => ({ format: 'proofbook-test-report/v1', tests: tests.map(([name, outcome, requirements]) => ({ name, outcome, requirements })) });

  test("publishing a run moves its suites' latest to it and leaves every other suite's", () => {
    const latest = { suites: { 'specs:A': 'r1', 'metrics:marketing': 'r1' } };
    assert.deepEqual(updateLatest(latest, { run: 'r2', reports: [{ suite: 'metrics:marketing' }] }), { suites: { 'specs:A': 'r1', 'metrics:marketing': 'r2' } });
  });

  test("each suite's tests come only from its own latest run, and the states follow", async () => {
    const page = CAPABILITY.replace('| THG-R1 | unit test | `Spec.Thing` |', '| THG-R1 | review | Someone reads it |');
    const features = loadRepo(fixture({ 'capabilities/thing.md': page })).features;
    const get = store({
      'latest.json': { suites: { 'records:review': 'r2' } },
      'r1/run.json': { run: 'r1', reports: [{ suite: 'records:review', file: 'records/review.json' }] },
      'r1/records/review.json': live([['Someone reads it', 'fail', ['THG-R1']]]),
      'r2/run.json': { run: 'r2', reports: [{ suite: 'records:review', file: 'records/review.json' }] },
      'r2/records/review.json': live([['Someone reads it', 'pass', ['THG-R1']]]),
    });
    const { runs, tests, problems } = await loadLatest(get);
    assert.deepEqual(problems, []);
    const { results } = resultsOfRuns(features, runs, tests);
    assert.deepEqual(requirementStatus(features[0], results).map((s) => s.state), ['pass', 'no check']);
  });

  test('requirements.json holds what the browser matches against, and no result', () => {
    const index = requirementsIndex(loadRepo(fixture({ [STRATEGY_PATH]: STRATEGY, ...AREA })));
    const s = index.features.find((f) => f.kind === 'strategy');
    assert.deepEqual([s.path, s.route, s.key, s.area], [STRATEGY_PATH, '/strategy/game/goals/', 'GMMGOAL', 'game']);
    assert.deepEqual(s.validation[0], { reqs: ['GMMGOAL-R1'], way: 'metric', check: 'Steam / Wishlists >= 1000' });
  });
});

describe('reading results from S3 or a folder', () => {
  test('a results path is a plain path under the root, never out of it', () => {
    assert.equal(safeResultsPath('/r1/specs/A.B/index.json'), 'r1/specs/A.B/index.json');
    for (const bad of ['../x.json', 'r1/../../x.json', 'r1//x.json', 'r1/x y.json', 'C:\\x.json', '']) assert.equal(safeResultsPath(bad), null, bad);
  });

  test('the source is validation/source.json, which the environment overrides; a local dir is used when no S3 is named', () => {
    const root = fixture({ 'validation/source.json': '{"s3": "s3://b/validation/x", "profile": "p", "dir": ".results"}' });
    assert.deepEqual(resultsSource(root, {}), { s3: 's3://b/validation/x/', profile: 'p', dir: null, marketing: null });
    const local = fixture({ 'validation/source.json': '{"s3": null, "dir": ".results", "marketing": "../code/marketing"}' });
    assert.deepEqual(resultsSource(local, {}), { s3: null, profile: null, dir: path.join(local, '.results'), marketing: '../code/marketing' });
    assert.equal(resultsSource(local, { PROOFBOOK_RESULTS_DIR: 'D:/runs' }).dir, 'D:/runs');
  });

  test('a local results folder is read as S3 would be', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'results-'));
    fs.writeFileSync(path.join(dir, 'latest.json'), '\uFEFF{"suites": {}}');
    const get = resultsGetter({ dir, s3: null, profile: null });
    assert.deepEqual(await get('latest.json'), { suites: {} });
    await assert.rejects(get('../latest.json'), /not a results path/);
  });

  test('a picture is a .png under a run\'s artifacts, and nowhere else', () => {
    assert.equal(safePicturePath('/r1/artifacts/APP-P1/home_desktop.small.png'), 'r1/artifacts/APP-P1/home_desktop.small.png');
    for (const bad of ['r1/artifacts/APP-P1/record.json', 'r1/shot.png', 'logo.png', 'r1/proof/APP-P1/a.png', 'r1/artifacts/a.png', 'r1/artifacts/../../x.png', 'artifacts/APP-P1/a.png/x']) {
      assert.equal(safePicturePath(bad), null, bad);
    }
  });

  test('the bytes of a picture are read as they are, from a folder or from S3, never parsed', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'results-'));
    fs.mkdirSync(path.join(dir, 'r1', 'artifacts', 'APP-P1'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'r1', 'artifacts', 'APP-P1', 'a.png'), png);
    assert.deepEqual(await resultsBytesGetter({ dir, s3: null, profile: null })('r1/artifacts/APP-P1/a.png'), png);

    const calls = [];
    const exec = async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { stdout: png }; };
    const fromS3 = resultsBytesGetter({ dir: null, s3: 's3://b/runs/', profile: 'p' }, exec);
    assert.deepEqual(await fromS3('r1/artifacts/APP-P1/a.png'), png);
    assert.deepEqual(calls[0].args.slice(0, 4), ['s3', 'cp', 's3://b/runs/r1/artifacts/APP-P1/a.png', '-']);
    assert.ok(calls[0].args.includes('--profile') && calls[0].args.includes('p'));
    assert.equal(calls[0].opts.encoding, 'buffer');
    await assert.rejects(fromS3('../a.png'), /not a results path/);
    assert.equal(calls.length, 1);

    const json = resultsGetter({ dir: null, s3: 's3://b/', profile: null }, async () => ({ stdout: Buffer.from('\uFEFF{"suites":{}}') }));
    assert.deepEqual(await json('latest.json'), { suites: {} });
  });

  describe('the dev server route', () => {
    const call = (mw, url, method = 'GET') => new Promise((resolve) => {
      const res = {
        headers: {},
        setHeader(k, v) { this.headers[k] = v; },
        end(body) {
          const json = this.headers['Content-Type'] === 'application/json';
          resolve({ status: this.statusCode, body: json ? JSON.parse(body) : body, type: this.headers['Content-Type'], cache: this.headers['Cache-Control'] });
        },
      };
      mw({ url, method }, res, () => resolve({ next: true }));
    });

    test('answers a results file, and passes every other path on', async () => {
      const mw = resultsMiddleware('.', async (p) => ({ read: p }));
      const { status, body } = await call(mw, '/results/r1/run.json');
      assert.deepEqual({ status, body }, { status: 200, body: { read: 'r1/run.json' } });
      assert.deepEqual(await call(mw, '/products/'), { next: true });
    });

    test('refuses a path out of the root, a file that is not JSON and anything but a GET', async () => {
      const mw = resultsMiddleware('.', async () => ({}));
      assert.equal((await call(mw, '/results/..%2Fsecret.json')).status, 400);
      assert.equal((await call(mw, '/results/r1/report.html')).status, 400);
      assert.equal((await call(mw, '/results/latest.json', 'PUT')).status, 400);
    });

    test('a file that is not there is 404', async () => {
      const mw = resultsMiddleware('.', async () => { throw new Error('ENOENT: no such file'); });
      assert.equal((await call(mw, '/results/gone.json')).status, 404);
    });

    test('answers a picture of a run as a PNG that the browser keeps, read as bytes', async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      const read = [];
      const mw = resultsMiddleware('.', async () => { throw new Error('not JSON'); }, async (p) => { read.push(p); return png; });
      const got = await call(mw, '/results/r1/artifacts/APP-P1/home_desktop.small.png');
      assert.equal(got.status, 200);
      assert.equal(got.type, 'image/png');
      assert.match(got.cache, /max-age=\d{7,}/);
      assert.match(got.cache, /immutable/);
      assert.deepEqual(got.body, png);
      await call(mw, '/results/r1/artifacts/APP-P1/home_desktop.small.png');
      assert.deepEqual(read, ['r1/artifacts/APP-P1/home_desktop.small.png'], 'a picture once read is kept');
    });

    test('refuses a picture outside a run\'s artifacts, and reads nothing for it', async () => {
      const read = [];
      const mw = resultsMiddleware('.', async () => ({}), async (p) => { read.push(p); return Buffer.alloc(1); });
      for (const bad of ['/results/r1/shot.png', '/results/logo.png', '/results/r1/proof/a.png', '/results/r1/artifacts/..%2F..%2Fx.png', '/results/r1/artifacts/APP-P1/a%20b.png']) {
        const got = await call(mw, bad);
        assert.equal(got.status, 400, bad);
        assert.equal(got.type, 'application/json', bad);
      }
      assert.equal((await call(mw, '/results/r1/artifacts/APP-P1/a.png', 'POST')).status, 400);
      assert.deepEqual(read, []);
    });

    test('a picture that is not there is 404', async () => {
      const mw = resultsMiddleware('.', async () => ({}), async () => { throw new Error('An error occurred (404) when calling the HeadObject operation: Not Found'); });
      assert.equal((await call(mw, '/results/r1/artifacts/APP-P1/gone.png')).status, 404);
    });
  });
});

describe('new pages', () => {
  test('a scaffolded page of each kind passes check', () => {
    const cap = scaffold('capability', 'new-one', 'NEW', undefined, undefined, CFG);
    const feature = scaffold('feature', 'game/new-two', 'NTW', undefined, undefined, CFG);
    const strategy = scaffold('strategy', 'game/new-three', 'NTH', undefined, undefined, CFG);
    assert.deepEqual([cap.path, feature.path, strategy.path], ['capabilities/new-one.md', 'products/game/new-two.md', 'strategy/game/new-three.md']);
    const root = fixture({ 'capabilities/thing.md': null, [cap.path]: cap.text, [feature.path]: feature.text, [strategy.path]: strategy.text, ...AREA });
    assert.deepEqual(messages(root), []);
  });

  test('scaffold refuses a bad slug, key, kind or path', () => {
    const bad = (kind, name, key = 'KEY') => assert.throws(() => scaffold(kind, name, key, undefined, undefined, CFG), undefined, `${kind} ${name}`);
    bad('capability', 'Bad Slug');
    bad('capability', 'ok', 'k');
    bad('module', 'game/X');
    bad('nonsense', 'game/x');
    bad('feature', 'no-product');
    bad('feature', 'a/b/c/d');
    bad('feature', 'game/modules/x');
    bad('strategy', 'game');
    bad('strategy', 'game/a/b');
  });

  test('tokens become custom properties under the kit\'s name, and a role naming an unknown colour is refused', () => {
    const css = tokensCss({ color: { lava: '#c4502f' }, role: { accent: 'lava' }, font: {}, type: {} }, 'kit');
    assert.match(css, /--kit-color-lava: #c4502f;/);
    assert.match(css, /--kit-accent: var\(--kit-color-lava\);/);
    assert.throws(() => tokensCss({ color: {}, role: { accent: 'blue' } }));
  });
});

// A module of the product "game": its own sections, its name as the code names it, people, products or modules as
// its consumers. A product with modules lists them.
const MODULE_PAGE = FEATURE.replace('kind: feature', 'kind: module').replace('title: Thing', 'title: GameCore')
  .replace('key: GMF', 'key: GCORE').replace(/GMF-R/g, 'GCORE-R').replace('[player]', '[player, game]')
  .replace('## Who uses it', '## Consumers').replace('## How it works', '## What it provides');
const MODULE_PATH = 'products/game/modules/GameCore.md';
const GAME_WITH_MODULES = '---\ntitle: Game\nusers: [player]\ngroup: games\n---\n\n<!-- features:modules:start -->\n<!-- features:modules:end -->\n';
const withModules = (files = {}) => fixture({ 'products/game/README.md': GAME_WITH_MODULES, [MODULE_PATH]: MODULE_PAGE, ...files });

describe('modules', () => {
  test('a module passes, and may name a person, a product or a module as a consumer', () => {
    const other = MODULE_PAGE.replace('title: GameCore', 'title: GameAudio').replace('key: GCORE', 'key: GAUD').replace(/GCORE-R/g, 'GAUD-R');
    const root = withModules({
      [MODULE_PATH]: MODULE_PAGE.replace('[player, game]', '[player, game, GameAudio]'),
      'products/game/modules/GameAudio.md': other,
    });
    assert.deepEqual(messages(root), []);
    assert.deepEqual(checkRepo(root).warnings, []);
    const f = loadRepo(root).features.find((x) => x.data.key === 'GCORE');
    assert.deepEqual([f.kind, f.product, f.part, f.module], ['module', 'game', null, 'GameCore']);
  });

  test('a module naming a module with no page is a warning; an unknown consumer of another shape fails', () => {
    const named = withModules({ [MODULE_PATH]: MODULE_PAGE.replace('[player, game]', '[game, GameNowhere]') });
    assert.deepEqual(messages(named), []);
    assert.ok(checkRepo(named).warnings.some((w) => w.message === 'consumer GameNowhere is a module with no page'));
    const bad = withModules({ [MODULE_PATH]: MODULE_PAGE.replace('[player, game]', '[game, pilot]') });
    assert.ok(messages(bad).some((m) => m.includes('unknown consumer "pilot" (a person, a product, a part of one or a module)')));
  });

  test('a feature may not name a module as a consumer', () => {
    const root = withModules({ [FEATURE_PATH]: FEATURE.replace('[player]', '[player, GameCore]') });
    assert.ok(messages(root).some((m) => m.includes('unknown consumer "GameCore"')));
  });

  test("a module's title is its name, and its name is the code's", () => {
    assert.ok(messages(withModules({ [MODULE_PATH]: MODULE_PAGE.replace('title: GameCore', 'title: Core') })).includes("a module's title is its name, GameCore"));
    const kebab = withModules({ [MODULE_PATH]: null, 'products/game/modules/game-core.md': MODULE_PAGE.replace('title: GameCore', 'title: game-core') });
    assert.ok(messages(kebab).some((m) => m.startsWith('module "game-core" is named as the code names it')));
  });

  test('a module has its own sections: what it provides, not how it works', () => {
    const root = withModules({ [MODULE_PATH]: MODULE_PAGE.replace('## What it provides', '## How it works') });
    assert.ok(messages(root).some((m) => m.includes('sections must be, in order: Goal, Consumers, What it provides,')));
  });

  test('a module is checked as a feature is: a must with no check fails, and a key is its own', () => {
    const unchecked = withModules({ [MODULE_PATH]: MODULE_PAGE.replace('| GCORE-R1 | unit test | `Spec.Thing` |\n', '') });
    assert.ok(messages(unchecked).some((m) => m.includes('GCORE-R1 is a must with no check')));
    const sameKey = withModules({ [MODULE_PATH]: MODULE_PAGE.replace('key: GCORE', 'key: THG').replace(/GCORE-R/g, 'THG-R') });
    assert.ok(messages(sameKey).some((m) => m.includes('key THG is also')));
  });

  test('a module out of its folder, and a feature in the modules folder, fail', () => {
    assert.ok(messages(withModules({ [MODULE_PATH]: null, 'products/game/GameCore.md': MODULE_PAGE })).includes('a module lives in products/<product>/modules/<Module>.md'));
    const featureAsModule = withModules({ 'products/game/modules/GameThing.md': FEATURE.replace('title: Thing', 'title: GameThing') });
    assert.ok(messages(featureAsModule).some((m) => m.includes('a feature lives in products/<product>/<slug>.md')));
  });

  test('a product with modules lists them, and the list is generated', () => {
    const unlisted = fixture({ [MODULE_PATH]: MODULE_PAGE });
    assert.ok(messages(unlisted).some((m) => m.startsWith('a product with modules lists them')));
    const block = renderBlocks(loadRepo(withModules()))['products/game/README.md'].modules;
    assert.match(block, /\| Module \| What it provides \| Requirements \| States \|/);
    assert.match(block, /\[GameCore\]\(modules\/GameCore\.md\)/);
  });

  test("the modules folder and a page's folder of test pages are not parts", () => {
    const root = withModules({ [FEATURE_PATH]: FEATURE, 'products/game/thing/unit-tests.md': '---\ntitle: Thing: unit tests\ngenerated: tests\n---\n' });
    assert.deepEqual(loadRepo(root).parts, []);
    assert.deepEqual(messages(root), []);
  });

  test('a module is placed in words under its product', () => {
    const repo = loadRepo(withModules());
    assert.equal(placeOf(repo, repo.features.find((f) => f.kind === 'module')), 'Game module');
  });

  test('a scaffolded module passes check, and names the README the studio keeps for it', () => {
    const config = { ...CFG, modules: { ...CFG.modules, readme: 'https://example.com/code/{module}/README.md' } };
    const page = scaffold('module', 'game/GameInput', 'GINPUT', undefined, undefined, config);
    assert.equal(page.path, 'products/game/modules/GameInput.md');
    assert.match(page.text, /https:\/\/example\.com\/code\/GameInput\/README\.md/);
    assert.deepEqual(messages(withModules({ [page.path]: page.text })), []);
  });
});

// A studio that names its audiences: every person and every capability is in exactly one.
const AUDIENCE_CONFIG = JSON.stringify({ ...KIT_CONFIG, audiences: ['players', 'makers'] });
const inAudiences = (files = {}) => fixture({
  'site.config.json': AUDIENCE_CONFIG,
  'players/README.md': '---\ntitle: Players\n---\n',
  'makers/README.md': '---\ntitle: Makers\n---\n',
  'people/player.md': '---\ntitle: Player\naudience: players\n---\n',
  'people/follower.md': '---\ntitle: Follower\naudience: players\n---\n',
  'capabilities/thing.md': CAPABILITY.replace('kind: capability', 'kind: capability\naudience: players'),
  ...files,
});

describe('audiences', () => {
  test('every person and every capability in one audience passes', () => {
    assert.deepEqual(messages(inAudiences()), []);
  });

  test('a person or capability in no audience, an unknown one, or two, fails', () => {
    assert.ok(messages(inAudiences({ 'people/player.md': '---\ntitle: Player\n---\n' })).includes('belongs to no audience: audience: players or makers'));
    assert.ok(messages(inAudiences({ 'people/player.md': '---\ntitle: Player\naudience: pilots\n---\n' })).includes('unknown audience "pilots": audience: players or makers'));
    assert.ok(messages(inAudiences({ 'people/player.md': '---\ntitle: Player\naudience: [players, makers]\n---\n' })).includes('belongs to exactly one audience, not 2: audience: players or makers'));
    assert.ok(messages(inAudiences({ 'capabilities/thing.md': CAPABILITY })).some((m) => m.startsWith('belongs to no audience')));
  });

  test('an audience with anyone in it opens on its overview; an empty one needs none', () => {
    assert.ok(messages(inAudiences({ 'players/README.md': null })).includes('audience "players" opens on an overview: players/README.md'));
    assert.deepEqual(messages(inAudiences({ 'makers/README.md': null })), []);
  });

  test('a studio that names no audiences checks none', () => {
    assert.deepEqual(messages(fixture()), []);
  });

  test('a customer names its personas: people of its own audience who are not customers', () => {
    const customer = (personas) => inAudiences({ 'people/club.md': `---\ntitle: Club\naudience: players\npersonas: ${personas}\n---\n` });
    assert.deepEqual(messages(customer('[player, follower]')), []);
    assert.ok(messages(customer('[]')).includes('personas is a list of the people in people/ who use what the customer buys'));
    assert.ok(messages(customer('[pilot]')).includes('unknown persona "pilot" (see people/)'));
    const maker = inAudiences({ 'people/club.md': '---\ntitle: Club\naudience: players\npersonas: [builder]\n---\n', 'people/builder.md': '---\ntitle: Builder\naudience: makers\n---\n' });
    assert.ok(messages(maker).includes('persona "builder" is in audience "makers", not "players"'));
    const nested = inAudiences({ 'people/club.md': '---\ntitle: Club\naudience: players\npersonas: [league]\n---\n', 'people/league.md': '---\ntitle: League\naudience: players\npersonas: [player]\n---\n' });
    assert.ok(messages(nested).includes('persona "league" is a customer itself'));
  });

  test('people and capabilities are listed by audience, a customer first with its personas', () => {
    const repo = loadRepo(inAudiences({
      'people/README.md': '---\ntitle: People\n---\n\n<!-- features:people:start -->\n<!-- features:people:end -->\n',
      'people/club.md': '---\ntitle: Club\naudience: players\npersonas: [player]\n---\n',
      [FEATURE_PATH]: FEATURE,
    }));
    const blocks = renderBlocks(repo);
    const people = blocks['people/README.md'].people;
    assert.match(people, /### \[Players\]\(\.\.\/players\/README\.md\)/);
    assert.ok(people.indexOf('Club') < people.indexOf('Follower'));
    assert.match(blocks['people/club.md'].person, /Persona[\s\S]*\[Player\]\(player\.md\)[\s\S]*\*\*The products its personas use:\*\* .*Game/);
  });
});

describe("the studio's configuration", () => {
  // A studio that calls what it makes applications, keeps them in applications/, and closes a page on its decisions.
  const APPS = {
    ...KIT_CONFIG,
    product: { dir: 'applications', one: 'application', many: 'applications', title: 'Applications', featureKind: 'application' },
    groups: { simulator: 'The simulator', services: 'Online services' },
    sold: ['simulator'],
    defaultGroup: 'simulator',
    validationLast: false,
    sectionLabels: { feature: { who: 'Consumers' } },
    assumptionNeedsIssue: true,
    siteRoots: ['README.md', 'people', 'capabilities', 'applications', 'validation'],
  };
  const swap = (text) => text.replace(/^## Decisions\n\nNone\.\n\n(## How it is validated\n[\s\S]*)$/m, '$1\n## Decisions\n\nNone.\n');
  const APP_FEATURE = swap(FEATURE.replace('kind: feature', 'kind: application').replace('## Who uses it', '## Consumers'));
  const apps = (files = {}) => fixture({
    'site.config.json': JSON.stringify(APPS),
    'products/README.md': null,
    'products/game/README.md': null,
    'applications/README.md': '---\ntitle: Applications\n---\n',
    'applications/sim/README.md': '---\ntitle: Sim\nusers: [player]\n---\n',
    'capabilities/thing.md': swap(CAPABILITY.replace('products: [game]', 'applications: [sim]')),
    'applications/sim/thing.md': APP_FEATURE,
    ...files,
  });

  test('pages of the kind the studio names, in its folder, in its order of sections, pass', () => {
    assert.deepEqual(messages(apps()), []);
    const f = loadRepo(apps()).features.find((x) => x.data.key === 'GMF');
    assert.deepEqual([f.kind, f.product], ['feature', 'sim']);
  });

  test("a feature named by the kit's own word, or in the kit's order of sections, fails", () => {
    assert.ok(messages(apps({ 'applications/sim/thing.md': APP_FEATURE.replace('kind: application', 'kind: feature') })).some((m) => m.includes('kind must be one of capability, application, module')));
    assert.ok(messages(apps({ 'applications/sim/thing.md': FEATURE.replace('kind: feature', 'kind: application').replace('## Who uses it', '## Consumers') }))
      .some((m) => m.includes('How it is validated, Decisions')));
  });

  test('a product naming no group is in the default group, and the strategy is not a part of the site', () => {
    const blocks = renderBlocks(loadRepo(apps()));
    assert.match(blocks['applications/README.md'].applications, /### The simulator\n\n\| Application[\s\S]*\[Sim\]/);
    assert.equal(blocks['strategy/README.md'], undefined);
  });

  test("a group's note is written under its heading", () => {
    const root = apps({
      'site.config.json': JSON.stringify({ ...APPS, groupNotes: { services: 'What the applications above reach over the network.' } }),
      'applications/web/README.md': '---\ntitle: Web\nusers: [player]\ngroup: services\n---\n',
    });
    assert.match(renderBlocks(loadRepo(root))['applications/README.md'].applications,
      /### Online services\n\nWhat the applications above reach over the network\.\n\n\| Application[\s\S]*\[Web\]/);
  });

  test('an assumption names the issue that asks for its decision', () => {
    const bare = APP_FEATURE.replace('(should · assumption #12)', '(should · assumption)');
    assert.ok(messages(apps({ 'applications/sim/thing.md': bare })).some((m) => m.includes('assumption')));
    assert.ok(!messages(fixture({ [FEATURE_PATH]: FEATURE.replace('(should · assumption #12)', '(should · assumption)') })).some((m) => m.includes('assumption')));
  });

  test("a scaffolded page is asked for and written in the studio's kind, folder and order", () => {
    const config = readSiteConfig(apps());
    const page = scaffold('application', 'sim/new-one', 'NEW', undefined, undefined, config);
    assert.equal(page.path, 'applications/sim/new-one.md');
    assert.match(page.text, /kind: application/);
    assert.ok(page.text.indexOf('## How it is validated') < page.text.indexOf('## Decisions'));
    assert.deepEqual(messages(apps({ [page.path]: page.text })), []);
  });
});

describe('writing a page', () => {
  test("keeps the file's line endings, writes nothing where nothing changed, and makes a new file's folder", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-endings-'));
    const crlf = path.join(dir, 'crlf.md');
    fs.writeFileSync(crlf, 'a\r\nb\r\n');
    assert.equal(writeKeepingEndings(crlf, 'a\nb\n'), false);
    assert.equal(writeKeepingEndings(crlf, 'a\nc\n'), true);
    assert.equal(fs.readFileSync(crlf, 'utf8'), 'a\r\nc\r\n');
    const fresh = path.join(dir, 'new', 'page.md');
    assert.equal(writeKeepingEndings(fresh, 'x\n'), true);
    assert.equal(fs.readFileSync(fresh, 'utf8'), 'x\n');
  });
});

describe('a prefix of its own', () => {
  test('names the cells, the index and the environment, and is proofbook where none is given', () => {
    const root = fixture({ 'site.config.json': JSON.stringify({ prefix: 'acme', groups: { games: 'Games', apps: 'Apps' }, sold: ['games'] }) });
    const repo = loadRepo(root, readSiteConfig(root));
    assert.equal(requirementsIndex(repo).prefix, 'acme');
    assert.match(renderBlocks(repo)['validation/status.md'].status, /class="acme-state"/);
    assert.equal(resultsSource(root, { ACME_RESULTS_DIR: '/runs' }).dir, '/runs');
    assert.equal(resultsSource(root, { ACME_RESULTS_DIR: '/runs', PROOFBOOK_RESULTS_DIR: '/first' }).dir, '/first');
    const plain = fixture({ 'site.config.json': JSON.stringify({ groups: { games: 'Games', apps: 'Apps' }, sold: ['games'] }) });
    assert.equal(requirementsIndex(loadRepo(plain, readSiteConfig(plain))).prefix, 'proofbook');
    assert.equal(resultsSource(plain, { ACME_RESULTS_DIR: '/runs' }).dir, null);
  });
});
