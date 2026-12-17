// /requirements.json: every feature's requirements and validation rows, which a page matches the latest test runs
// against in the browser. Written from the pages at build, so it changes only when they do.
import { loadRepo, requirementsIndex } from '../docs/lib.mjs';

import { REPO_ROOT } from '../docs/lib.mjs';

export const prerender = true;

export function GET() {
  return new Response(JSON.stringify(requirementsIndex(loadRepo(REPO_ROOT))), { headers: { 'Content-Type': 'application/json' } });
}
