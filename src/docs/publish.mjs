// Puts a run where results are read, and reads a suite's newest run back. Every file of a run is in place before
// latest.json names it, and nothing published is ever overwritten.

import fs from 'node:fs';
import path from 'node:path';
import { matchRun, readRunFolder, updateLatest } from './lib.mjs';
import { resultsGetter, upload, uploadJson } from './s3.mjs';

const isMissing = (e) => e.code === 'ENOENT' || /\(404\)|Not Found|does not exist/i.test(e.message);

/** latest.json; empty where there is none yet. Any other failure is an error, since it would hide earlier results. */
async function readLatest(source, get = resultsGetter(source)) {
  try {
    return await get('latest.json');
  } catch (e) {
    if (isMissing(e)) return {};
    throw new Error(`latest.json could not be read: ${e.message.split('\n')[0]}`);
  }
}

/** The entries of a suite's newest run, each naming the run it was made in. */
export async function readLatestRun(source, suite) {
  const get = resultsGetter(source);
  const run = (await readLatest(source, get)).suites?.[suite];
  if (!run) return [];
  const meta = await get(`${run}/run.json`);
  const file = meta.reports?.find((r) => r.suite === suite)?.file;
  if (!file) return [];
  const from = { run, date: meta.date ?? null, commit: meta.commit ?? null, dirty: meta.dirty ?? null };
  return (await get(`${run}/${file}`)).tests.map((t) => ({ ...t, from: t.from ?? from }));
}

/** Checks a run names only requirements the pages hold, and publishes it. Gives where it was put. */
export async function publishRun({ dir, source, features }) {
  const run = readRunFolder(dir);
  if (!run.reports.length) throw new Error(`no test report under ${dir}`);
  const { errors } = matchRun(features, run.tests, run.meta);
  if (errors.length) throw new Error(`not published: ${errors.join('; ')}`);
  const meta = { ...run.meta, run: run.meta.run ?? path.basename(path.resolve(dir)), reports: run.reports.map(({ suite, file }) => ({ suite, file })) };
  if (!/^[A-Za-z0-9._-]+$/.test(meta.run) || /^\.+$/.test(meta.run)) throw new Error(`not published: "${meta.run}" is no run's name`);
  fs.writeFileSync(path.join(dir, 'run.json'), `${JSON.stringify(meta, null, 2)}\n`);
  if (source.dir) {
    const to = path.join(source.dir, meta.run);
    if (fs.existsSync(to)) throw new Error(`not published: ${to} is there already, and a published run is never overwritten`);
    fs.cpSync(dir, to, { recursive: true });
    const file = path.join(source.dir, 'latest.json');
    fs.writeFileSync(`${file}.new`, `${JSON.stringify(updateLatest(await readLatest(source), meta), null, 2)}\n`);
    fs.renameSync(`${file}.new`, file);
    return to;
  }
  if (!source.s3) throw new Error('nowhere to publish: name a folder or an S3 prefix (results in proofbook.config.json, or validation/source.json)');
  const latest = await readLatest(source);
  upload(dir, `${source.s3}${meta.run}/`, source.profile, { recursive: true });
  uploadJson(updateLatest(latest, meta), `${source.s3}latest.json`, source.profile);
  return `${source.s3}${meta.run}/`;
}
