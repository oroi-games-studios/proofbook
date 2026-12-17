#!/usr/bin/env node
// proofbook <command>
//
// Start
//   init [<folder>]                 write a first set of pages, an extension to fill in and a proofbook.config.json
//   init --site                     write what the pages need to be read as a site
//
// The pages
//   check [--all]                   fail on any error; warnings are reported and do not fail
//   new <kind> <where> --key <KEY>  a new page: capability <slug>, feature <product>/<slug>, strategy <area>/<slug>
//   index                           rewrite every generated list
//   ls | show <KEY> | status        the requirements, with the states the latest runs give them
//   tokens                          write mockups/_shared/tokens.css from brand/tokens.json, for mockups to draw with
//   proofs [--json] | plays [--json]  every picture and every run the pages ask for
//   tests                           read the code's tests with the reader site.config.json names
//
// The proof
//   prove <id | product | all> [--stale] [--failing] [--dry]   make it, judge it and publish the results
//   replay <run> <id> [<subject>]   play a kept run again and say where it ends
//   conformance <product>           test the product's extensions before believing them
//   subjects <product>              what the product's extensions can picture and play
//
// The results
//   import junit <file…> --product <product> [--suite <name>]  publish a test runner's report
//   metrics [--marketing <folder>] [--dry]                     publish the metric checks, from the readings
//   results <folder> | publish <folder>                        what a run's reports give; put one where results are read
//
// Run it in the repository whose product is proved, where proofbook.config.json is, or in the folder of the pages.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildOf, findRoot, readConfig, readPages, requestsOf } from './core/config.mjs';
import { conformance } from './core/conformance.mjs';
import { readJunit } from './core/junit.mjs';
import { replayRecord } from './core/play.mjs';
import { connectProduct, matchSubjects, prove } from './core/prove.mjs';
import { publishRun } from './docs/publish.mjs';
import {
  REPO_ROOT, TESTS_JSON, checkRepo, requirementsIndex, countStates, listSitePages, loadLatest, loadRepo, matchRun, metricsReport,
  parseFrontmatter, readRunFolder, readSiteConfig, renderBlocks, replaceBlock, requirementStatus, resultsOfRuns, scaffold,
  settingsOf, tokensCss, writeKeepingEndings,
} from './docs/lib.mjs';
import { download, resultsGetter, resultsSource } from './docs/s3.mjs';
import { renderTestPages } from './docs/tests.mjs';

const ROOT = REPO_ROOT; // the pages
const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // the tool
const CONFIG = readSiteConfig(ROOT);
const SETTINGS = settingsOf(CONFIG);
const P = SETTINGS.P;
const toPosixPath = (p) => p.split(path.sep).join('/');

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function source(args) {
  const s = resultsSource(ROOT, process.env, findRoot() ?? ROOT);
  const profile = option(args, '--profile');
  return profile ? { ...s, profile } : s;
}

function rewriteBlocks(repo) {
  const blocks = renderBlocks(repo);
  for (const [rel, byName] of Object.entries(blocks)) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue; // a small set of pages has no such overview
    let after = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    for (const [name, content] of Object.entries(byName)) {
      try {
        after = replaceBlock(after, name, content);
      } catch (e) {
        throw new Error(`${rel}: ${e.message}`);
      }
    }
    if (writeKeepingEndings(file, after)) console.log(`wrote ${rel}`);
  }
}

/** Writes every page's generated test pages, and removes the ones no page has any more. */
function rewriteTestPages(repo) {
  const pages = renderTestPages(repo.features, repo.tests, SETTINGS.TEST_KINDS);
  for (const rel of listSitePages(ROOT, CONFIG)) {
    if (!SETTINGS.TEST_PAGE_FILES.includes(path.posix.basename(rel)) || pages[rel]) continue;
    if (parseFrontmatter(fs.readFileSync(path.join(ROOT, rel), 'utf8')).data.generated !== 'tests') continue;
    fs.rmSync(path.join(ROOT, rel));
    const dir = path.dirname(path.join(ROOT, rel));
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
    console.log(`removed ${rel}`);
  }
  for (const [rel, text] of Object.entries(pages)) {
    if (writeKeepingEndings(path.join(ROOT, rel), text)) console.log(`wrote ${rel}`);
  }
}

