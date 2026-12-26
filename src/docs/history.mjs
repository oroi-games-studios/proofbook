// The day a question, a proposal or an open item first appears in the history of the pages, so that the canvas can say
// how long it has waited. Read from git once, in the background, and again when the history has moved on. Pages with no
// history, or with only a part of it, give no days.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const git = async (root, ...args) => (await run('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, maxBuffer: 512 * 1024 * 1024, windowsHide: true })).stdout;

/** What an item is known by: the start of its words, so that a line added under it leaves it the same item. */
export const itemKey = (text) => String(text).split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, 48);

const DAY = /^\u0001(\d{4}-\d{2}-\d{2})$/;

/**
 * The first day of every file in these folders, and of every item under Unresolved. A file that was moved keeps the day
 * it came under its first name. Gives {files: Map(path, day), items: Map(page + '\n' + itemKey, day)}, empty when the
 * folder has no history.
 */
export async function firstDays(root, { folders, pages }) {
  const files = new Map();
  const items = new Map();
  try {
    if ((await git(root, 'rev-parse', '--is-shallow-repository')).trim() === 'true') return { files, items };
    const log = ['log', '--reverse', '--topo-order', '--relative', '--date=short', '--format=%x01%ad'];
    const [named, patch] = await Promise.all([
      git(root, ...log, '--name-status', '-M', '--diff-filter=AR', '--', ...folders),
      git(root, ...log, '-p', '-U0', '--no-color', '--no-ext-diff', '-M', '--', ...pages),
    ]);
    let day = null;
    for (const line of named.split('\n')) {
      const d = DAY.exec(line);
      if (d) { day = d[1]; continue; }
      const [what, from, to] = line.split('\t');
      if (what === 'A' && !files.has(from)) files.set(from, day);
      else if (what?.startsWith('R')) files.set(to, files.get(from) ?? day);
    }
    let page = null;
    for (const line of patch.split('\n')) {
      const d = DAY.exec(line);
      if (d) { day = d[1]; continue; }
      const f = /^\+\+\+ b\/(.+?)\s*$/.exec(line);
      if (f) { page = f[1]; continue; }
      const item = /^\+- \*\*[^*]+\*\*\s*(.*)$/.exec(line);
      if (!item || !page) continue;
      const key = `${page}\n${itemKey(item[1])}`;
      if (!items.has(key)) items.set(key, day);
    }
  } catch { /* no git, or no history: nothing says how long anything has waited */ }
  return { files, items };
}

/** The commit the pages are at; null with no history. */
export const headOf = async (root) => { try { return (await git(root, 'rev-parse', 'HEAD')).trim(); } catch { return null; } };
