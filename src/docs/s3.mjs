// Where test results are read from, and reading and writing them on S3 through the aws CLI. Nothing here keeps a
// result in this repository.

import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** proofbook.config.json, in this folder or the nearest one above it; null where there is none. */
function nearestConfig(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'proofbook.config.json');
    if (fs.existsSync(file)) return { dir, ...JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) };
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * The results source, an S3 prefix or a folder. In this order: the environment (PROOFBOOK_RESULTS_S3,
 * PROOFBOOK_RESULTS_DIR, PROOFBOOK_AWS_PROFILE), `results` in proofbook.config.json, validation/source.json beside the
 * pages, and .results/ beside proofbook.config.json. `root` is the pages' folder, `home` the product's repository.
 */
export function resultsSource(root, env = process.env, home = root) {
  const file = path.join(root, 'validation', 'source.json');
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  // A site that gives its names another prefix names its variables by it too: KIT_RESULTS_DIR.
  const site = path.join(root, 'site.config.json');
  const prefix = fs.existsSync(site) ? JSON.parse(fs.readFileSync(site, 'utf8').replace(/^\uFEFF/, '')).prefix : null;
  const of = (name) => env[`PROOFBOOK_${name}`] ?? (prefix ? env[`${prefix.toUpperCase()}_${name}`] : undefined);
  const product = nearestConfig(home);
  const named = product?.results ?? null;
  const namedS3 = named && String(named).startsWith('s3://') ? named : null;
  const s3 = of('RESULTS_S3') ?? (named ? namedS3 : config.s3 ?? null);
  // A local folder: the environment's, or one named where no S3 prefix is.
  const folder = named && !namedS3 ? path.resolve(product.dir, named) : config.dir ? path.resolve(root, config.dir) : product ? path.join(product.dir, '.results') : null;
  return {
    s3: s3 && !s3.endsWith('/') ? `${s3}/` : s3,
    profile: of('AWS_PROFILE') ?? config.profile ?? null,
    dir: of('RESULTS_DIR') ?? (s3 ? null : folder),
    marketing: config.marketing ?? null,
  };
}

/** A path under the results root that is safe to read: no escaping it, nothing but plain file names. */
export function safeResultsPath(p) {
  const clean = String(p).replace(/^\/+/, '');
  if (!/^[A-Za-z0-9._\-/]+$/.test(clean)) return null;
  if (clean.split('/').some((part) => part === '' || part === '.' || part === '..')) return null;
  return clean;
}

/**
 * A picture of a run that is safe to read: a .png under the run's own artifacts folder (`<run>/artifacts/...`), as a
 * proof tool writes it. Anything else, a picture at the root or out of a run's artifacts, is null.
 */
export function safePicturePath(p) {
  const clean = safeResultsPath(p);
  if (!clean || !clean.endsWith('.png')) return null;
  const parts = clean.split('/');
  return parts.length >= 4 && parts[1] === 'artifacts' ? clean : null;
}

const profileArgs = (profile) => (profile ? ['--profile', profile] : []);

/** A getter of raw bytes: each path read, as a Buffer, from the local folder or from S3. Nothing is parsed. */
export function resultsBytesGetter(source, exec = run) {
  return async (p) => {
    const rel = safeResultsPath(p);
    if (!rel) throw new Error(`not a results path: ${p}`);
    if (source.dir) return fs.readFileSync(path.join(source.dir, rel));
    if (!source.s3) throw new Error('no results source: validation/source.json names none');
    const { stdout } = await exec('aws', ['s3', 'cp', `${source.s3}${rel}`, '-', '--only-show-errors', ...profileArgs(source.profile)], { maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' });
    return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  };
}

/** A getter for loadLatest: each path read from the local folder, or from S3, as JSON. */
export function resultsGetter(source, exec = run) {
  const bytes = resultsBytesGetter(source, exec);
  return async (p) => JSON.parse((await bytes(p)).toString('utf8').replace(/^﻿/, ''));
}

/** Uploads a folder, a file, or JSON text to S3. */
export function upload(from, to, profile, { recursive = false } = {}) {
  execFileSync('aws', ['s3', 'cp', from, to, '--only-show-errors', ...(recursive ? ['--recursive'] : []), ...profileArgs(profile)], { stdio: 'inherit' });
}

export function uploadJson(json, to, profile) {
  execFileSync('aws', ['s3', 'cp', '-', to, '--only-show-errors', '--content-type', 'application/json', ...profileArgs(profile)], {
    input: `${JSON.stringify(json, null, 2)}\n`, stdio: ['pipe', 'inherit', 'inherit'],
  });
}

/** Downloads an S3 prefix into a folder. */
export function download(from, to, profile) {
  execFileSync('aws', ['s3', 'cp', from, to, '--recursive', '--only-show-errors', ...profileArgs(profile)], { stdio: 'inherit' });
}
