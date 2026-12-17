// The Proving ground: plays one subject to its end and judges how it ended.
//
// The extension says what happened (the state after each input). The core decides everything else: which input comes
// next, when the run is over, and whether it ended as the page asked.

import { readState } from './connect.mjs';
import { randomFrom, seedOf } from './random.mjs';

export const LIMITS = { length: 600, steps: 10_000, stuckAfter: 300 };
const SHORTEN_TRIES = 60;
const ENDINGS = { win: 'win', lose: 'lose', complete: 'complete' };

/** "10m", "45s", 45 (seconds) as seconds. */
export function seconds(v) {
  if (typeof v === 'number') return v;
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m)?$/.exec(String(v).trim());
  if (!m) throw new Error(`"${v}" is no length of time: write 45s or 10m`);
  return Number(m[1]) * ({ ms: 0.001, s: 1, m: 60 }[m[2] ?? 's']);
}

export const limitsOf = (settings = {}) => ({
  length: seconds(settings.length ?? LIMITS.length),
  steps: Number(settings.steps ?? LIMITS.steps),
  stuckAfter: Number(settings.stuckAfter ?? LIMITS.stuckAfter),
});

/** The driver a request is played by: the one it names, or the first its subject offers, in this order. */
export const driverOf = (request, subject) => request.driver ?? ['replay', 'script', 'solver', 'random'].find((d) => subject.drivers.includes(d));

class Play {
  constructor(extension, request, subject, { seed, limits }) {
    Object.assign(this, { extension, request, subject, seed, limits });
    this.expect = request.expect ?? {};
    this.reset();
  }

  reset() {
    this.inputs = [];
    this.hashes = [];
    this.events = [];
    this.errors = [];
    this.still = 0;
    this.state = null;
    this.session = null;
  }

  read(answer) { return readState(answer.state, this.extension.hello.name); }

  async start() {
    this.reset();
    const answer = await this.extension.call('start', { subject: this.subject.id, settings: this.request.settings ?? {}, seed: this.seed, purpose: 'run' });
    if (!answer?.session) throw new Error(`${this.extension.hello.name}: start gives a session`);
    this.session = answer.session;
    this.take(this.read(answer));
    return this.ending();
  }

  take(state) {
    this.still = this.state && this.state.hash === state.hash ? this.still + 1 : 0;
    this.state = state;
    this.hashes.push(state.hash);
    this.events.push(...state.events.map((e) => ({ ...e, step: this.inputs.length })));
    this.errors.push(...state.errors);
  }

  async apply(input) {
    const answer = await this.extension.call('apply', { session: this.session, input });
    this.inputs.push(input);
    this.take(this.read(answer));
    return this.ending();
  }

  /** How the run has ended, if it has: an error, a broken rule, an outcome, the state it was to reach. */
  ending() {
    const { state, expect } = this;
    const at = this.inputs.length;
    if (state.errors.length) return { how: 'error', step: at, reason: state.errors[0] };
    const broken = (expect.always ?? []).find((s) => !state.holds.includes(s));
    if (broken) return { how: 'broke', rule: `always ${broken}`, step: at, reason: `"${broken}" must always hold, and did not at step ${at}` };
    const held = (expect.never ?? []).find((s) => state.holds.includes(s));
    if (held) return { how: 'broke', rule: `never ${held}`, step: at, reason: `"${held}" must never hold, and did at step ${at}` };
    if (this.request.outcome === 'reach' && at > 0 && state.holds.includes(this.request.settings?.state)) return { how: 'reach', step: at };
    if (state.outcome !== null) {
      if (!ENDINGS[state.outcome]) return { how: 'error', step: at, reason: `the extension gave the outcome "${state.outcome}": one of ${Object.keys(ENDINGS).join(', ')}` };
      return { how: state.outcome, step: at };
    }
    if (this.still >= this.limits.stuckAfter) return { how: 'stuck', step: at, reason: `nothing changed for ${this.still} steps` };
    return null;
  }

