// The core against extensions made here: one honest counter game, and the same game telling each kind of lie. The core
// and the conformance test are worth something only if every lie is found.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { PNG } from 'pngjs';
import { conformance } from '../src/core/conformance.mjs';
import { layoutChecks, pixelChecks } from '../src/core/checks.mjs';
import { connect } from '../src/core/connect.mjs';
import { Refused } from '../src/core/extension.mjs';
import { readJunit } from '../src/core/junit.mjs';
import { chooseRequests, connectProduct, prove, proveRequest } from '../src/core/prove.mjs';
import { readLatestRun } from '../src/docs/publish.mjs';
import { requestFingerprint } from '../src/docs/lib.mjs';
import { matchRun, requirementStatus } from '../src/docs/match.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-test-'));

// Count up by one or two from nothing: five wins, more loses. `even` cannot be won.
function counter(lie = {}) {
  const games = new Map();
  let n = 0;
  const keep = (g) => { games.set(`g${++n}`, g); return `g${n}`; };
  const game = (id) => games.get(id) ?? (() => { throw new Refused(`no session ${id}`); })();
  const state = (g) => ({
    hash: String(lie.hash ? lie.hash(g) : g.at), holds: [...(g.at % 2 ? ['odd'] : []), ...(g.at === 4 ? ['four'] : [])],
    outcome: lie.outcome ? lie.outcome(g) : g.at === 5 ? 'win' : g.at > 5 ? 'lose' : null,
    events: g.at ? [{ name: 'tick' }] : [], errors: lie.errors?.(g) ?? [], view: `at ${g.at}`,
  });
  const base = { kind: 'level', drivers: ['solver', 'random', 'replay', 'script'], states: ['odd', 'four'], events: ['tick'], captures: true, settings: { pace: ['slow', 'fast'] } };
  return {
    hello: async () => ({ protocol: 1, name: 'counter', version: '1.0.0', reads: [], ...lie.hello }),
    subjects: async () => [{ ...base, name: 'one' }, { ...base, name: 'even', test: true }],
    start: async ({ subject, settings, purpose }) => {
      if (!['level:one', 'level:even'].includes(subject) && !lie.anySubject) throw new Refused(`no subject ${subject}`);
      const g = { at: lie.start?.(n) ?? 0, by: subject === 'level:even' ? [2] : [1, 2] };
      if (purpose === 'capture' && settings.state && !lie.setsNothing) g.at = { odd: 1, four: 4 }[settings.state];
      const session = keep(g);
      return { session, state: state(g) };
    },
    inputs: async ({ session }) => ({ inputs: state(game(session)).outcome ? [] : game(session).by }),
    apply: async ({ session, input }) => {
      const g = game(session);
      if (!g.by.includes(input) && !lie.anyInput) throw new Refused(`${JSON.stringify(input)} is not offered`);
      g.at += (Number(input) || 0) + (lie.drift?.(++n) ?? 0);
      return { state: state(g) };
    },
    copy: async ({ session }) => ({ session: lie.copy ? session : keep({ ...game(session) }) }),
    line: async () => ({ inputs: lie.line ?? [2, 2, 1] }),
    script: async () => ({ steps: lie.script ?? [{ step: 'Goes to four', do: 2 }, { step: 'Goes on', do: 2, see: 'four' }] }),
    capture: async ({ session, file }) => {
      const png = new PNG({ width: 20, height: 10 });
      for (let i = 0; i < 200; i += 1) png.data.set(i === game(session).at || lie.blank ? [200, 0, 0, 255] : [255, 255, 255, 255], i * 4);
      if (lie.noise) png.data[41 * 4] = ++n % 256;
      if (lie.blank) png.data.fill(255);
      fs.writeFileSync(file, PNG.sync.write(png));
      return { pixelRatio: 1 };
    },
    end: async ({ session }) => { games.delete(session); },
  };
}
const KNOWN = [
  { subject: 'level:one', outcome: 'win', driver: 'solver', result: 'pass' },
  { subject: 'level:even', outcome: 'win', driver: 'solver', result: 'fail', because: 'no way to win' },
  { subject: 'level:one', kind: 'still', settings: { resolution: '20x10', state: 'four' }, result: 'pass' },
  { subject: 'level:one', kind: 'still', settings: { resolution: '30x10' }, result: 'fail', because: 'asks for 30x10' },
];
const SCREENS = [{ name: 'small', width: 20, height: 10, scale: 100 }];
const joined = (lie) => connect({ extension: counter(lie) }, { root: '.', product: 'counter' });
const request = (r) => {
  const full = { id: 'CNT-A1', product: 'counter', show: 'x', settings: {}, reqs: ['CNT-R1'], part: r.kind ? 'proof' : 'play', ...r };
  return { ...full, fingerprint: requestFingerprint(full) };
};
const make = async (r, lie) => proveRequest(request(r), { config: { root: '.' }, extensions: [await joined(lie)], screens: SCREENS, dir: tmp() });

