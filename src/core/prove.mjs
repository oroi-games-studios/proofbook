// Takes the pages' requests, has each one's product pictured or played, judges what came back, and writes the results.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notMadeYet } from '../docs/lib.mjs';
import { publishRun, readLatestRun } from '../docs/publish.mjs';
import { buildOf, hashSources, requestsOf } from './config.mjs';
import { connect } from './connect.mjs';
import { pictureSubject, screensOf } from './picture.mjs';
import { driverOf, limitsOf, playSubject } from './play.mjs';
import { writeHtmlReport } from './report.mjs';

// Settings the core reads itself. Any other is the product's, and its subject has to list it.
const CORE_SETTINGS = ['seed', 'state', 'count', 'group', 'length', 'steps', 'stuckAfter', 'screens', 'resolution'];

/** Connects every extension of a product, and refuses two that list one subject. */
export async function connectProduct(config, product) {
  const specs = config.products[product]?.extensions;
  if (!specs) throw new Error(`no extension serves ${product}: name one in proofbook.config.json`);
  const extensions = [];
  try {
    const owner = new Map();
    for (const spec of specs) {
      const extension = await connect(spec, { root: config.root, product });
      extensions.push(extension);
      for (const s of extension.subjects) {
        if (owner.has(s.id)) throw new Error(`${s.id} is listed twice, by ${owner.get(s.id)} and ${extension.hello.name}`);
        owner.set(s.id, extension.hello.name);
      }
    }
    return extensions;
  } catch (e) {
    await Promise.all(extensions.map((x) => x.close()));
    throw e;
  }
}