  async close() {
    if (this.session) await this.extension.call('end', { session: this.session }).catch(() => {});
    this.session = null;
  }
}

const limitHit = (play, began, moves = play.inputs.length) => {
  if (moves >= play.limits.steps) return { how: 'limit', limit: 'steps', step: play.inputs.length, reason: `reached the limit of ${play.limits.steps} steps` };
  if ((Date.now() - began) / 1000 >= play.limits.length) return { how: 'limit', limit: 'length', step: play.inputs.length, reason: `reached the limit of ${play.limits.length} s` };
  return null;
};

async function playInputs(play, inputs, hashes) {
  const began = Date.now();
  let end = await play.start();
  const parted = () => hashes && hashes[play.inputs.length] !== undefined && hashes[play.inputs.length] !== play.state.hash;
  for (const input of inputs) {
    if (parted()) return { how: 'parted', step: play.inputs.length, reason: `the state first differs from the recording at step ${play.inputs.length}` };
    end ??= limitHit(play, began);
    if (end) return end;
    end = await play.apply(input);
  }
  if (parted()) return { how: 'parted', step: play.inputs.length, reason: `the state first differs from the recording at step ${play.inputs.length}` };
  return end ?? { how: 'unfinished', step: play.inputs.length, reason: 'the recorded line ended and the subject did not' };
}