/** The latest runs' results for the repository's features; none, with the reason, when they cannot be read. */
async function latestResults(repo, args) {
  try {
    const { runs, tests, problems } = await loadLatest(resultsGetter(source(args)));
    for (const p of problems) console.log(`warning ${p}`);
    for (const r of runs) console.log(`run ${r.run}: ${r.date ?? '?'}, commit ${String(r.commit ?? '?').slice(0, 10)}${r.dirty ? ' with uncommitted changes' : ''} (${r.suites.join(', ')})`);
    return resultsOfRuns(repo.features, runs, tests).results;
  } catch (e) {
    console.log(`no results read: ${e.message.split('\n')[0]}`);
    return [];
  }
}

const countsText = (c) => `pass ${c.pass} · fail ${c.fail} · not run ${c['not run']} · no check ${c['no check']}`;

/** Prints what a run gives each requirement; false when it has an error. */
function report(run, dir) {
  if (!run.reports.length) throw new Error(`no test report under ${dir}`);
  for (const r of run.reports) console.log(`read ${r.file} (${r.suite}): ${r.tests} tests`);
  const { results, errors, warnings } = matchRun(loadRepo(ROOT).features, run.tests, run.meta);
  for (const w of warnings) console.log(`warning ${w}`);
  for (const e of errors) console.log(`error   ${e}`);
  const tagged = run.tests.filter((t) => t.requirements.length).length;
  console.log(`${run.tests.length} tests, ${tagged} name a requirement; ${results.length} result(s), ${errors.length} error(s), ${warnings.length} warning(s)`);
  for (const r of results) console.log(`  ${r.req.padEnd(10)} ${r.result.padEnd(8)} ${r.check}  (pass ${r.tests.pass}, fail ${r.tests.fail}, skip ${r.tests.skip})`);
  if (errors.length) process.exitCode = 1;
  return errors.length === 0;
}

