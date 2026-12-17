// proofbook.config.json, in the repository whose product is proved: where its pages are, where results go, and which
// extensions serve each product.
//
//   {
//     "pages": "design",                      a folder of pages, or a requirements.json: a file or an address
//     "results": ".results",                  optional: validation/source.json beside the pages names it otherwise
//     "products": {
//       "shoplist": {
//         "version": "VERSION",               the file that holds the product's version
//         "extensions": [{ "module": "proof/extension.mjs" }],
//         "known": "proof/known.json"         requests whose answer is known, for `proofbook conformance`
//       }
//     }
//   }

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadRepo, readSiteConfig, requirementsIndex } from '../docs/lib.mjs';
import { resultsSource } from '../docs/s3.mjs';

export const CONFIG_FILE = 'proofbook.config.json';
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));

/** The nearest folder, from here up, that holds a proofbook.config.json. */
export function findRoot(from = process.cwd()) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, CONFIG_FILE))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

export function readConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) throw new Error(`no ${CONFIG_FILE} in ${root}: \`proofbook init\` writes one`);
  const config = readJson(file);
  const unknown = Object.keys(config).filter((k) => !['$schema', 'pages', 'results', 'products'].includes(k));
  if (unknown.length) throw new Error(`${CONFIG_FILE}: unknown ${unknown.join(', ')}`);
  for (const [id, p] of Object.entries(config.products ?? {})) {
    const odd = Object.keys(p).filter((k) => !['version', 'extensions', 'known'].includes(k));
    if (odd.length) throw new Error(`${CONFIG_FILE}: ${id}: unknown ${odd.join(', ')}`);
    if (!Array.isArray(p.extensions) || !p.extensions.length) throw new Error(`${CONFIG_FILE}: ${id} names its extensions, a list`);
    for (const e of p.extensions) if (!e.module === !Array.isArray(e.command)) throw new Error(`${CONFIG_FILE}: ${id}: an extension has a module, or a command written as a list`);
  }
  return { root, pages: '.', products: {}, ...config };
}

/** The pages' requirements and requests: read from the pages, or from the requirements.json a site serves. */
export async function readPages(config) {
  const { pages, root } = config;
  let index;
  let pagesRoot = null;
  if (/^https?:\/\//.test(pages)) {
    const r = await fetch(pages);
    if (!r.ok) throw new Error(`${pages} answered ${r.status}`);
    index = await r.json();
  } else if (pages.endsWith('.json')) {
    index = readJson(path.resolve(root, pages));
  } else {
    pagesRoot = path.resolve(root, pages);
    if (!fs.existsSync(pagesRoot)) throw new Error(`no pages at ${pagesRoot} (${CONFIG_FILE}, pages)`);
    index = requirementsIndex(loadRepo(pagesRoot, readSiteConfig(pagesRoot)));
  }
  const source = resultsSource(pagesRoot ?? root, process.env, root);
  return { index, source, screens: index.screens ?? {}, looks: index.looks ?? {} };
}

/** Every request the pages make, as prove takes them: each with its page and whether it asks for a picture or a run. */
export const requestsOf = (index) => index.features.flatMap((f) => [
  ...(f.proof ?? []).map((p) => ({ ...p, page: f.path, part: 'proof' })),
  ...(f.play ?? []).map((p) => ({ ...p, page: f.path, part: 'play' })),
]);

const git = (root, ...args) => {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
};

/** The build a run proves: its product's version, the commit, and whether anything was not committed. */
export function buildOf(config, product) {
  const { root } = config;
  const file = config.products[product]?.version;
  if (file && !fs.existsSync(path.resolve(root, file))) throw new Error(`${product}: no version file ${file}`);
  const status = git(root, 'status', '--porcelain', '--', '.', ':(exclude).results');
  return {
    version: file ? fs.readFileSync(path.resolve(root, file), 'utf8').trim() : null,
    commit: git(root, 'rev-parse', 'HEAD'),
    dirty: status === null ? null : status !== '',
  };
}

/** A hash of the files a subject is made from, so a later run knows that it changed. The core reads them itself. */
export function hashSources(root, sources = []) {
  if (!sources.length) return null;
  const hash = crypto.createHash('sha256');
  const add = (rel) => {
    const full = path.resolve(root, rel);
    if (!fs.existsSync(full)) throw new Error(`source ${rel} is not there`);
    if (fs.statSync(full).isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) if (!['node_modules', '__pycache__', '.git', '.DS_Store'].includes(name)) add(path.posix.join(rel, name));
      return;
    }
    hash.update(rel).update('\0').update(fs.readFileSync(full)).update('\0');
  };
  [...sources].sort().forEach(add);
  return hash.digest('hex').slice(0, 16);
}
