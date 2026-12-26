// Matching test results to requirements. This module has no Node dependency: the CLI uses it, and the site's pages
// run it in the browser on the results they fetch, so a state is worked out the same way everywhere.
//
// A test names the requirements it checks in its own name, as [KEY-Rn] (a C++ spec's Describe or It), or in a report
// that lists them beside it (the live tests' proofbook-test-report/v1). A row of a feature's validation table whose way is
// "unit test" names a test or the prefix of a set of tests; it is satisfied for a requirement by the tests under that
// prefix that name the requirement. A row of any other way (a metric, a review, a playtest) is settled by a report
// entry named exactly as the row's check that names the requirement: `proofbook metrics` writes those for
// the metric rows. A requirement is never matched by a test's prose, only by its id.

export const STATES = ['pass', 'fail', 'not run', 'no check'];

const TAGGED = /\[([A-Z][A-Z0-9]*-[A-Z]\d+)\]/g;
const ID = /^[A-Z][A-Z0-9]*-[A-Z]\d+$/;
const ENGINE_STATES = { Success: 'pass', Fail: 'fail' };
const WORST = ['pass', 'skip', 'fail'];

/** The requirement ids a test's name carries, and its name without them. */
export function requirementTags(name) {
  const ids = [...String(name).matchAll(TAGGED)].map((m) => m[1]);
  return { ids: [...new Set(ids)], bare: String(name).replace(/\s*\[[A-Z][A-Z0-9]*-[A-Z]\d+\]/g, '') };
}

/** The tests of one report, each as {name, outcome: pass|fail|skip, requirements}; null for a file that is no report. */
export function readReport(json) {
  if (/^[a-z][a-z0-9-]*-test-report\/v1$/.test(json?.format ?? '') && Array.isArray(json.tests)) {
    return json.tests.map((t) => ({
      name: t.name,
      outcome: t.outcome === 'pass' ? 'pass' : t.outcome === 'skip' ? 'skip' : 'fail',
      requirements: [...new Set(t.requirements ?? [])],
      detail: t.detail ?? '',
      ...(t.fingerprint ? { fingerprint: t.fingerprint } : {}),
      ...(t.from ? { from: t.from } : {}),
    }));
  }
  if (Array.isArray(json?.tests) && json.tests.every((t) => typeof t.fullTestPath === 'string')) {
    return json.tests.map((t) => {
      const { ids, bare } = requirementTags(t.fullTestPath);
      const tagIds = (t.tags ?? []).map((x) => String(x).replace(/^\[|\]$/g, '')).filter((x) => ID.test(x));
      return { name: bare, outcome: ENGINE_STATES[t.state] ?? 'skip', requirements: [...new Set([...ids, ...tagIds])], detail: '' };
    });
  }
  return null;
}

const under = (name, check) => name === check || name.startsWith(`${check}.`);
// A unit-test row reaches every test under its name; a row of any other way only the entry named as its check.
const reaches = (row, name) => (row.way === 'unit test' ? under(name, row.check) : name === row.check);

/**
 * The results a run's tests give the features' requirements: one per requirement and unit-test row its tests reach,
 * with every test that decided it. `features` is the shape lib.mjs's parseFeature gives, or requirements.json's.
 * Errors: a test naming a requirement no page holds. Warnings: a row whose tests ran but none names the requirement,
 * and a test naming a requirement that no row of its own reaches.
 */
export function matchRun(features, tests, meta = {}) {
  const known = new Map(features.flatMap((f) => f.requirements.map((r) => [r.id, f])));
  const errors = [];
  const warnings = [];
  const results = [];
  const reached = new Set();
  for (const t of tests) for (const id of t.requirements) {
    if (!known.has(id)) errors.push(`${t.name} names ${id}, which no page holds`);
  }
  for (const f of features) {
    // A request's fingerprint as its page words it: a result made for another wording, or that names none, proves
    // nothing about this one.
    const asked = new Map([...(f.proof ?? []), ...(f.play ?? [])].map((p) => [p.id, p.fingerprint]));
    for (const row of f.validation) {
      const ran = tests.filter((t) => reaches(row, t.name)).map((t) => {
        if (!asked.has(row.check) || t.fingerprint === asked.get(row.check)) return t;
        const why = t.fingerprint ? 'stale: made for an earlier wording of the request' : 'stale: the result names no fingerprint of its request';
        return { ...t, outcome: 'skip', detail: t.detail ? `${why} (it said: ${t.detail})` : why };
      });
      if (ran.length === 0) continue;
      const reqs = row.reqs.includes('all') ? f.requirements.map((r) => r.id) : row.reqs;
      for (const req of reqs) {
        const named = ran.filter((t) => t.requirements.includes(req));
        named.forEach((t) => reached.add(`${t.name}\u0000${req}`));
        if (named.length === 0) {
          warnings.push(`${f.path}: ${req}, ${row.check}: ${ran.length} test(s) ran, none names ${req}`);
          continue;
        }
        const counts = { pass: 0, fail: 0, skip: 0 };
        named.forEach((t) => (counts[t.outcome] += 1));
        const worst = named.reduce((w, t) => (WORST.indexOf(t.outcome) > WORST.indexOf(w) ? t.outcome : w), 'pass');
        results.push({
          req, way: row.way, check: row.check,
          result: worst === 'skip' ? 'not run' : worst,
          tests: counts,
          names: named.map((t) => ({ name: t.name, outcome: t.outcome, detail: t.detail ?? '', ...(t.from ? { from: t.from } : {}) })),
          run: t0(meta.run), commit: t0(meta.commit), date: t0(meta.date), dirty: meta.dirty ?? null,
        });
      }
    }
  }
  for (const t of tests) for (const id of t.requirements) {
    if (known.has(id) && !reached.has(`${t.name}\u0000${id}`)) {
      warnings.push(`${t.name} names ${id}, but no row of ${known.get(id).path} reaches it`);
    }
  }
  return { results, errors, warnings };
}