describe('playing', () => {
  test('each outcome is judged by the core', async () => {
    for (const [r, pass, detail] of [
      [{ subject: 'level:one', outcome: 'win', driver: 'solver' }, true, /win in 3 steps/],
      [{ subject: 'level:one', outcome: 'win', driver: 'replay' }, true, /win in 3/],
      [{ subject: 'level:one', outcome: 'lose', driver: 'solver' }, true, /lose/],
      [{ subject: 'level:even', outcome: 'win', driver: 'solver' }, false, /no way to win/],
      [{ subject: 'level:even', outcome: 'impossible', driver: 'solver' }, true, /every one of 3 states/],
      [{ subject: 'level:one', outcome: 'impossible', driver: 'solver' }, false, /there is a way, in 3 steps/],
      [{ subject: 'level:one', outcome: 'reach', driver: 'solver', settings: { state: 'four' } }, true, /reach in 2/],
      [{ subject: 'level:one', outcome: 'complete', driver: 'script' }, true, /complete in 2/],
      [{ subject: 'level:one', outcome: 'survive', driver: 'random' }, false, /ended in (win|lose), not survive/],
    ]) {
      const made = await make(r);
      assert.equal(made.pass, pass, `${JSON.stringify(r)}: ${made.detail}`);
      assert.match(made.detail, detail);
    }
  });

  test('a request it cannot make fails before anything starts, and says why', async () => {
    for (const [r, detail] of [
      [{ subject: 'level:two', outcome: 'win' }, /no extension lists level:two/],
      [{ subject: 'level:z*', outcome: 'win' }, /a sweep over nothing proves nothing/],
      [{ subject: 'level:*', outcome: 'win', settings: { count: 2 } }, /1 subjects match .* expects 2/],
      [{ subject: 'level:one', outcome: 'win', settings: { colour: 'red' } }, /takes no setting "colour"/],
      [{ subject: 'level:one', outcome: 'win', settings: { pace: 'still' } }, /pace is one of slow, fast/],
      [{ subject: 'level:one', outcome: 'reach', settings: { state: 'six' } }, /lists no state "six"/],
      [{ subject: 'level:one', outcome: 'win', driver: 'agent' }, /cannot make driver agent/],
      [{ subject: 'level:one', outcome: 'win', expect: { timing: { run: { most: '1s' } } } }, /cannot make expect timing/],
      [{ subject: 'level:one', outcome: 'win', expect: { events: { bang: { most: 1 } } } }, /reports no event "bang"/],
      [{ subject: 'level:one', kind: 'video', script: 'x' }, /cannot make kind video/],
      [{ subject: 'level:one', kind: 'still', text: ['Hello'] }, /cannot read the words on screen/],
    ]) {
      const made = await make(r);
      assert.equal(made.pass, false);
      assert.match(made.detail, detail);
      assert.deepEqual(made.results, []);
    }
  });

  test('what must hold on the way, and how often a thing happens, are checked', async () => {
    assert.match((await make({ subject: 'level:one', outcome: 'win', driver: 'replay', expect: { never: ['four'] } })).detail, /"four" must never hold, and did at step 2/);
    assert.match((await make({ subject: 'level:one', outcome: 'win', driver: 'replay', expect: { events: { tick: { most: 2 } } } })).detail, /tick happened 3 times, more than 2/);
    assert.equal((await make({ subject: 'level:one', outcome: 'win', driver: 'replay', expect: { events: { tick: { exactly: 3 } } } })).pass, true);
  });

  test('an error, a stuck run, an input refused and a run that differs each time all fail', async () => {
    assert.match((await make({ subject: 'level:one', outcome: 'win', driver: 'replay' }, { errors: (g) => (g.at === 4 ? ['it broke'] : []) })).detail, /it broke/);
    assert.match((await make({ subject: 'level:one', outcome: 'survive', driver: 'random', settings: { stuckAfter: 5 } }, { hash: () => 'same', outcome: () => null })).detail, /nothing changed for 5 steps/);
    assert.match((await make({ subject: 'level:one', outcome: 'win', driver: 'replay' }, { line: [9] })).detail, /9 is not offered/);
    assert.match((await make({ subject: 'level:one', outcome: 'win', driver: 'replay' }, { drift: (n) => n })).detail, /unsteady/);
    assert.match((await make({ subject: 'level:one', outcome: 'complete', driver: 'script' }, { script: [{ do: 1 }] })).detail, /never looks at what came of it/);
  });

  test('a failing random run is made shorter, and still fails the same way', async () => {
    const made = await make({ subject: 'level:one', outcome: 'survive', driver: 'random', settings: { seed: 3 } }, { outcome: () => null, errors: (g) => (g.at > 30 ? ['too far'] : []) });
    const [run] = made.results;
    assert.ok(run.shortened.length < run.inputs.length, `${run.shortened.length} of ${run.inputs.length}`);
    assert.ok(run.shortened.reduce((a, b) => a + b, 0) > 30);
  });
});