/** The subjects a request names: one, or with a * every one that matches, never one that is there only to test. */
export function matchSubjects(extensions, request) {
  const all = extensions.flatMap((extension) => extension.subjects.map((subject) => ({ extension, subject })));
  if (!request.subject.includes('*')) return all.filter(({ subject }) => subject.id === request.subject);
  const pattern = new RegExp(`^${request.subject.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  const group = request.settings?.group;
  return all.filter(({ subject }) => !subject.test && pattern.test(subject.id) && (group === undefined || subject.group === group));
}

/** Why a request cannot be made of a subject, found before anything is started; null when it can. */
export function refusal(request, subject, extension) {
  const settings = request.settings ?? {};
  const name = extension.hello.name;
  for (const [key, value] of Object.entries(settings)) {
    if (CORE_SETTINGS.includes(key)) continue;
    const takes = subject.settings[key];
    if (takes === undefined) return `${subject.id} takes no setting "${key}" (it takes ${Object.keys(subject.settings).join(', ') || 'none'})`;
    for (const v of [].concat(value)) if (Array.isArray(takes) && !takes.includes(v)) return `${subject.id}: ${key} is one of ${takes.join(', ')}, not ${v}`;
    if (request.part === 'play' && Array.isArray(value)) return `a run takes one ${key}, not a list`;
  }
  for (const s of [].concat(settings.state ?? [])) if (!subject.states.includes(s)) return `${subject.id} lists no state "${s}" (it lists ${subject.states.join(', ') || 'none'})`;
  if (request.part === 'proof') {
    if (!subject.captures) return `${name} cannot picture ${subject.id}`;
    if ((request.text !== undefined || request.notText !== undefined) && !extension.hello.reads?.includes('layout')) return `${name} cannot read the words on screen, and the request asks for them`;
    return null;
  }
  const driver = driverOf(request, subject);
  if (!driver) return `${subject.id} can be played by no driver`;
  if (!subject.drivers.includes(driver)) return `${subject.id} cannot be played by ${driver} (it can by ${subject.drivers.join(', ') || 'none'})`;
  if (request.outcome === 'impossible' && driver !== 'solver') return 'impossible is shown only by a solver';
  if (request.outcome === 'survive' && driver === 'solver') return 'a solver looks for an ending: survive is played by random';
  for (const s of [...(request.expect?.always ?? []), ...(request.expect?.never ?? [])]) if (!subject.states.includes(s)) return `${subject.id} lists no state "${s}"`;
  for (const e of Object.keys(request.expect?.events ?? {})) if (!subject.events.includes(e)) return `${subject.id} reports no event "${e}" (it reports ${subject.events.join(', ') || 'none'})`;
  const odd = Object.keys(request.expect ?? {}).filter((k) => !['always', 'never', 'events'].includes(k));
  if (odd.length) return `expect has no ${odd.join(', ')}`;
  limitsOf(settings);
  return null;
}

/** Makes one request: every subject it names, pictured or played. `dir` is where its record and files go. */
export async function proveRequest(request, { config, extensions, screens = [], look = {}, dir }) {
  const fail = (detail) => ({ pass: false, detail, results: [] });
  const missing = notMadeYet(request);
  if (missing.length) return fail(`this version of prove cannot make ${missing.join(', ')}`);
  const found = matchSubjects(extensions, request);
  if (!found.length) return fail(request.subject.includes('*') ? `no subject matches ${request.subject}: a sweep over nothing proves nothing` : `no extension lists ${request.subject}`);
  const { count } = request.settings ?? {};
  if (count !== undefined && found.length !== count) return fail(`${found.length} subjects match ${request.subject}, and the page expects ${count}`);
  try {
    if (request.part === 'proof') screensOf(request, screens);
    for (const { subject, extension } of found) {
      const why = refusal(request, subject, extension);
      if (why) return fail(why);
    }
  } catch (e) {
    return fail(e.message);
  }
  fs.mkdirSync(dir, { recursive: true });
  const results = [];
  for (const { subject, extension } of found) {
    if (request.part === 'proof') {
      const captures = await pictureSubject(extension, request, subject, { dir, screens, look });
      const bad = captures.filter((c) => !c.pass);
      results.push({
        subject: subject.id, pass: !bad.length, captures,
        detail: bad.length ? bad.flatMap((c) => c.checks.filter((k) => !k.pass).map((k) => `${c.screen}: ${k.rule}: ${k.detail}`)).join('; ') : `${captures.length} picture${captures.length === 1 ? '' : 's'}`,
      });
    } else {
      const picture = path.join(dir, `${subject.name.replace(/[^A-Za-z0-9._-]+/g, '-')}.failed.png`);
      const run = await playSubject(extension, request, subject, { failurePicture: path.resolve(picture) });
      if (run.picture) run.picture = path.basename(run.picture);
      results.push(run);
    }
  }
  const bad = results.filter((r) => !r.pass);
  const sweep = request.subject.includes('*');
  const detail = !sweep ? results[0].detail : bad.length ? `${bad.length} of ${results.length} failed: ${bad.map((r) => `${r.subject}: ${r.detail}`).join('; ')}` : `${results.length} of ${results.length} passed`;
  return { pass: !bad.length, detail, results, sources: hashSources(config.root, found.flatMap(({ subject }) => subject.sources)), extension: found[0].extension.hello };
}

/** Which of the requests to make: those named, then only those that are failing or stale, when asked. */
export function chooseRequests(requests, target, { stale, failing, latest, sourcesOf }) {
  let chosen = target === 'all' ? requests : requests.filter((r) => r.id === target || r.product === target);
  if (!chosen.length) throw new Error(`no page asks for ${target}: name a request's id, a product or all`);
  if (stale || failing) {
    chosen = chosen.filter((r) => {
      const last = latest.get(r.id);
      if (failing && last?.outcome === 'fail') return true;
      return stale && (!last || last.fingerprint !== r.fingerprint || (last.sources && last.sources !== sourcesOf(r)));
    });
  }
  return chosen;
}

/** The `prove` command: makes what is asked for, one product at a time, and publishes each product's results as a run. */
export async function prove({ config, pages, target, stale = false, failing = false, dry = false, log = console.log }) {
  const requests = requestsOf(pages.index);
  const products = [...new Set((target === 'all' ? requests : requests.filter((r) => r.id === target || r.product === target)).map((r) => r.product))];
  if (!products.length) throw new Error(`no page asks for ${target}: name a request's id, a product or all`);
  const outcome = { passed: 0, failed: 0, runs: [] };
  for (const product of products) {
    if (target === 'all' && !config.products[product]) { log(`${product}: no extension serves it here, so its requests are left`); continue; }
    const extensions = await connectProduct(config, product);
    try {
      const mine = requests.filter((r) => r.product === product);
      const latest = new Map();
      for (const part of ['proof', 'play']) for (const t of await readLatestRun(pages.source, `${part}:${product}`)) latest.set(t.name, t);
      const sourcesOf = (r) => hashSources(config.root, matchSubjects(extensions, r).flatMap(({ subject }) => subject.sources));
      const chosen = chooseRequests(mine, target === 'all' ? product : target, { stale, failing, latest, sourcesOf });
      if (!chosen.length) { log(`${product}: nothing to make`); continue; }
      const build = buildOf(config, product);
      const date = new Date().toISOString();
      const run = `${date.replace(/[:.]/g, '-')}-${product}`;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-run-'));
      const made = [];
      for (const request of chosen) {
        const result = await proveRequest(request, { config, extensions, screens: pages.screens[product], look: pages.looks[product], dir: path.join(dir, 'artifacts', request.id) });
        made.push({ request, result });
        outcome[result.pass ? 'passed' : 'failed'] += 1;
        log(`${result.pass ? 'pass' : 'FAIL'}  ${request.id.padEnd(13)} ${result.detail}`);
        writeRecord({ dir, run, date, build, request, result });
      }
      const meta = { run, date, product, ...build, extensions: extensions.map(({ hello }) => ({ name: hello.name, version: hello.version, engine: hello.engine ?? null })) };
      for (const part of ['proof', 'play']) writeReport({ dir, part, product, made: made.filter((m) => m.request.part === part), latest, requests: mine.filter((r) => r.part === part) });
      fs.writeFileSync(path.join(dir, 'run.json'), `${JSON.stringify(meta, null, 2)}\n`);
      writeHtmlReport(path.join(dir, 'report.html'), meta, made);
      if (dry) log(`kept, and not published: ${dir}`);
      else {
        const where = await publishRun({ dir, source: pages.source, features: pages.index.features });
        fs.rmSync(dir, { recursive: true, force: true });
        outcome.runs.push(where);
        log(`published ${where}`);
      }
    } finally {
      await Promise.all(extensions.map((x) => x.close()));
    }
  }
  return outcome;
}

function writeRecord({ dir, run, date, build, request, result }) {
  const folder = path.join(dir, 'artifacts', request.id);
  fs.mkdirSync(folder, { recursive: true });
  const { page, reqs, part, ...asked } = request;
  const captures = result.results.flatMap((r) => r.captures ?? []).map((c) => ({ ...c, files: c.files.map((f) => ({ ...f, file: `artifacts/${request.id}/${f.file}` })) }));
  const record = {
    format: part === 'proof' ? 'proofbook-proof/v1' : 'proofbook-run/v1', id: request.id, run, date, request: asked, pass: result.pass, detail: result.detail, build,
    extension: result.extension ? { name: result.extension.name, version: result.extension.version, engine: result.extension.engine ?? null } : null, sources: result.sources ?? null,
    ...(part === 'proof' ? { captures } : { runs: result.results }),
  };
  fs.writeFileSync(path.join(folder, 'record.json'), `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * The report of one part. A suite's newest run stands for all of it, so what was not made this time is carried over
 * from the run before, naming the run it came from. It keeps its own fingerprint, so it goes stale as it would there.
 */
function writeReport({ dir, part, product, made, latest, requests }) {
  if (!made.length) return;
  const now = new Set(made.map((m) => m.request.id));
  const tests = [
    ...made.map(({ request, result }) => ({
      name: request.id, outcome: result.pass ? 'pass' : 'fail', requirements: request.reqs, fingerprint: request.fingerprint, detail: result.detail, ...(result.sources ? { sources: result.sources } : {}),
    })),
    ...requests.filter((r) => !now.has(r.id) && latest.has(r.id)).map((r) => ({ ...latest.get(r.id), requirements: r.reqs })),
  ];
  fs.mkdirSync(path.join(dir, part), { recursive: true });
  fs.writeFileSync(path.join(dir, part, `${product}.json`), `${JSON.stringify({ format: 'proofbook-test-report/v1', tests }, null, 2)}\n`);
}