const t0 = (v) => v ?? null;

/**
 * The latest result of one check of one requirement, by date. A check is matched by its way and its name exactly as
 * the page writes it; a result from tests names the requirement it is for, one recorded otherwise may not.
 */
export function latestResult(results, way, check, req = null) {
  return results
    .filter((r) => r.way === way && r.check === check && (!r.req || r.req === req))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] ?? null;
}

/** Each requirement of a feature with its checks, the latest result of each, and its state. */
export function requirementStatus(feature, results) {
  return feature.requirements.map((r) => {
    const checks = feature.validation
      .filter((v) => v.reqs.includes(r.id) || v.reqs.includes('all'))
      .map((v) => ({ way: v.way, check: v.check, result: latestResult(results, v.way, v.check, r.id) }));
    let state;
    if (checks.length === 0) state = 'no check';
    else if (checks.some((c) => c.result?.result === 'fail')) state = 'fail';
    else if (checks.some((c) => c.result?.result !== 'pass')) state = 'not run';
    else state = 'pass';
    return { ...r, checks, state };
  });
}

export function countStates(statuses) {
  const counts = Object.fromEntries(STATES.map((s) => [s, 0]));
  for (const s of statuses) counts[s.state] += 1;
  return counts;
}

// ---------- the runs a site reads ----------
//
// latest.json, beside the runs, names the newest run of each suite: {"suites": {"<suite>": "<run>"}}. A run's
// run.json lists its reports by suite: {"run", "date", "commit", "dirty", "reports": [{"suite", "file"}]}.

/** latest.json with one run's suites pointed at it. */
export function updateLatest(latest, runMeta) {
  const suites = { ...(latest?.suites ?? {}) };
  for (const { suite } of runMeta.reports ?? []) suites[suite] = runMeta.run;
  return { suites };
}

/**
 * The suite a report in a run folder belongs to, from its path: specs/<filter>/index.json (an Unreal automation
 * report), or <kind>/<name>.json for any other report: live/<name>.json, metrics/marketing.json, tests/<project>.json.
 */
export function suiteOfReport(file) {
  const parts = file.split('/');
  if (parts[0] === 'specs' && parts.length >= 3) return `specs:${parts.slice(1, -1).join('/')}`;
  if (parts.length === 2) return `${parts[0]}:${parts[1].replace(/\.json$/, '')}`;
  return `other:${file}`;
}

/**
 * Every test of the latest run of each suite, fetched with `get(path) -> Promise<json>` relative to the results root.
 * A suite's tests come only from its own latest run, so an older run never hides a newer one. Gives the tests, each
 * run's metadata and what could not be read.
 */
export async function loadLatest(get) {
  const latest = await get('latest.json');
  if (typeof latest?.suites !== 'object' || latest.suites === null || Array.isArray(latest.suites)) throw new Error('latest.json: it does not say which runs are the latest');
  const byRun = new Map();
  for (const [suite, run] of Object.entries(latest.suites)) {
    if (!byRun.has(run)) byRun.set(run, []);
    byRun.get(run).push(suite);
  }
  const runs = [];
  const tests = [];
  const problems = [];
  for (const [run, suites] of byRun) {
    let meta;
    try {
      meta = await get(`${run}/run.json`);
    } catch (e) {
      problems.push(`${run}/run.json: ${e.message}`);
      continue;
    }
    runs.push({ ...meta, suites });
    const reports = (meta?.reports ?? []).filter((r) => suites.includes(r.suite));
    for (const suite of suites.filter((s) => !reports.some((r) => r.suite === s))) problems.push(`${run}/run.json: it names no report of ${suite}`);
    for (const report of reports) {
      try {
        const read = readReport(await get(`${run}/${report.file}`));
        if (read) tests.push(...read.map((t) => ({ ...t, run }))); else problems.push(`${run}/${report.file}: it is no test report`);
      } catch (e) {
        problems.push(`${run}/${report.file}: ${e.message}`);
      }
    }
  }
  return { runs, tests, problems };
}

/** The results of the latest runs: each test matched with its own run's metadata. */
export function resultsOfRuns(features, runs, tests) {
  const all = { results: [], errors: [], warnings: [] };
  for (const meta of runs) {
    const { results, errors, warnings } = matchRun(features, tests.filter((t) => t.run === meta.run), meta);
    all.results.push(...results);
    all.errors.push(...errors);
    all.warnings.push(...warnings);
  }
  return all;
}
