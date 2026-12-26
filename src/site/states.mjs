// The state of every requirement from the newest runs, worked out in the browser: one reading for the pages and for the
// canvas, so the two never say different things. Matching is match.mjs's, as the command line's is.

import { countStates, loadLatest, requirementStatus, resultsOfRuns } from '../docs/match.mjs';

/** The sign of each state, so that none is told by its colour alone. */
export const SIGNS = { pass: '✓', fail: '✕', 'not run': '○', 'no check': '–', unknown: '?' };

/** How many of each state, in the order they are shown: [state, how many], those of none left out. */
export function countsOf(statuses) {
  const known = countStates(statuses.filter((s) => s.state !== 'unknown'));
  const counts = { ...known, unknown: statuses.length - Object.values(known).reduce((sum, n) => sum + n, 0) };
  return ['pass', 'fail', 'not run', 'no check', 'unknown'].filter((s) => counts[s]).map((s) => [s, counts[s]]);
}

/**
 * The states of these features' requirements, from the results `get(path)` reads. `unknown` is null, or why no result
 * could be read: then a requirement with a check is "unknown", and one with none is still "no check", which its page
 * says by itself. Where only some of the runs could be read, `problems` says which could not, and a requirement is
 * "unknown" when a result it lacks may be in one of those.
 */
export async function readStates(features, get) {
  try {
    const { runs, tests, problems } = await loadLatest(get);
    return statesOf(features, { runs, tests, problems });
  } catch (e) {
    return statesOf(features, { unknown: e.message || 'no answer' });
  }
}

/** The same from runs already read: {runs, tests, problems}, or {unknown: why}. */
export function statesOf(features, { runs = [], tests = [], problems = [], unknown = null }) {
  const { results } = unknown ? { results: [] } : resultsOfRuns(features, runs, tests);
  const isUnknown = (s) => (unknown ? s.checks.length > 0 : problems.length > 0 && s.state === 'not run' && s.checks.some((c) => !c.result));
  const byPath = new Map();
  const byReq = new Map();
  for (const f of features) {
    const statuses = requirementStatus(f, results).map((s) => (isUnknown(s) ? { ...s, state: 'unknown' } : s));
    byPath.set(f.path, statuses);
    for (const s of statuses) byReq.set(s.id, s);
  }
  return { unknown, runs, tests, problems, results, byPath, byReq };
}
