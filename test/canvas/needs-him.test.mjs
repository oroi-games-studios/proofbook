// What needs the owner: what fails and what waits, counted, gone to one by one, and said for how long; and the lenses.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { FIRST_RUN, commit, publish, questionFile } from './studio.mjs';
import { card, cards, done, openBoard, studio, until, view } from './browser.mjs';

const latest = (root) => path.join(root, '.results', 'latest.json');
const failing = (page) => page.textContent('#fails');
const waiting = (page) => page.textContent('#waits');

test('Site.Canvas.NeedsHim: what fails and what waits is counted once each, and pressing a count goes to every one [PSCANVAS-R10, PSCANVAS-R36]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  assert.equal(await failing(page), '4 failing');
  // 158 questions with no answer, two proposals, one of them answered in part, and two items no question covers.
  assert.equal(await waiting(page), '162 wait for you');

  /** Presses a count until it is back at the first card: the cards it went to, each in the middle of the view. */
  const round = async (button, times) => {
    const gone = [];
    for (let i = 0; i < times; i++) {
      await page.click(button);
      const at = await page.evaluate(() => {
        const e = document.querySelector('.card.sel');
        const r = e?.getBoundingClientRect();
        const v = document.getElementById('view').getBoundingClientRect();
        return e && { card: e.dataset.card, off: Math.hypot(r.x + r.width / 2 - v.x - v.width / 2, r.y + r.height / 2 - v.y - v.height / 2), text: e.getAttribute('aria-label') };
      });
      assert.ok(at, `press ${i + 1} chooses a card`);
      assert.ok(at.off < 3, `${at.card} is in the middle of the view`);
      gone.push(at);
    }
    return gone;
  };
  const fails = await round('#fails', 5);
  assert.deepEqual(fails.slice(0, 4).map((x) => x.card).sort(), ['SL05X', 'SL07X', 'SL21X', 'SP2X']);
  assert.equal(fails[4].card, fails[0].card, 'then it begins again');
  const waits = await round('#waits', 163);
  const wanted = [...Array.from({ length: 158 }, (_, i) => `shoplist/Q${i + 1}`), 'proposals/shoplist/no-signal.md', 'proposals/shoplist/two-lists.md', 'item:products/shoplist/README.md#1', 'item:products/shoplist/pantry/README.md#1'];
  assert.deepEqual(waits.slice(0, 162).map((x) => x.card).sort(), wanted.sort());
  for (const w of waits) assert.match(w.text, /waits for you/);
  assert.equal(waits[162].card, waits[0].card);
  assert.match((await card(page, 'proposals/shoplist/two-lists.md')).text, /answered in part/);

  // An answer takes one away, also one that asks for research, which waits for an agent. A question that covers an item, too.
  const ask = (n, title, more) => fs.writeFileSync(path.join(site.root, `questions/shoplist/high/q${String(n).padStart(3, '0')}-about-${n}.md`), questionFile(n, title, more));
  ask(4, 'What of thing 4?', { answer: 'The first.' });
  ask(5, 'What of thing 5?', { answer: 'research' });
  fs.rmSync(path.join(site.root, 'proposals/shoplist/no-signal.md'));
  await until(() => waiting(page), (t) => t === '159 wait for you', 'three fewer wait');
  await done(page);
});

test('Site.Canvas.NeedsHim: with results that cannot be read, no count of failures is given [PSCANVAS-R37]', async () => {
  const site = await studio();
  // The file that says which runs are the latest is gone, or says nothing.
  for (const [query, holds] of [['', null], ['?product=shoplist', null], ['?product=bell', null], ['?product=shoplist', 'null'], ['?product=shoplist', '[]'], ['?product=shoplist', '{}'], ['?product=shoplist', '{ "suites": null }'], ['?product=bell', '{ "sui']]) {
    if (holds === null) fs.rmSync(latest(site.root), { force: true }); else fs.writeFileSync(latest(site.root), holds);
    const page = await openBoard(site, query);
    assert.equal(await failing(page), 'Failing: unknown');
    assert.match(await page.textContent('#runs'), /No results could be read/);
    for (const c of await cards(page)) assert.doesNotMatch(c.text, /\d+ (pass|fail|not run)/, `${c.key} says a state no run gave`);
    if (query === '?product=bell') assert.match((await card(page, 'BELL1')).text, /2 unknown/);
    await done(page);
  }
});

/** Every way a run that is named can be one that says nothing. */
const BROKEN = {
  'the run is gone': (dir) => fs.rmSync(dir, { recursive: true }),
  'what the run says of itself is cut short': (dir) => fs.writeFileSync(path.join(dir, 'run.json'), '{ "run": "ru'),
  'the run names no report': (dir) => fs.writeFileSync(path.join(dir, 'run.json'), '{ "run": "run-1", "reports": [] }'),
  'its report is gone': (dir) => fs.rmSync(path.join(dir, 'all.json')),
  'its report is cut short': (dir) => fs.writeFileSync(path.join(dir, 'all.json'), fs.readFileSync(path.join(dir, 'all.json'), 'utf8').slice(0, 400)),
  'its report is of another kind': (dir) => fs.writeFileSync(path.join(dir, 'all.json'), '{ "format": "something-else/v1" }'),
};
test('Site.Canvas.NeedsHim: a run that is named and cannot be read leaves the count and every state from it unknown [PSCANVAS-R37]', async () => {
  for (const [how, breakIt] of Object.entries(BROKEN)) {
    const site = await studio({ make: (root) => breakIt(path.join(root, '.results/run-1')) });
    const page = await openBoard(site, '?product=shoplist');
    assert.equal(await failing(page), 'Failing: unknown', how);
    assert.match(await page.textContent('#runs'), /could not be read.*run-1/, how);
    for (const c of await cards(page)) assert.doesNotMatch(c.text, /\d+ (pass|fail|not run)/, `${how}: ${c.key} says a state no run gave`);
    assert.match((await card(page, 'stack:know/unit test')).text, /unknown/);
    await done(page);
  }
});