describe('conformance', () => {
  const failures = async (lie, known = KNOWN) => (await conformance({ config: { root: '.' }, extensions: [await joined(lie)], known, screens: SCREENS })).filter((r) => !r.pass && !r.skipped).map((r) => `${r.name}: ${r.detail}`).join('\n');

  test('an honest extension conforms', async () => assert.equal(await failures({}), ''));
  for (const [what, lie, found] of [
    ['that always says it won', { outcome: (g) => (g.at ? 'win' : null) }, /no way to win": it passed/],
    ['whose hash never changes', { hash: () => 'x' }, /one hash, x, for two states that differ|no input of/],
    ['whose hash misses a difference', { hash: (g) => Math.min(g.at, 2) }, /for two states that differ/],
    ['that starts differently each time', { start: (n) => n % 3 }, /started twice from one seed/],
    ['that plays differently each time', { drift: (n) => n % 2 }, /parted at step/],
    ['whose copy is no copy', { copy: true }, /changed the original/],
    ['that takes any input', { anyInput: true }, /an input that is not offered was accepted/],
    ['that takes any subject', { anySubject: true }, /a subject that is not listed was accepted/],
    ['that says it set a state and did not', { setsNothing: true }, /was set to "odd" and does not report it/],
    ['whose pictures differ each time', { noise: true }, /the pictures differ/],
    ['that draws nothing', { blank: true }, /the whole picture is/],
  ]) test(`finds an extension ${what}`, async () => assert.match(await failures(lie), found));

  test('no known answers, or none that fails, is a failure', async () => {
    assert.match(await failures({}, []), /nothing shows that this extension can report a failure/);
    assert.match(await failures({}, KNOWN.filter((k) => k.result === 'pass')), /nothing shows/);
  });
  test('a known failure that fails for another reason is a failure', async () => {
    assert.match(await failures({}, [...KNOWN, { subject: 'level:even', outcome: 'win', driver: 'solver', result: 'fail', because: 'on fire' }]), /failed for another reason: no way to win/);
  });
  test('an extension of another protocol is refused', async () => assert.rejects(joined({ hello: { protocol: 9 } }), /speaks protocol 9/));
});

describe('pictures', () => {
  const png = (w, h, at) => { const p = new PNG({ width: w, height: h }); for (let i = 0; i < w * h; i += 1) p.data.set([...at(i % w, Math.floor(i / w)), 255], i * 4); return p; };
  const failed = (checks) => checks.filter((c) => !c.pass).map((c) => c.rule);
  const two = (x) => (x < 4 ? [0, 0, 0] : [255, 255, 255]);
  test('the palette, the grid and a reserved colour are measured', () => {
    assert.deepEqual(failed(pixelChecks(png(8, 8, two), { look: { palette: ['#000000', '#ffffff'], pixelGrid: { size: '2x2', scale: 4 } } }).checks), []);
    assert.deepEqual(failed(pixelChecks(png(8, 8, (x) => (x < 3 ? [0, 0, 0] : [255, 255, 255])), { look: { pixelGrid: { size: '2x2', scale: 4 } } }).checks), ['pixel grid']);
    const red = png(8, 8, (x) => (x < 4 ? [255, 0, 0] : [0, 0, 0]));
    const look = { palette: ['#000000', '#ffffff'], reserved: [{ name: 'alarm', hex: '#ff0000' }] };
    assert.deepEqual(failed(pixelChecks(red, { look }).checks), ['palette', 'reserved colour alarm']);
    assert.deepEqual(failed(pixelChecks(red, { look, allow: { colours: ['alarm'] } }).checks), ['palette']);
  });
  test('a rule this version cannot measure is left for a person, never passed', () => {
    const { checks, review } = pixelChecks(png(8, 8, two), { look: { flashes: { perSecond: 3 } } });
    assert.ok(review.some((r) => /^flashes: not measured/.test(r)));
    assert.ok(!checks.some((c) => /flashes/.test(c.rule)));
  });
  test('an element below the fold of a page that scrolls is not lost; one off its side is', () => {
    const e = (box, more) => ({ id: 'a', kind: 'text', text: 'Hi', box, ...more });
    const look = (elements) => failed(layoutChecks({ elements }, { screen: { width: 100, height: 100 } }).checks);
    assert.deepEqual(look([e({ x: 0, y: 90, width: 50, height: 30 }, { scroll: ['y'] })]), []);
    assert.deepEqual(look([e({ x: 0, y: 90, width: 50, height: 30 })]), ['off screen']);
    assert.deepEqual(look([e({ x: 80, y: 0, width: 50, height: 30 }, { scroll: ['y'] })]), ['off screen']);
  });
});

describe('an extension in a program of its own', () => {
  const maze = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-maze-'));
  fs.cpSync(new URL('../examples/maze', import.meta.url), maze, { recursive: true });
  for (const transport of ['stdio', 'socket']) {
    test(`in Python, over ${transport}`, async () => {
      const x = await connect({ command: ['python3', 'proof/extension.py'], transport }, { root: maze, product: 'maze' });
      try {
        const { session, state } = await x.call('start', { subject: 'level:first-steps', settings: {}, seed: 1, purpose: 'run' });
        assert.equal(state.outcome, null);
        await assert.rejects(x.call('apply', { session, input: 'up' }), (e) => e.refused);
        await assert.rejects(x.call('apply', { session }), (e) => !e.refused && /crash|TypeError/.test(e.message + e.code));
      } finally { await x.close(); }
    });
  }
  test('one that ends, or prints among its messages, is told apart from one that fails', async () => {
    await assert.rejects(connect({ command: ['python3', '-c', 'import sys; sys.exit("no game here")'] }, { root: maze, product: 'maze' }), /ended \(1\): no game here/);
    await assert.rejects(connect({ command: ['python3', '-c', 'print("loading")\ninput()'] }, { root: maze, product: 'maze' }), /wrote a line that is no message: loading/);
    await assert.rejects(connect({ command: ['no-such-program'] }, { root: maze, product: 'maze' }), /did not start/);
  });
});

describe('results', () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'extension.mjs'), 'export default globalThis.counterExtension;');
  fs.writeFileSync(path.join(root, 'VERSION'), '2.1.0\n');
  const config = { root, products: { counter: { version: 'VERSION', extensions: [{ module: 'extension.mjs' }] } } };
  const source = { dir: path.join(root, '.results'), s3: null };
  const ask = (id, show = 'x') => request({ id, subject: 'level:one', show, outcome: 'win', driver: 'replay', reqs: [`CNT-R${id.at(-1)}`] });
  const pagesOf = (...plays) => ({
    source, screens: {}, looks: {},
    index: { features: [{ path: 'products/counter/x.md', requirements: plays.map((p) => ({ id: p.reqs[0] })), proof: [], play: plays, validation: plays.map((p) => ({ reqs: p.reqs, way: 'autoplay', check: p.id })) }] },
  });
  const statesOf = async (pages) => {
    const tests = await readLatestRun(source, 'play:counter');
    return requirementStatus(pages.index.features[0], matchRun(pages.index.features, tests, { run: 'r' }).results).map((s) => s.state);
  };
  const quiet = { log: () => {} };

  test('a result proves only the wording it was made for, and making one leaves the others standing', async () => {
    globalThis.counterExtension = counter();
    const pages = pagesOf(ask('CNT-A1'), ask('CNT-A2'));
    assert.deepEqual(await statesOf(pages), ['not run', 'not run']);
    await prove({ config, pages, target: 'all', ...quiet });
    assert.deepEqual(await statesOf(pages), ['pass', 'pass']);

    const reworded = pagesOf(ask('CNT-A1', 'now something else'), ask('CNT-A2'));
    assert.deepEqual(await statesOf(reworded), ['not run', 'pass'], 'the reworded request is stale');
    await prove({ config, pages: reworded, target: 'CNT-A1', ...quiet });
    assert.deepEqual(await statesOf(reworded), ['pass', 'pass'], 'the one not made again still stands');
    const entries = await readLatestRun(source, 'play:counter');
    assert.notEqual(entries[0].from.run, entries[1].from.run, 'and names the run it came from');
  });

  test('--stale and --failing choose by the request and by its sources', () => {
    const [a, b, c] = ['CNT-A1', 'CNT-A2', 'CNT-A3'].map((id) => ask(id));
    const latest = new Map([['CNT-A1', { outcome: 'pass', fingerprint: a.fingerprint, sources: 'old' }], ['CNT-A2', { outcome: 'fail', fingerprint: b.fingerprint, sources: 'now' }]]);
    const ids = (o) => chooseRequests([a, b, c], 'counter', { latest, sourcesOf: () => 'now', ...o }).map((r) => r.id);
    assert.deepEqual(ids({}), ['CNT-A1', 'CNT-A2', 'CNT-A3']);
    assert.deepEqual(ids({ stale: true }), ['CNT-A1', 'CNT-A3']);
    assert.deepEqual(ids({ failing: true }), ['CNT-A2']);
  });

  test('two extensions may not list one subject', async () => {
    globalThis.counterExtension = counter();
    await assert.rejects(connectProduct({ root, products: { counter: { extensions: [{ module: 'extension.mjs' }, { module: 'extension.mjs' }] } } }, 'counter'), /level:one is listed twice/);
  });

  test('a JUnit report is read, with its requirements, failures and skips', () => {
    const xml = `<?xml version="1.0"?><testsuites><testsuite name="s"><testcase classname="List" name="keeps a line [CNT-R1]"/>
      <testcase classname="List" name="is &lt;fast&gt; [CNT-R2] [CNT-R3]"><failure message="took 3 s > 2 s">trace</failure></testcase>
      <testcase name="later [CNT-R4]"><skipped/></testcase></testsuite></testsuites>`;
    assert.deepEqual(readJunit(xml).tests, [
      { name: 'List.keeps a line', outcome: 'pass', requirements: ['CNT-R1'], detail: '' },
      { name: 'List.is <fast>', outcome: 'fail', requirements: ['CNT-R2', 'CNT-R3'], detail: 'took 3 s > 2 s' },
      { name: 'later', outcome: 'skip', requirements: ['CNT-R4'], detail: '' },
    ]);
    assert.throws(() => readJunit('<html></html>'), /not a JUnit report/);
  });
});