const DRIVERS = {
  async replay(play) {
    const line = await play.extension.call('line', { subject: play.subject.id });
    if (!Array.isArray(line?.inputs) || !line.inputs.length) return { how: 'refused', step: 0, reason: `no recorded line for ${play.subject.id}` };
    return playInputs(play, line.inputs, line.hashes);
  },

  /** A script's steps each do something or look for a named state. It is complete only when every step held. */
  async script(play) {
    const script = await play.extension.call('script', { subject: play.subject.id });
    const steps = script?.steps;
    if (!Array.isArray(steps) || !steps.length) return { how: 'refused', step: 0, reason: `no script for ${play.subject.id}` };
    const last = steps.at(-1);
    if (last.see === undefined && last.notSee === undefined && play.request.outcome === 'complete') {
      return { how: 'refused', step: 0, reason: 'the script ends by doing something and never looks at what came of it: end it with a see' };
    }
    const unknown = steps.flatMap((s) => [s.see, s.notSee]).filter((s) => s !== undefined && !play.subject.states.includes(s));
    if (unknown.length) return { how: 'refused', step: 0, reason: `the script looks for "${unknown[0]}", a state ${play.subject.id} does not list` };
    const began = Date.now();
    let end = await play.start();
    for (const [i, s] of steps.entries()) {
      const named = s.step ?? `step ${i + 1}`;
      // A flow may report its own ending before the script's last look; only a failure stops it early.
      if (end && !(end.how === 'complete' || end.how === 'reach')) return end;
      const limit = limitHit(play, began);
      if (limit) return limit;
      if (s.do !== undefined) {
        try {
          end = await play.apply(s.do);
        } catch (e) {
          if (e.code === 'gone' || e.code === 'timeout') throw e;
          return { how: 'step failed', step: i + 1, named, reason: `${named}: ${e.message.split('\n')[0]}` };
        }
      }
      if (s.see !== undefined && !play.state.holds.includes(s.see)) return { how: 'step failed', step: i + 1, named, reason: `${named}: did not see "${s.see}"` };
      if (s.notSee !== undefined && play.state.holds.includes(s.notSee)) return { how: 'step failed', step: i + 1, named, reason: `${named}: saw "${s.notSee}"` };
    }
    if (end && end.how !== 'complete' && end.how !== 'reach') return end;
    if (play.request.outcome === 'reach') return end?.how === 'reach' ? end : { how: 'unfinished', step: steps.length, reason: `the script ended and "${play.request.settings.state}" did not hold` };
    return { how: 'complete', step: steps.length };
  },

  async random(play) {
    const choose = randomFrom(play.seed);
    const began = Date.now();
    let end = await play.start();
    while (!end) {
      end = limitHit(play, began);
      if (end) break;
      const { inputs } = await play.extension.call('inputs', { session: play.session });
      if (!inputs?.length) return { how: 'stuck', step: play.inputs.length, reason: 'the subject offers no input and has not ended' };
      end = await play.apply(inputs[Math.floor(choose() * inputs.length)]);
    }
    return end;
  },

  /** Searches every allowed move, nearest first, on copies of the state. What it finds is then played from the start. */
  async solver(play) {
    const { extension } = play;
    const began = Date.now();
    const wanted = play.request.outcome === 'impossible' ? 'win' : play.request.outcome;
    const reached = (end) => end?.how === wanted;
    let first = await play.start();
    if (first) return first;
    const seen = new Set([play.state.hash]);
    let queue = [{ session: play.session, inputs: [] }];
    let moves = 0;
    let found = null;
    const open = new Set([play.session]);
    const close = async (session) => { open.delete(session); await extension.call('end', { session }).catch(() => {}); };
    try {
      search: while (queue.length) {
        const here = queue.shift();
        const { inputs } = await extension.call('inputs', { session: here.session });
        for (const input of inputs ?? []) {
          const limit = limitHit(play, began, moves);
          if (limit) return { ...limit, reason: `${limit.reason} with no answer: ${seen.size} states searched` };
          const copy = await extension.call('copy', { session: here.session });
          open.add(copy.session);
          const answer = await extension.call('apply', { session: copy.session, input });
          moves += 1;
          const state = readState(answer.state, extension.hello.name);
          const line = [...here.inputs, input];
          const probe = Object.assign(Object.create(Play.prototype), play, { state, inputs: line, still: 0 });
          const end = probe.ending();
          if (reached(end)) { found = line; break search; }
          if (end?.how === 'error') return { ...end, reason: `${end.reason} (after ${JSON.stringify(line)})` };
          if (end || seen.has(state.hash)) { await close(copy.session); continue; }
          seen.add(state.hash);
          queue.push({ session: copy.session, inputs: line });
        }
        await close(here.session);
      }
    } finally {
      for (const session of [...open]) if (session !== play.session) await close(session);
    }
    play.searched = { states: seen.size, moves };
    if (!found) {
      if (!moves) return { how: 'refused', step: 0, reason: 'the subject offers no move at all, so a search of it proves nothing' };
      return { how: 'no way', step: 0, reason: `no way to ${wanted}: every one of ${seen.size} states searched` };
    }
    await play.close();
    const end = await playInputs(play, found);
    return reached(end) ? end : { how: 'unsteady', step: end.step, reason: `the solver found a way to ${wanted}, and playing it again ended in ${end.how}` };
  },
};

/** Whether a run that ended so did what its request asks. */
export function judge(request, end, play) {
  const asked = request.outcome;
  if (asked === 'impossible') {
    if (end.how === 'no way') return { pass: true, detail: end.reason };
    if (end.how === 'win') return { pass: false, detail: `there is a way, in ${end.step} steps: ${JSON.stringify(play.inputs)}` };
    return { pass: false, detail: end.reason ?? `ended in ${end.how}` };
  }
  const survived = asked === 'survive' && end.how === 'limit';
  if (end.how !== asked && !survived) return { pass: false, detail: end.reason ?? `ended in ${end.how}, not ${asked}` };
  for (const [name, rule] of Object.entries(request.expect?.events ?? {})) {
    const n = play.events.filter((e) => e.name === name).length;
    const said = `${name} happened ${n} time${n === 1 ? '' : 's'}`;
    if (rule.exactly !== undefined && n !== rule.exactly) return { pass: false, detail: `${said}, not exactly ${rule.exactly}` };
    if (rule.most !== undefined && n > rule.most) return { pass: false, detail: `${said}, more than ${rule.most}` };
    if (rule.least !== undefined && n < rule.least) return { pass: false, detail: `${said}, fewer than ${rule.least}` };
  }
  return { pass: true, detail: survived ? `no error and never stuck in ${end.step} steps` : `${end.how} in ${end.step} steps` };
}