test('Site.Canvas.NeedsHim: with one of two runs that cannot be read, only what it may have said is unknown, and the count says so [PSCANVAS-R37]', async () => {
  const site = await studio({ make(root) {
    publish(root, 'run-1', '2026-03-01T10:00:00Z', (name, id) => (/^Bell/.test(name) ? null : FIRST_RUN(name, id)));
    publish(root, 'run-2', '2026-03-02T10:00:00Z', (name) => (/^Bell/.test(name) ? 'pass' : null), 'tests:bell');
    fs.rmSync(path.join(root, '.results/run-2/all.json'));
  } });
  const page = await openBoard(site, '?product=bell');
  assert.equal(await failing(page), 'Failing: unknown');
  assert.match((await card(page, 'BELL1')).text, /2 unknown/);
  await done(page);
  const shop = await openBoard(site, '?product=shoplist');
  assert.equal(await failing(shop), 'At least 4 failing');
  assert.match((await card(shop, 'SL01X')).text, /3 pass/, 'what the other run says stands');
  assert.match((await card(shop, 'SL09X')).text, /2 pass, 1 no check, 1 unknown/, 'what no run that was read has reached may be in the other');
  await done(shop);
});

test('Site.Canvas.NeedsHim: a card that waits says for how many days, by the history of the pages [PSCANVAS-R38]', async () => {
  const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const site = await studio({
    make(root) {
      commit(root, day(30));
      fs.writeFileSync(path.join(root, 'questions/shoplist/high/q201-later.md'), questionFile(201, 'And later?', { impact: 'high' }));
      const overview = path.join(root, 'products/bell/README.md');
      fs.writeFileSync(overview, fs.readFileSync(overview, 'utf8').replace('- **Needed.**', '- **Question.** Who hears it?\n- **Needed.**'));
      commit(root, day(12), 'more');
      // A question that is moved to another list has waited since it came, and one with no history gives no days.
      fs.renameSync(path.join(root, 'questions/shoplist/high/q004-about-4.md'), path.join(root, 'questions/shoplist/critical/q004-about-4.md'));
      commit(root, day(5), 'moved');
      fs.writeFileSync(path.join(root, 'questions/shoplist/critical/q202-new.md'), questionFile(202, 'And this?', { impact: 'critical' }));
    },
    history: true,
  });
  const page = await openBoard(site, '?product=shoplist');
  await until(async () => (await card(page, 'shoplist/Q1')).text, (t) => /waits 30 days/.test(t), 'the first question has waited 30 days', 15_000);
  assert.match((await card(page, 'shoplist/Q201')).text, /waits 12 days/);
  assert.match((await card(page, 'shoplist/Q4')).text, /waits 30 days/);
  assert.match((await card(page, 'shoplist/Q202')).text, /waits for you$/);
  assert.match((await card(page, 'proposals/shoplist/two-lists.md')).text, /waits 30 days/);
  assert.match((await card(page, 'item:products/shoplist/README.md#1')).text, /waits 30 days/);
  await done(page);
  const bell = await openBoard(site, '?product=bell');
  assert.match((await card(bell, 'item:products/bell/README.md#4')).text, /Who hears it.*waits 12 days/);
  await done(bell);
});

test('Site.Canvas.NeedsHim: a lens fades the cards it is not about and moves none [PSCANVAS-R11]', async () => {
  const site = await studio();
  const page = await openBoard(site, '?product=shoplist');
  const where = async () => (await cards(page)).map((c) => [c.key, c.x, c.y, c.w, c.h]);
  const [before, was] = [await where(), await view(page)];
  const bright = async () => (await cards(page)).filter((c) => !c.dim);
  assert.equal((await bright()).length, before.length);
  await page.click('text=Proof');
  const proof = await bright();
  assert.deepEqual(await where(), before, 'Proof moves none');
  assert.ok(proof.some((c) => c.kind === 'feature') && proof.some((c) => c.kind === 'run') && proof.some((c) => c.key === 'stack:know/picture'));
  for (const c of proof) assert.ok(!['question', 'proposal', 'research', 'mockup', 'person', 'item', 'brand'].includes(c.kind), `${c.key} is no proof`);
  await page.click('text=Waiting on me');
  const waits = await bright();
  assert.deepEqual(await where(), before, 'nor does Waiting on me');
  assert.equal(waits.length, 3 + 12 + 3 + 2 + 2, 'the critical and high questions, three stacks, the proposals and two items');
  for (const c of waits) assert.match(c.text, /waits? (for you|\d)/);
  await page.click('text=Everything');
  assert.equal((await bright()).length, before.length);
  assert.deepEqual(await where(), before);
  assert.deepEqual(await view(page), was);
  await done(page);
  // They are there in a narrow window too, with nothing over them.
  const narrow = await openBoard(site, '?product=shoplist', { width: 820, height: 900 });
  for (const words of ['Proof', 'Waiting on me', 'Everything']) {
    await narrow.click(`.seg >> text=${words}`, { timeout: 2000 });
    assert.equal(await narrow.getAttribute(`.seg >> text=${words}`, 'aria-pressed'), 'true');
  }
  await done(narrow);
});
