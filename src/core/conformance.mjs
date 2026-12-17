// Tests an extension before anyone believes what it says. The core trusts an extension for one thing only, what
// happened in its product; so an extension that always answers "won" would make every check pass. These tests look for
// that, and for the quieter faults that make a result worthless: a hash that misses a change, a copy that is no copy,
// a picture that differs each time.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestFingerprint } from '../docs/lib.mjs';
import { readState } from './connect.mjs';
import { proveRequest } from './prove.mjs';
import { randomFrom } from './random.mjs';

const WALK = 12;
const PROBED = 4; // subjects of each kind that are walked: enough to find a fault, few enough to run often
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function conformance({ config, extensions, known = [], screens = [], look = {} }) {
  const results = [];
  const test = async (extension, name, run) => {
    try {
      const said = await run();
      results.push({ extension: extension.hello.name, name, pass: said !== null, skipped: said === null, detail: said ?? 'nothing to test' });
    } catch (e) {
      results.push({ extension: extension.hello.name, name, pass: false, detail: e.message.split('\n')[0] });
    }
  };
  const need = (ok, message) => { if (!ok) throw new Error(message); };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-conformance-'));

  for (const x of extensions) {
    const name = x.hello.name;
    const played = x.subjects.filter((s) => s.drivers.length).slice(0, PROBED);
    const walked = x.subjects.filter((s) => s.drivers.some((d) => ['random', 'solver'].includes(d))).slice(0, PROBED);
    const pictured = x.subjects.filter((s) => s.captures).slice(0, PROBED);
    const start = async (subject, more = {}) => {
      const answer = await x.call('start', { subject: subject.id, settings: {}, seed: 7, purpose: 'run', ...more });
      return { session: answer.session, state: readState(answer.state, name) };
    };
    const end = (session) => x.call('end', { session });
    const inputsOf = async (session) => (await x.call('inputs', { session })).inputs ?? [];
    const apply = async (session, input) => readState((await x.call('apply', { session, input })).state, name);
    const refuses = async (method, params, what) => {
      try {
        const answer = await x.call(method, params);
        if (answer?.session) await end(answer.session).catch(() => {});
      } catch (e) {
        need(e.refused, `${what} is to be refused with the code "refused", and it gave: ${e.message}`);
        return;
      }
      throw new Error(`${what} was accepted`);
    };

    await test(x, 'lists its subjects', async () => {
      need(x.subjects.length, 'it lists none');
      const odd = x.subjects.find((s) => !s.captures && !s.drivers.length);
      need(!odd, `${odd?.id} can be neither pictured nor played`);
      return `${x.subjects.length} subjects`;
    });
    await test(x, 'refuses a subject it does not list', async () => {
      await refuses('start', { subject: 'level:no-such-subject', settings: {}, seed: 1, purpose: 'run' }, 'a subject that is not listed');
      return 'refused';
    });
    await test(x, 'starts the same way from one seed', async () => {
      for (const s of [...new Set([...played, ...pictured])]) {
        const purpose = s.drivers.length ? 'run' : 'capture';
        const one = await start(s, { purpose, screen: screens[0] });
        await end(one.session);
        const two = await start(s, { purpose, screen: screens[0] });
        await end(two.session);
        need(one.state.hash === two.state.hash, `${s.id} started twice from one seed, in two states`);
      }
      return 'the same state each time';
    });
    await test(x, 'plays the same inputs to the same states', async () => {
      if (!walked.length) return null;
      for (const s of walked) {
        const choose = randomFrom(7);
        const line = [];
        const hashes = [];
        const one = await start(s);
        hashes.push(one.state.hash);
        for (let i = 0, state = one.state; i < WALK && !state.outcome; i += 1) {
          const inputs = await inputsOf(one.session);
          if (!inputs.length) break;
          const input = inputs[Math.floor(choose() * inputs.length)];
          line.push(input);
          state = await apply(one.session, input);
          hashes.push(state.hash);
        }
        await end(one.session);
        const two = await start(s);
        const again = [two.state.hash];
        for (const input of line) again.push((await apply(two.session, input)).hash);
        await end(two.session);
        const at = hashes.findIndex((h, i) => h !== again[i]);
        need(at < 0, `${s.id} played twice with one line, and parted at step ${at}`);
      }
      return `${walked.length} subjects, up to ${WALK} steps each`;
    });
    await test(x, 'changes its hash when anything it reports changes', async () => {
      if (!walked.length) return null;
      for (const s of walked) {
        const choose = randomFrom(11);
        const seen = new Map();
        const one = await start(s);
        let state = one.state;
        let moved = false;
        for (let i = 0; i <= WALK; i += 1) {
          const inputs = state.outcome ? [] : await inputsOf(one.session);
          const told = { holds: [...state.holds].sort(), outcome: state.outcome, view: state.view, inputs };
          if (seen.has(state.hash)) need(same(seen.get(state.hash), told), `${s.id}: one hash, ${state.hash}, for two states that differ`);
          seen.set(state.hash, told);
          if (!inputs.length) break;
          const before = state.hash;
          state = await apply(one.session, inputs[Math.floor(choose() * inputs.length)]);
          moved ||= state.hash !== before;
        }
        await end(one.session);
        need(moved, `${s.id}: no input of ${WALK} changed the hash`);
      }
      return 'no two states share a hash';
    });
    await test(x, 'refuses an input it does not offer', async () => {
      if (!walked.length) return null;
      const one = await start(walked[0]);
      try { await refuses('apply', { session: one.session, input: { 'no-such-input': true } }, 'an input that is not offered'); } finally { await end(one.session).catch(() => {}); }
      return 'refused';
    });
    await test(x, 'gives a copy that leaves the original as it was', async () => {
      const solved = x.subjects.filter((s) => s.drivers.includes('solver')).slice(0, PROBED);
      if (!solved.length) return null;
      for (const s of solved) {
        const one = await start(s);
        const [input] = await inputsOf(one.session);
        const { session: copy } = await x.call('copy', { session: one.session });
        const after = await apply(copy, input);
        if (!after.outcome) { const [next] = await inputsOf(copy); if (next !== undefined) await apply(copy, next); }
        const original = await apply(one.session, input);
        await end(copy);
        await end(one.session);
        need(original.hash === after.hash, `${s.id}: what was done to a copy changed the original`);
      }
      return `${solved.length} subjects`;
    });
    await test(x, 'reaches the states it lists, and says so', async () => {
      const staged = x.subjects.filter((s) => s.captures && s.states.length && !s.test).slice(0, PROBED);
      if (!staged.length) return null;
      let n = 0;
      for (const s of staged) for (const state of s.states) {
        let one;
        try { one = await start(s, { purpose: 'capture', settings: { state }, screen: screens[0] }); } catch (e) { if (e.refused) continue; throw e; }
        await end(one.session);
        need(one.state.holds.includes(state), `${s.id} was set to "${state}" and does not report it`);
        n += 1;
      }
      return `${n} states`;
    });
    await test(x, 'draws the same picture twice', async () => {
      if (!pictured.length) return null;
      for (const s of pictured) {
        const sums = [];
        for (const n of [1, 2]) {
          const one = await start(s, { purpose: 'capture', screen: screens[0] ?? { name: 'default', width: 1280, height: 720, scale: 100 } });
          const file = path.join(dir, `${s.name.replace(/[^A-Za-z0-9._-]+/g, '-')}-${n}.png`);
          await x.call('capture', { session: one.session, file, screen: screens[0] ?? { name: 'default', width: 1280, height: 720, scale: 100 } });
          await end(one.session);
          sums.push(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
        }
        need(sums[0] === sums[1], `${s.id} was pictured twice, and the pictures differ`);
      }
      return `${pictured.length} subjects`;
    });
  }

  // The known answers: requests whose result the product's makers know before they ask, failures among them.
  const all = { hello: { name: 'known answers' } };
  const kinds = { proof: 0, play: 0 };
  const failures = { proof: 0, play: 0 };
  for (const [i, k] of known.entries()) {
    const { result, because, ...asked } = k;
    const part = asked.kind !== undefined ? 'proof' : 'play';
    const request = { id: `KNOWN-${i + 1}`, show: '', settings: {}, reqs: [], part, ...asked };
    request.fingerprint = requestFingerprint(request);
    await test(all, `${request.subject} ${result === 'fail' ? `fails because of "${because}"` : 'passes'}`, async () => {
      need(result === 'pass' || result === 'fail', 'a known answer has a result: pass or fail');
      need(result === 'pass' || because, 'a known failure says because of what, in words its reason holds');
      const made = await proveRequest(request, { config, extensions, screens, look, dir: path.join(dir, request.id) });
      need(made.pass === (result === 'pass'), `it ${made.pass ? 'passed' : `failed: ${made.detail}`}`);
      need(result === 'pass' || made.detail.includes(because), `it failed for another reason: ${made.detail}`);
      kinds[part] += result === 'pass' ? 1 : 0;
      failures[part] += result === 'fail' ? 1 : 0;
      return result === 'fail' ? 'as it should' : made.detail;
    });
  }
  const can = { play: extensions.some((x) => x.subjects.some((s) => s.drivers.length)), proof: extensions.some((x) => x.subjects.some((s) => s.captures)) };
  for (const [part, word] of [['play', 'run'], ['proof', 'picture']]) {
    if (!can[part]) continue;
    await test(all, `include a ${word} that passes and one that fails`, async () => {
      need(failures[part], `no known ${word} fails as it should: until one does, nothing shows that this extension can report a failure`);
      need(kinds[part], `no known ${word} passes`);
      return `${kinds[part]} pass, ${failures[part]} fail`;
    });
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return results;
}