const commands = {
  async ls(args) {
    const repo = loadRepo(ROOT);
    const results = await latestResults(repo, args);
    for (const f of repo.features) {
      const where = f.kind === 'capability' ? 'capability' : f.kind === 'strategy' ? `strategy/${f.area}` : f.kind === 'module' ? `${f.product}/modules` : f.part ? `${f.product}/${f.part}` : f.product;
      console.log(`${String(f.data.key).padEnd(9)} ${where.padEnd(22)} ${f.data.title}  [${countsText(countStates(requirementStatus(f, results)))}]`);
    }
  },

  async show([key, ...args]) {
    const repo = loadRepo(ROOT);
    const f = repo.features.find((x) => x.data.key === key);
    if (!f) throw new Error(`no page with key ${key}`);
    const results = await latestResults(repo, args);
    console.log(`\n${f.data.title} (${SETTINGS.written(f.kind)}) — ${f.path}\n${f.data.description}\n`);
    for (const s of requirementStatus(f, results)) {
      console.log(`${s.id.padEnd(8)} ${s.priority.padEnd(6)} ${s.state.padEnd(8)} ${s.text}`);
      for (const c of s.checks) {
        console.log(`${' '.repeat(24)}${c.way}: ${c.check}${c.result ? `  → ${c.result.result}` : ''}`);
        for (const t of c.result?.names ?? []) console.log(`${' '.repeat(28)}${t.outcome.padEnd(5)} ${t.name}${t.detail ? `  (${t.detail})` : ''}`);
      }
    }
  },

  async status(args) {
    const repo = loadRepo(ROOT);
    const results = await latestResults(repo, args);
    for (const f of repo.features) {
      console.log(`\n${f.data.title} (${f.path})`);
      for (const s of requirementStatus(f, results)) console.log(`  ${s.id.padEnd(10)} ${s.state}`);
    }
  },

  /**
   * Every proof the pages ask for: what Lookbook is asked to make. --json prints the requests as the tool
   * reads them, each with its fingerprint and the requirements its picture rows check.
   */
  proofs(args) {
    const index = requirementsIndex(loadRepo(ROOT));
    const requests = index.features.flatMap((f) => f.proof.map((p) => ({ ...p, page: f.path })));
    if (args.includes('--json')) {
      console.log(JSON.stringify({ format: `${SETTINGS.prefix}-proof-requests/v1`, screens: index.screens, requests }, null, 2));
      return;
    }
    for (const p of requests) console.log(`${p.id.padEnd(14)} ${String(p.product).padEnd(20)} ${p.kind.padEnd(9)} ${p.subject}  (${p.page}; ${p.reqs.join(', ') || 'no picture row'})`);
    console.log(`${requests.length} proof(s) asked for`);
  },

  /**
   * Every run the pages ask for: what the Proving ground is asked to play. --json prints the requests as it reads them,
   * each with its fingerprint and the requirements its autoplay rows check.
   */
  plays(args) {
    const requests = requirementsIndex(loadRepo(ROOT)).features.flatMap((f) => f.play.map((p) => ({ ...p, page: f.path })));
    if (args.includes('--json')) {
      console.log(JSON.stringify({ format: `${SETTINGS.prefix}-play-requests/v1`, requests }, null, 2));
      return;
    }
    for (const p of requests) console.log(`${p.id.padEnd(14)} ${String(p.product).padEnd(20)} ${p.outcome.padEnd(8)} ${p.subject}  (${p.page}; ${p.reqs.join(', ') || 'no autoplay row'})`);
    console.log(`${requests.length} run(s) asked for`);
  },

  /** Errors, then warnings; the pages still to be given checks (unchecked: true) are counted, and listed with --all. */
  check(args) {
    const { repo, errors, warnings } = checkRepo(ROOT);
    const isUnchecked = (w) => / with no check yet \(unchecked: true\)$/.test(w.message);
    const isLater = (w) => / this version of prove cannot make /.test(w.message);
    for (const w of warnings.filter((x) => args.includes('--all') || !(isUnchecked(x) || isLater(x)))) console.log(`warning ${w.path}${w.line ? `:${w.line}` : ''}  ${w.message}`);
    for (const e of errors) console.log(`error   ${e.path}:${e.line}  ${e.message}`);
    const count = (kind) => repo.features.filter((f) => f.kind === kind).length;
    const reqs = repo.features.reduce((n, f) => n + f.requirements.length, 0);
    const unchecked = warnings.filter(isUnchecked).length;
    const kinds = [
      `${count('feature')} features in ${repo.products.length} ${P.many}`,
      ...(count('module') ? [`${count('module')} modules`] : []),
      `${count('capability')} capabilities`,
      ...(SETTINGS.strategy ? [`${count('strategy')} strategy pages`] : []),
    ];
    console.log(`${kinds.join(', ')}; ${reqs} requirements`);
    if (unchecked) console.log(`${unchecked} pages are marked unchecked: true, with musts still to be given a check (--all lists them)`);
    const later = warnings.filter(isLater).length;
    if (later) console.log(`${later} time(s) a page asks for what this version of prove cannot make yet (--all lists them)`);
    console.log(`${errors.length} error(s), ${warnings.length - unchecked - later} other warning(s)`);
    if (errors.length) process.exitCode = 1;
  },

  index() {
    const repo = loadRepo(ROOT);
    rewriteTestPages(repo);
    rewriteBlocks(repo);
  },

  /**
   * The code repository's tests and modules, read by the studio's own reader (site.config.json, tests.reader) into
   * validation/tests.json. The reader takes the command's options, such as where the code repository is checked out.
   */
  async tests(args) {
    const reader = CONFIG.tests?.reader;
    if (!reader) throw new Error('site.config.json names no tests.reader: the code repository\'s tests are not read here');
    const { readTests } = await import(pathToFileURL(path.join(ROOT, reader)).href);
    const catalogue = await readTests({ root: ROOT, args, option: (name) => option(args, name) });
    fs.writeFileSync(path.join(ROOT, TESTS_JSON), `${JSON.stringify(catalogue, null, 1)}\n`);
    const by = Object.keys(SETTINGS.TEST_KINDS).map((k) => `${catalogue.tests.filter((t) => t.kind === k).length} ${k}`).join(', ');
    console.log(`wrote ${TESTS_JSON}: ${catalogue.modules.length} modules; ${by} tests at ${catalogue.ref} (${catalogue.commit.slice(0, 10)}); now proofbook index`);
  },

  tokens() {
    const out = path.join(ROOT, 'mockups', '_shared', 'tokens.css');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, tokensCss(JSON.parse(fs.readFileSync(path.join(ROOT, 'brand', 'tokens.json'), 'utf8')), SETTINGS.prefix));
    console.log('wrote mockups/_shared/tokens.css');
  },

  new(args) {
    const [kind, name] = args;
    const key = option(args, '--key');
    if (!kind || !name || !key) throw new Error(`usage: new capability <slug> | new ${P.featureKind} <${P.one}>/[<part>/]<slug> | new module <${P.one}>/<Module>${SETTINGS.strategy ? ' | new strategy <area>/<slug>' : ''}, then --key <KEY> [--title "<Title>"]`);
    const repo = loadRepo(ROOT);
    const product = kind === P.featureKind ? repo.products.find((a) => a.id === name.split('/')[0]) : null;
    const { path: rel, text } = scaffold(kind, name, key, option(args, '--title'), product?.data.version, CONFIG);
    const file = path.join(ROOT, rel);
    if (fs.existsSync(file)) throw new Error(`${rel} exists`);
    if (repo.features.some((f) => f.data.key === key)) throw new Error(`key ${key} is taken`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    console.log(`wrote ${rel}; fill it in, then proofbook index and proofbook check`);
    const folder = kind === 'module' ? path.posix.dirname(path.posix.dirname(rel)) : path.posix.dirname(rel);
    if (kind !== 'capability' && !fs.existsSync(path.join(ROOT, folder, 'README.md'))) {
      console.log(`${folder}/README.md is needed too: its overview, with a generated block (docs/writing-pages.md)`);
    }
    if (kind === 'module') console.log(`its ${P.one}'s README lists its modules in a <!-- features:modules:start --> ... <!-- features:modules:end --> block`);
  },

  /**
   * The metric checks' results, from the marketing's own readings (marketing/<area>/analytics.json in the monorepo),
   * written as a run and published where results are read. --dry prints them and writes nothing.
   */
  async metrics(args) {
    const s = source(args);
    const named = option(args, '--marketing') ?? s.marketing;
    if (!named) throw new Error('no marketing folder: pass --marketing <folder>, or name one in validation/source.json');
    const marketing = path.resolve(ROOT, named);
    if (!fs.existsSync(marketing)) throw new Error(`no marketing folder at ${marketing}: pass --marketing <folder>`);
    const readingsOf = (area) => {
      const file = path.join(marketing, CONFIG.marketingAreas[area] ?? area, 'analytics.json');
      if (!fs.existsSync(file)) return null;
      return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')).readings ?? [];
    };
    const reportJson = metricsReport(loadRepo(ROOT), readingsOf);
    if (!reportJson.tests.length) {
      console.log('no page has a metric check yet');
      return;
    }
    const runId = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'features-metrics-'));
    fs.mkdirSync(path.join(dir, 'metrics'));
    fs.writeFileSync(path.join(dir, 'metrics', 'marketing.json'), `${JSON.stringify(reportJson, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'run.json'), `${JSON.stringify({ run: runId, date: new Date().toISOString(), source: toPosixPath(path.relative(ROOT, marketing)) }, null, 2)}\n`);
    if (args.includes('--dry')) {
      for (const t of reportJson.tests) console.log(`${t.outcome.padEnd(5)} ${t.requirements.join(', ').padEnd(14)} ${t.name}  (${t.detail})`);
      return;
    }
    await commands.publish([dir, ...args.filter((a) => a !== '--dry')]);
  },

  /** One run's matching, printed: a run read from a folder or downloaded from S3. Exits 1 on an error. */
  results(args) {
    const from = args[0];
    if (!from) throw new Error('usage: results <folder | s3://…/<run>/> [--profile <name>]');
    let dir = from;
    if (from.startsWith('s3://')) {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'features-run-'));
      download(from.endsWith('/') ? from : `${from}/`, dir, source(args).profile);
    }
    report(readRunFolder(dir), dir);
  },

  /** Puts a run folder where results are read and makes it its suites' latest; checks it first. */
  async publish(args) {
    const dir = args[0];
    if (!dir || !fs.existsSync(dir)) throw new Error('usage: publish <run folder>');
    const { features, source: s } = await where(args);
    console.log(`published ${await publishRun({ dir, source: s, features })}`);
  },

  /** A test runner's JUnit report as a run: its tests settle the unit test rows that name them. */
  async import(args) {
    const [kind, ...rest] = args;
    const named = new Set(['--product', '--suite', '--profile'].flatMap((o) => (option(rest, o) ? [o, option(rest, o)] : [])));
    const files = rest.filter((f) => !named.has(f));
    const product = option(rest, '--product');
    if (kind !== 'junit' || !files.length || !product) throw new Error('usage: import junit <file…> --product <product> [--suite <name>]');
    const suite = option(rest, '--suite') ?? product;
    const tests = files.flatMap((f) => readJunit(fs.readFileSync(f, 'utf8')).tests);
    if (!tests.length) throw new Error(`no test in ${files.join(', ')}`);
    const { features, source: s, config } = await where(rest);
    const date = new Date().toISOString();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proofbook-junit-'));
    fs.mkdirSync(path.join(dir, 'tests'));
    fs.writeFileSync(path.join(dir, 'tests', `${suite}.json`), `${JSON.stringify({ format: 'proofbook-test-report/v1', tests }, null, 2)}\n`);
    const build = config?.products[product] ? buildOf(config, product) : {};
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ run: `${date.replace(/[:.]/g, '-')}-${suite}-tests`, date, product, ...build }));
    const { warnings } = matchRun(features, tests);
    for (const w of warnings) console.log(`warning ${w}`);
    console.log(`${tests.length} tests, ${tests.filter((t) => t.requirements.length).length} name a requirement`);
    try { console.log(`published ${await publishRun({ dir, source: s, features })}`); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },

  async prove(args) {
    const target = args.find((a) => !a.startsWith('--'));
    if (!target) throw new Error('usage: prove <id | product | all> [--stale] [--failing] [--dry]');
    const config = home();
    const outcome = await prove({ config, pages: await readPages(config), target, stale: args.includes('--stale'), failing: args.includes('--failing'), dry: args.includes('--dry') });
    console.log(`${outcome.passed} passed, ${outcome.failed} failed`);
    if (outcome.failed) process.exitCode = 1;
  },

  async replay([run, id, subjectId]) {
    if (!run || !id) throw new Error('usage: replay <run> <id> [<subject>]');
    const config = home();
    const pages = await readPages(config);
    const record = await resultsGetter(pages.source)(`${run}/artifacts/${id}/record.json`);
    const kept = record.runs?.filter((r) => !subjectId || r.subject === subjectId) ?? [];
    const one = kept.find((r) => !r.pass) ?? kept[0];
    if (!one?.inputs) throw new Error(`${run} kept no run of ${id}${subjectId ? ` on ${subjectId}` : ''}`);
    const extensions = await connectProduct(config, record.request.product);
    try {
      const [found] = matchSubjects(extensions, { subject: one.subject });
      if (!found) throw new Error(`no extension lists ${one.subject} now`);
      const { end, state, steps } = await replayRecord(found.extension, record.request, found.subject, one);
      console.log(`${one.subject}: ${end.how} at step ${steps}${end.reason ? `: ${end.reason}` : ''}`);
      if (state?.view) console.log(typeof state.view === 'string' ? state.view : JSON.stringify(state.view, null, 2));
    } finally {
      await Promise.all(extensions.map((x) => x.close()));
    }
  },

  async conformance([product]) {
    const config = home();
    if (!product) throw new Error('usage: conformance <product>');
    const named = config.products[product]?.known;
    const known = typeof named === 'string' ? JSON.parse(fs.readFileSync(path.resolve(config.root, named), 'utf8')) : named ?? [];
    const pages = await readPages(config);
    const extensions = await connectProduct(config, product);
    try {
      const results = await conformance({ config, extensions, known, screens: pages.screens[product], look: pages.looks[product] });
      for (const r of results) console.log(`${r.skipped ? 'none' : r.pass ? 'pass' : 'FAIL'}  ${r.extension}: ${r.name}: ${r.detail}`);
      const failed = results.filter((r) => !r.pass && !r.skipped).length;
      console.log(failed ? `${failed} failed: do not believe this extension yet` : 'conforms');
      if (failed) process.exitCode = 1;
    } finally {
      await Promise.all(extensions.map((x) => x.close()));
    }
  },

  async subjects([product]) {
    if (!product) throw new Error('usage: subjects <product>');
    const extensions = await connectProduct(home(), product);
    for (const x of extensions) {
      console.log(`${x.hello.name} ${x.hello.version}${x.hello.engine ? ` (${x.hello.engine.name} ${x.hello.engine.version ?? ''})` : ''}`);
      for (const s of x.subjects) console.log(`  ${s.id.padEnd(28)} ${s.captures ? 'picture ' : ''}${s.drivers.join(' ')}${s.states.length ? `  states: ${s.states.join(', ')}` : ''}${s.test ? '  (a test subject)' : ''}`);
    }
    await Promise.all(extensions.map((x) => x.close()));
  },

  init(args) {
    const site = args.includes('--site');
    const to = site ? ROOT : path.resolve(args.find((a) => !a.startsWith('--')) ?? '.');
    const from = path.join(HOME, site ? 'template-site' : 'template');
    const files = fs.readdirSync(from, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(from, path.join(f.parentPath, f.name)));
    const there = files.filter((f) => fs.existsSync(path.join(to, f)));
    if (there.length) throw new Error(`not written: ${there.join(', ')} ${there.length === 1 ? 'is' : 'are'} there already`);
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true });
      fs.copyFileSync(path.join(from, f), path.join(to, f));
      console.log(`wrote ${f}`);
    }
    console.log(site ? `now, in ${path.relative(process.cwd(), to) || '.'}: npm install, then npm run dev` : 'now: proofbook check');
  },
};

/** The repository whose product is proved. */
function home() {
  const root = findRoot();
  if (!root) throw new Error('no proofbook.config.json here or above: run this in the repository whose product is proved');
  return readConfig(root);
}

/** The pages' requirements and where results go: by proofbook.config.json, or by the folder of pages alone. */
async function where(args) {
  const root = findRoot();
  if (root) {
    const config = readConfig(root);
    const pages = await readPages(config);
    return { config, features: pages.index.features, source: pages.source };
  }
  return { config: null, features: loadRepo(ROOT).features, source: source(args) };
}

const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, command ?? '')) {
  console.log(`commands: ${Object.keys(commands).join(', ')}`);
  process.exitCode = command ? 1 : 0;
} else {
  try {
    await commands[command](args);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