const sameFailure = (a, b) => a.how === b.how && a.rule === b.rule && (a.how !== 'error' || a.reason === b.reason);

/** A failing random run made shorter: inputs are dropped while it still fails the same way. */
async function shorten(context, inputs, end) {
  let best = inputs;
  let tries = 0;
  for (let size = Math.ceil(best.length / 2); size >= 1 && tries < SHORTEN_TRIES; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let i = 0; i < best.length && tries < SHORTEN_TRIES;) {
      const shorter = [...best.slice(0, i), ...best.slice(i + size)];
      const play = context.fresh();
      tries += 1;
      let again;
      try { again = await playInputs(play, shorter); } catch { again = { how: 'refused' }; } finally { await play.close(); }
      if (sameFailure(again, end)) best = play.inputs.slice();
      else i += size;
    }
  }
  return best;
}

/** Plays one subject for one request: the run's record, its judgement, and a picture of the moment it failed. */
export async function playSubject(extension, request, subject, { failurePicture = null } = {}) {
  const began = Date.now();
  const seed = request.settings?.seed ?? seedOf(request.fingerprint);
  const limits = limitsOf(request.settings);
  const driver = driverOf(request, subject);
  const fresh = () => new Play(extension, request, subject, { seed, limits });
  const play = fresh();
  let end;
  let verdict;
  let picture = null;
  let shortened = null;
  try {
    end = await DRIVERS[driver](play);
    verdict = judge(request, end, play);
    if (!verdict.pass && failurePicture && play.session && subject.captures) {
      picture = await extension.call('capture', { session: play.session, file: failurePicture }).then(() => failurePicture, () => null);
    }
  } catch (e) {
    end = { how: 'crash', step: play.inputs.length, reason: e.message };
    verdict = { pass: false, detail: e.message };
  } finally {
    await play.close();
  }
  const inputs = play.inputs.slice();
  // A failing run is played once more from its seed: one that ends another way is unsteady, a failure of its own.
  if (!verdict.pass && inputs.length && !['crash', 'limit', 'unsteady'].includes(end.how) && driver !== 'solver') {
    const again = fresh();
    try {
      const second = driver === 'script' ? await DRIVERS.script(again) : await playInputs(again, inputs);
      const differs = again.hashes.findIndex((h, i) => h !== play.hashes[i]);
      if (differs >= 0 || (second.how !== end.how && second.how !== 'unfinished')) {
        verdict = { pass: false, detail: `unsteady: played twice from one seed, it parted at step ${Math.max(differs, 0)} (first: ${verdict.detail})` };
        end = { ...end, how: 'unsteady' };
      }
    } catch (e) {
      verdict = { pass: false, detail: `unsteady: the second play failed: ${e.message} (first: ${verdict.detail})` };
    } finally {
      await again.close();
    }
    if (driver === 'random' && ['error', 'broke'].includes(end.how)) shortened = await shorten({ fresh }, inputs, end);
  }
  return {
    subject: subject.id, pass: verdict.pass, detail: verdict.detail, driver, seed, ended: end, steps: play.inputs.length,
    seconds: (Date.now() - began) / 1000, inputs, ...(shortened && shortened.length < inputs.length ? { shortened } : {}), hashes: play.hashes,
    events: play.events, errors: play.errors, ...(play.searched ? { searched: play.searched } : {}), ...(picture ? { picture } : {}),
  };
}

/** Plays recorded inputs again, for `proofbook replay`. */
export async function replayRecord(extension, request, subject, run) {
  const play = new Play(extension, request, subject, { seed: run.seed, limits: limitsOf(request.settings) });
  try {
    const end = await playInputs(play, run.inputs, run.hashes);
    return { end, state: play.state, steps: play.inputs.length };
  } finally {
    await play.close();
  }
}
