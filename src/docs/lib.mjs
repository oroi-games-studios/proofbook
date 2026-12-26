// The one reader of a repository's pages. The CLI (check, index, status, tokens, new, metrics, tests) and the site's
// markdown plugin both go through it, so a page is read the same way everywhere.
//
// The pages with requirements, where <products> is the studio's word for what it makes (site.config.json, product.dir:
// products, applications):
//   capabilities/<slug>.md                      a capability: what a person does, whichever product they do it in
//   <products>/<product>/README.md              a product: what it is and who uses it (an overview, no requirements)
//   <products>/<product>/[<part>/]<slug>.md     a feature: one thing a product (or a part of one) does
//   <products>/<product>/modules/<Module>.md    a module: one of the product's code modules, and the contract it keeps
//   strategy/<area>/README.md                   an area of the marketing strategy
//   strategy/<area>/<slug>.md                   a strategy page: one thing the marketing must achieve, and how
// and, where the studio names audiences, <audience>/README.md: an audience, and who is in it.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { readReport, suiteOfReport } from './match.mjs';
import { assignTests, isProgramDir, moduleLayers, rowNamesTest, testKindsOf, testPagePath } from './tests.mjs';

// ---------- the studio's configuration ----------
//
// What is one studio's and not the tooling's is read from site.config.json at the repository's root, so the tooling
// names no studio: its site's title, its word for what it makes and where those pages lie, the groups they are listed
// in, the ways a requirement is checked, the audiences it serves, where its code and tests are read from.
/**
 * The tool's own name, unless site.config.json gives another `prefix`: the prefix of the site's CSS classes and custom properties, of the
 * results environment variables (PROOFBOOK_RESULTS_DIR) and of the formats it reads and writes (proofbook-test-report/v1).
 */
export const KIT_NAME = 'proofbook';

const CONFIG_DEFAULTS = {
  // What the formats, the site's classes and its custom properties start with, for pages that already use another name.
  prefix: KIT_NAME,
  title: 'Products',
  description: 'Every product, its features, and how each requirement is checked.',
  monorepo: '',
  // The studio's word for what it makes, the folder its pages lie in, and the kind a feature page names.
  product: { dir: 'products', one: 'product', many: 'products', title: 'Products', featureKind: 'feature' },
  groups: { products: 'Products', tools: 'Tools' },
  // A line the products overview writes under a group's heading, where the title alone does not say what it holds.
  groupNotes: {},
  sold: ['products'],
  // The group of a product whose overview names none; null when every product names one.
  defaultGroup: null,
  ways: ['unit test', 'autoplay', 'playtest', 'picture', 'customer', 'review', 'metric'],
  // How it is validated closes a page, after Decisions; false puts it before Decisions.
  validationLast: true,
  // A kind's section headings where they are not the kit's: { feature: { who: 'Consumers' } }.
  sectionLabels: {},
  // An assumption names the issue that asks for the decision: (should · assumption #123).
  assumptionNeedsIssue: false,
  // A feature carries the version of its product it last changed in.
  featureVersions: true,
  // The audiences every person and every capability belongs to, in the order the site shows them; none when empty.
  audiences: [],
  // The folders and files the site renders; null for the kit's own list.
  siteRoots: null,
  // The sidebar's home link, and the sections after the products and the strategy: [{ label, dir, collapsed }].
  sidebar: { home: 'Home', sections: [] },
  studioWideAreas: [],
  marketingAreas: {},
  // Each product has a brand page of its own, brand/<product>.md, which its overview links.
  brandPerProduct: true,
  proofTool: 'lookbook',
  playTool: 'proving-ground',
  // Modules: where a module's README is ({module} is its name), and what the map calls a module outside the product.
  modules: { readme: '', outside: 'Outside the product' },
  // The tests the code repository holds: the reader that writes validation/tests.json, and the kinds of test page.
  tests: null,
  // Diagrams' colours, as names of brand/tokens.json colours, and the stylesheet the site's fonts come from.
  mermaid: {},
  fonts: '',
  // The person and the module a new page names as its consumer until it is written up.
  newPage: { consumer: 'player', moduleConsumer: 'game' },
};
const NESTED = ['product', 'sidebar', 'modules', 'newPage'];

/** A studio's own configuration (what its site.config.json holds) over the defaults. */
export function siteConfigOf(own = {}) {
  const config = { ...CONFIG_DEFAULTS, ...own };
  for (const key of NESTED) config[key] = { ...CONFIG_DEFAULTS[key], ...(own[key] ?? {}) };
  return config;
}

/**
 * Writes a page's text, keeping the line endings the file already has: a checkout that turns LF into CRLF sees no
 * change where there is none. True when the file changed.
 */
export function writeKeepingEndings(file, text) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const out = before?.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
  if (out === before) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
  return true;
}

/** The site's configuration: site.config.json of a repository, over the defaults. */
export function readSiteConfig(root) {
  const file = path.join(root, 'site.config.json');
  return siteConfigOf(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) : {});
}

const KIND_LABELS = {
  capability: { who: 'Who uses it', how: 'How it works' },
  feature: { who: 'Who uses it', how: 'How it works' },
  module: { who: 'Consumers', how: 'What it provides' },
  strategy: { who: 'Audience', how: 'Approach' },
};

const derived = new WeakMap();
/**
 * What the tooling works out from a configuration: the kinds of page and their sections, the site's folders, the
 * groups, the audiences and the kinds of test page. Worked out once per configuration.
 */
export function settingsOf(config) {
  if (derived.has(config)) return derived.get(config);
  const P = config.product;
  const KINDS = Object.fromEntries(Object.entries(KIND_LABELS).map(([kind, labels]) => [kind, { ...labels, ...(config.sectionLabels?.[kind] ?? {}) }]));
  const tail = config.validationLast ? ['Decisions', 'How it is validated'] : ['How it is validated', 'Decisions'];
  const SECTIONS = Object.fromEntries(Object.entries(KINDS).map(([kind, { who, how }]) => [kind, ['Goal', who, how, 'Requirements', 'Not part of it', ...tail]]));
  const AUDIENCES = config.audiences ?? [];
  const SITE_ROOTS = config.siteRoots
    ?? ['README.md', 'structure.md', 'glossary.md', ...AUDIENCES, 'people', 'capabilities', P.dir, 'strategy', 'ai', 'validation', 'brand'];
  const TEST_KINDS = testKindsOf(config);
  const s = {
    config,
    P,
    KINDS,
    SECTIONS,
    SITE_ROOTS,
    AUDIENCES,
    GROUP_TITLES: config.groups,
    GROUPS: Object.keys(config.groups),
    SOLD_GROUPS: config.sold,
    WAYS: config.ways,
    TEST_KINDS,
    TEST_PAGE_FILES: Object.values(TEST_KINDS).map((k) => k.file),
    strategy: SITE_ROOTS.includes('strategy'),
    // The kind a page names in its front matter: a feature is named as the studio names it (feature, application).
    written: (kind) => (kind === 'feature' ? P.featureKind : kind),
    groupOf: (product) => product.data.group ?? config.defaultGroup,
    prefix: config.prefix,
  };
  derived.set(config, s);
  return s;
}

/**
 * The folder the pages lie in: PROOFBOOK_ROOT, or the folder the tool is run in. A repository that keeps its pages in a
 * folder of their own names it in proofbook.config.json (`pages`), which the command line reads.
 */
function pagesRoot() {
  if (process.env.PROOFBOOK_ROOT) return path.resolve(process.env.PROOFBOOK_ROOT);
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'proofbook.config.json');
    if (fs.existsSync(file)) {
      const pages = JSON.parse(fs.readFileSync(file, 'utf8')).pages ?? '.';
      return /^https?:|\.json$/.test(pages) ? process.cwd() : path.resolve(dir, pages);
    }
    if (path.dirname(dir) === dir) return process.cwd();
  }
}
export const REPO_ROOT = pagesRoot();
export const SITE_CONFIG = readSiteConfig(REPO_ROOT);
const SITE = settingsOf(SITE_CONFIG);

// This repository's own settings, for the site and the CLI. The checks and the generated blocks read a repository's
// settings from the repository they are given, so the tooling serves any studio's pages, and its tests make their own.
export const WAYS = SITE.WAYS;
export const KINDS = SITE.KINDS;
export const SECTIONS = SITE.SECTIONS;
export const GROUP_TITLES = SITE.GROUP_TITLES;
export const SOLD_GROUPS = SITE.SOLD_GROUPS;
export const GROUPS = SITE.GROUPS;
export const SITE_ROOTS = SITE.SITE_ROOTS;
export const AUDIENCES = SITE.AUDIENCES;
export const STUDIO_WIDE_AREAS = SITE_CONFIG.studioWideAreas;
export const PROOF_TOOL = SITE_CONFIG.proofTool;
export const PLAY_TOOL = SITE_CONFIG.playTool;
// Where the code and the marketing live: links into the monorepo go to GitHub.
export const MONOREPO_URL = SITE_CONFIG.monorepo;
/** The tests the code repository holds, written by `proofbook tests`. */
export const TESTS_JSON = 'validation/tests.json';

export const PRIORITIES = ['must', 'should', 'could'];
export const SOURCES = ['owner', 'spec', 'code', 'research', 'decision', 'assumption'];
// The aspects a game's features are sorted by, in the order a game's overview and the sidebar list them. A product
// opts in with `layout: game` on its overview; then every feature of it, its parts' included, names one.
export const ASPECT_TITLES = {
  mechanics: 'Mechanics', content: 'Content and progression', presentation: 'Look and sound', interface: 'Interface', platforms: 'Platforms and store',
};
export const ASPECTS = Object.keys(ASPECT_TITLES);
export const LAYOUTS = ['game'];

/**
 * How a product's (or a part's) features are grouped: a game by the five aspects; any other product by the sections
 * its overview names (`sections:`, an id-to-title map; a part may name its own), each feature naming one (`section:`).
 * Null when the features are not grouped.
 */
export function groupingOf(product, part) {
  if (product?.data.layout === 'game') return { field: 'aspect', titles: ASPECT_TITLES };
  const sections = part?.data.sections ?? product?.data.sections;
  if (sections && typeof sections === 'object' && !Array.isArray(sections)) return { field: 'section', titles: sections };
  return null;
}
export const STATES = ['pass', 'fail', 'not run', 'no check'];
// Lookbook: a page asks for a picture of its product (front matter `proof:`), which Lookbook makes.
// The kinds of artifact a request may ask for, the kinds of subject it may name, and the tool, whose overview lists
// every request. A product names the screens it supports on its own overview (`screens:`).
export const PROOF_KINDS = ['still', 'turntable', 'video', 'walkthrough'];
export const SUBJECT_KINDS = ['asset', 'level', 'screen', 'scene', 'flow', 'message', 'media'];
const PROOF_ID = /^([A-Z][A-Z0-9]*)-P(\d+)$/;
// Proving ground: a page asks for a run of its product (front matter `play:`) that shows a statement holds when the
// product is played or used. What a run must end in, how it is driven, and the tool whose overview lists every request.
export const PLAY_OUTCOMES = ['win', 'lose', 'complete', 'reach', 'survive', 'impossible'];
export const PLAY_DRIVERS = ['replay', 'script', 'solver', 'random', 'agent', 'ai'];
// The fields a request may hold. An unknown one is an error, so a misspelt field never silently asks for nothing.
export const PROOF_FIELDS = ['id', 'product', 'subject', 'show', 'kind', 'settings', 'text', 'notText', 'allow', 'script', 'at', 'sound', 'audience', 'placement', 'critique'];
export const PLAY_FIELDS = ['id', 'product', 'subject', 'show', 'outcome', 'driver', 'settings', 'expect', 'walk', 'compare'];
// The part of the format a page may already use and this version of `prove` cannot make. A request that uses it is
// warned about by `check` and failed by `prove`, with the reason. It never passes.
export const NOT_MADE_YET = {
  proofKinds: ['turntable', 'video', 'walkthrough'],
  proofFields: ['script', 'at', 'sound', 'audience', 'placement', 'critique'],
  subjectKinds: ['message', 'media'],
  drivers: ['agent', 'ai'],
  playFields: ['walk', 'compare'],
  expect: ['timing', 'rate', 'median', 'mean', 'measure', 'lost'],
  settings: ['seeds'],
};
/** What a request asks for that this version of `prove` cannot make, in words; empty when it can make all of it. */
export function notMadeYet(request) {
  const isProof = request.kind !== undefined;
  const found = [];
  const add = (label, names) => names.forEach((n) => found.push(`${label} ${n}`));
  add('subject kind', NOT_MADE_YET.subjectKinds.filter((k) => request.subject.startsWith(`${k}:`)));
  add('setting', NOT_MADE_YET.settings.filter((k) => request.settings?.[k] !== undefined));
  if (isProof) {
    add('kind', NOT_MADE_YET.proofKinds.filter((k) => k === request.kind));
    add('field', NOT_MADE_YET.proofFields.filter((k) => request[k] !== undefined));
  } else {
    add('driver', NOT_MADE_YET.drivers.filter((k) => k === request.driver));
    add('field', NOT_MADE_YET.playFields.filter((k) => request[k] !== undefined));
    add('expect', NOT_MADE_YET.expect.filter((k) => request.expect?.[k] !== undefined));
    for (const [name, rule] of Object.entries(request.expect?.events ?? {})) if (rule?.perSecond !== undefined) found.push(`expect events.${name}.perSecond`);
  }
  return found;
}
const PLAY_ID = /^([A-Z][A-Z0-9]*)-A(\d+)$/;
const SUBJECT = new RegExp(`^(${SUBJECT_KINDS.join('|')}):\\S.*$`);

const REQUIREMENT = /^- \*\*([A-Z][A-Z0-9]*)-([A-Z])(\d+)\*\* \(([^)]*)\) (.+)$/;
const KEY = /^[A-Z][A-Z0-9]{1,7}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// A module is named as the code names it: ScoreBoard.
export const MODULE = /^[A-Z][A-Za-z0-9]+$/;
// A metric check: an optional area, the channel and metric as analytics.json names them, a comparison and a number.
// "Steam / Wishlists >= 7000", "maze: Steam / Wishlists >= 7000".
export const METRIC = /^(?:([a-z0-9-]+):\s*)?(.+?)\s*\/\s*(.+?)\s*(>=|<=|>|<|=)\s*(-?[\d.]+)\s*$/;

// ---------- paths ----------

export const toPosix = (p) => p.split(path.sep).join('/');
const isReadme = (p) => /(^|\/)readme\.md$/i.test(p);
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The site route of a page, from its path in the repository: products/README.md -> /products/. */
export function routeForPath(relPath) {
  let id = toPosix(relPath).replace(/\.md$/i, '');
  id = id.replace(/(^|\/)readme$/i, '');
  id = id.toLowerCase();
  return id === '' ? '/' : `/${id}/`;
}

/** The content id the site's loader gives a page; Starlight turns `x/index` into the route `/x/`. */
export function contentIdForPath(relPath) {
  let id = toPosix(relPath).replace(/\.md$/i, '').toLowerCase();
  id = id.replace(/(^|\/)readme$/, (_, slash) => `${slash}index`);
  return id;
}

/**
 * What a page is, from where it lies: a capability, a feature (of a product or a part of one), a module, a strategy
 * page, or none. A page's generated test pages are none.
 */
export function featureKindOfPath(relPath, config = SITE_CONFIG) {
  const s = settingsOf(config);
  const p = toPosix(relPath);
  if (isReadme(p) || s.TEST_PAGE_FILES.includes(path.posix.basename(p))) return null;
  const D = escapeRegExp(s.P.dir);
  if (/^capabilities\/[^/]+\.md$/.test(p)) return 'capability';
  if (new RegExp(`^${D}/[^/]+/[^/]+\\.md$`).test(p)) return 'feature';
  if (new RegExp(`^${D}/[^/]+/modules/[^/]+\\.md$`).test(p)) return 'module';
  if (new RegExp(`^${D}/[^/]+/[^/]+/[^/]+\\.md$`).test(p)) return 'feature';
  if (/^strategy\/[^/]+\/[^/]+\.md$/.test(p)) return 'strategy';
  return null;
}

/** The part of a product a page lies in: <products>/<product>/<part>/<slug>.md, never the modules folder. */
export function partOfPath(relPath, config = SITE_CONFIG) {
  const D = escapeRegExp(settingsOf(config).P.dir);
  const part = new RegExp(`^${D}/[^/]+/([^/]+)/[^/]+\\.md$`).exec(toPosix(relPath))?.[1] ?? null;
  return part === 'modules' ? null : part;
}

export function listSitePages(root, config = readSiteConfig(root)) {
  const pages = [];
  for (const entry of settingsOf(config).SITE_ROOTS) {
    const full = path.join(root, entry);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isFile()) {
      pages.push(entry);
      continue;
    }
    for (const file of fs.readdirSync(full, { recursive: true })) {
      if (String(file).toLowerCase().endsWith('.md')) pages.push(toPosix(path.join(entry, String(file))));
    }
  }
  return pages.sort();
}

// ---------- reading a page ----------

export function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { data: {}, body: text, offset: 0 };
  const offset = match[0].split('\n').length - 1;
  const body = text.slice(match[0].length);
  try {
    return { data: YAML.parse(match[1]) ?? {}, body, offset };
  } catch (e) {
    return { data: {}, body, offset, yamlError: e.message.split('\n')[0] };
  }
}

/** Splits a body into its `## ` sections, keeping each line's number in the file. */
function splitSections(body, offset) {
  const sections = [];
  let current = null;
  let inFence = false;
  body.split(/\r?\n/).forEach((line, i) => {
    if (/^```/.test(line)) inFence = !inFence;
    const heading = !inFence && /^## (.+?)\s*$/.exec(line);
    if (heading) {
      current = { name: heading[1], line: i + 1 + offset, lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push({ text: line, line: i + 1 + offset });
    }
  });
  return sections;
}

export function parseRequirementLine(text) {
  const m = REQUIREMENT.exec(text.trim());
  if (!m) return null;
  const [, key, letter, number, meta, statement] = m;
  const [priority = '', sourcePart = ''] = meta.split('·').map((s) => s.trim());
  const sourceMatch = /^(\w+)(?:\s+#(\d+))?$/.exec(sourcePart);
  return {
    id: `${key}-${letter}${number}`,
    key,
    letter,
    priority,
    source: sourceMatch ? sourceMatch[1] : sourcePart,
    issue: sourceMatch && sourceMatch[2] ? Number(sourceMatch[2]) : null,
    text: statement.trim(),
  };
}

function tableRows(lines) {
  const rows = [];
  for (const { text, line } of lines) {
    if (!text.trim().startsWith('|')) continue;
    const cells = text.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push({ cells, line });
  }
  return rows.slice(1); // the header
}

export const checkName = (cell) => cell.replace(/^`|`$/g, '').trim();

/** The kind a page's front matter names, read as the tooling knows it: a feature as `feature`, whatever its word. */
function kindOfData(kind, s) {
  if (kind === s.P.featureKind) return 'feature';
  if (kind === 'feature') return null; // a studio with its own word for a feature does not also take "feature"
  return KIND_LABELS[kind] ? kind : null;
}

export function parseFeature(text, relPath, config = SITE_CONFIG) {
  const s = settingsOf(config);
  const rel = toPosix(relPath);
  const { data, body, offset, yamlError } = parseFrontmatter(text);
  const sections = splitSections(body, offset);
  const kind = kindOfData(data.kind, s);
  const requirements = [];
  const malformed = [];
  for (const { text: line, line: n } of sections.find((x) => x.name === 'Requirements')?.lines ?? []) {
    if (!line.startsWith('- ')) continue;
    const req = parseRequirementLine(line);
    if (req) requirements.push({ ...req, line: n });
    else malformed.push({ text: line, line: n });
  }
  const validation = [];
  for (const { cells, line } of tableRows(sections.find((x) => x.name === 'How it is validated')?.lines ?? [])) {
    const [reqCell = '', way = '', check = ''] = cells;
    validation.push({ reqs: reqCell.split(',').map((x) => x.trim()).filter(Boolean), way, check: checkName(check), line });
  }
  const D = escapeRegExp(s.P.dir);
  const product = new RegExp(`^${D}/([^/]+)/`).exec(rel)?.[1] ?? null;
  const module = new RegExp(`^${D}/[^/]+/modules/([^/]+)\\.md$`).exec(rel)?.[1] ?? null;
  const area = /^strategy\/([^/]+)\//.exec(rel)?.[1] ?? null;
  const part = partOfPath(rel, config);
  const proof = Array.isArray(data.proof) ? data.proof.map((p) => readProof(p, product)) : [];
  const play = Array.isArray(data.play) ? data.play.map((p) => readPlay(p, product)) : [];
  return { path: rel, data, yamlError, kind, product, part, module, area, sections, requirements, malformed, validation, proof, play };
}

const READ_FIELDS = ['id', 'product', 'subject', 'show', 'kind', 'outcome', 'driver', 'settings'];
/** The fields a request may leave out, passed on as the page writes them; and any field the format does not have. */
function extraFields(o, known) {
  const extra = Object.fromEntries(known.filter((k) => !READ_FIELDS.includes(k) && o[k] !== undefined).map((k) => [k, o[k]]));
  const unknown = Object.keys(o).filter((k) => !known.includes(k));
  return { ...extra, ...(unknown.length ? { unknownFields: unknown } : {}) };
}
const withFingerprint = (request) => ({ ...request, fingerprint: requestFingerprint(request) });

/** One proof request as a page writes it, with its product: its own, or the page's. */
function readProof(p, pageProduct) {
  const o = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  return withFingerprint({
    id: String(o.id ?? ''),
    product: o.product ?? pageProduct ?? null,
    subject: String(o.subject ?? ''),
    show: String(o.show ?? ''),
    kind: String(o.kind ?? ''),
    settings: o.settings && typeof o.settings === 'object' && !Array.isArray(o.settings) ? o.settings : {},
    ...extraFields(o, PROOF_FIELDS),
  });
}

/** One run request as a page writes it: what it plays, what the run must end in, and how it is driven. */
function readPlay(p, pageProduct) {
  const o = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  return withFingerprint({
    id: String(o.id ?? ''),
    product: o.product ?? pageProduct ?? null,
    subject: String(o.subject ?? ''),
    show: String(o.show ?? ''),
    outcome: String(o.outcome ?? ''),
    ...(o.driver !== undefined ? { driver: String(o.driver) } : {}),
    settings: o.settings && typeof o.settings === 'object' && !Array.isArray(o.settings) ? o.settings : {},
    ...extraFields(o, PLAY_FIELDS),
  });
}

/**
 * The screens a product supports, as its page writes them (`screens:`): each a name, a size in pixels and, for a game
 * whose interface scales, the interface scale in percent. A web app names its phone and desktop; a game its
 * resolutions and interface scales.
 */
export function readScreens(list) {
  const problems = [];
  const screens = [];
  if (!Array.isArray(list)) return { screens, problems: ['screens is a list of { name, size, scale }'] };
  const seen = new Set();
  for (const s of list) {
    const o = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
    const name = String(o.name ?? '');
    if (!SLUG.test(name)) problems.push(`screen "${name}": a name is kebab-case`);
    else if (seen.has(name)) problems.push(`screen "${name}" is named twice`);
    seen.add(name);
    const size = /^(\d{3,4})x(\d{3,4})$/.exec(String(o.size ?? ''));
    if (!size) problems.push(`screen "${name}": size reads <width>x<height> in pixels`);
    if (o.scale !== undefined && !(Number.isFinite(o.scale) && o.scale >= 50 && o.scale <= 300)) problems.push(`screen "${name}": scale is the interface scale in percent, 50 to 300`);
    screens.push({ name, width: size ? Number(size[1]) : null, height: size ? Number(size[2]) : null, scale: o.scale ?? 100, ...(o.safe !== undefined ? { safe: o.safe } : {}), ...(o.minText !== undefined ? { minText: o.minText } : {}) });
  }
  return { screens, problems };
}

/**
 * The fingerprint of a request: what it asks for, so an artifact made for an earlier wording is known as stale. The
 * tool writes it into each artifact's record, and compares it with the request it is asked again.
 */
export function requestFingerprint(p) {
  const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const what = sorted({
    product: p.product, subject: p.subject, show: p.show, kind: p.kind, outcome: p.outcome, driver: p.driver, settings: p.settings ?? {},
    // the fields a request may leave out; one without them keeps the fingerprint it had
    ...Object.fromEntries([...PROOF_FIELDS, ...PLAY_FIELDS].filter((k) => !READ_FIELDS.includes(k) && p[k] !== undefined).map((k) => [k, p[k]])),
  });
  return crypto.createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
}
/** A proof's fingerprint: the same as any request's. */
export const proofFingerprint = requestFingerprint;

const readFile = (file) => fs.readFileSync(file, 'utf8');
function readPage(root, rel, read = readFile) {
  return { path: rel, ...parseFrontmatter(read(path.join(root, rel))) };
}

const mdFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && !isReadme(f)).sort() : []);
export const subdirs = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort().filter((f) => fs.statSync(path.join(dir, f)).isDirectory()) : []);
const overviewWith = (read) => (root, rel, extra) => (fs.existsSync(path.join(root, rel)) ? { ...extra, ...readPage(root, rel, read) } : { ...extra, path: null, data: {} });

/**
 * Every page of a repository, read with the repository's own configuration (site.config.json). `read` gives a file's
 * text and `once` a page made from its text, for a caller that reads the pages again and again and keeps both for the
 * files that have not changed.
 */
export function loadRepo(root, config = readSiteConfig(root), { read = readFile, once = (file, text, make) => make(text) } = {}) {
  const overview = overviewWith(read);
  const s = settingsOf(config);
  const D = s.P.dir;
  const readFeature = (rel) => { const file = path.join(root, rel); return once(file, read(file), (text) => parseFeature(text, rel, config)); };
  const features = mdFiles(path.join(root, 'capabilities')).map((f) => readFeature(`capabilities/${f}`));
  const products = [];
  for (const name of subdirs(path.join(root, D))) {
    const dir = path.join(root, D, name);
    const product = overview(root, `${D}/${name}/README.md`, { id: name });
    // A part of the product: a folder of its own pages with a README, like a product's, inside it. The modules folder
    // holds modules, and a folder named as a page holds that page's generated test pages.
    product.parts = subdirs(dir).filter((sub) => sub !== 'modules' && !fs.existsSync(path.join(dir, `${sub}.md`))).map((sub) => {
      for (const f of mdFiles(path.join(dir, sub))) features.push(readFeature(`${D}/${name}/${sub}/${f}`));
      return overview(root, `${D}/${name}/${sub}/README.md`, { id: sub, product: name });
    });
    for (const f of mdFiles(dir)) features.push(readFeature(`${D}/${name}/${f}`));
    for (const f of mdFiles(path.join(dir, 'modules'))) features.push(readFeature(`${D}/${name}/modules/${f}`));
    products.push(product);
  }
  const areas = subdirs(path.join(root, 'strategy')).map((name) => {
    for (const f of mdFiles(path.join(root, 'strategy', name))) features.push(readFeature(`strategy/${name}/${f}`));
    return overview(root, `strategy/${name}/README.md`, { id: name });
  });
  const people = mdFiles(path.join(root, 'people')).map((f) => ({ id: f.replace(/\.md$/, ''), ...readPage(root, `people/${f}`, read) }));
  const parts = products.flatMap((p) => p.parts);
  const audiences = s.AUDIENCES.map((id) => overview(root, `${id}/README.md`, { id }));
  const testsFile = path.join(root, TESTS_JSON);
  const tests = fs.existsSync(testsFile) ? JSON.parse(fs.readFileSync(testsFile, 'utf8')) : null;
  return { root, config, features: features.sort((a, b) => a.path.localeCompare(b.path)), products, parts, areas, people, audiences, tests };
}

/** A repository's settings: its own configuration's, or this repository's for a repository made by hand. */
const settingsOfRepo = (repo) => settingsOf(repo.config ?? SITE_CONFIG);

/**
 * The ids a page may name as its consumers (its audience, on a strategy page): a capability's and a strategy page's
 * are people; a feature's are people, products or parts of a product (named by their folders); a module's are those or
 * modules (named as the code names them; one with no page yet is a warning, see checkRepo).
 */
export function consumerIds(repo, kind) {
  const people = repo.people.map((p) => p.id);
  if (kind !== 'feature' && kind !== 'module') return new Set(people);
  const ids = [...people, ...repo.products.map((a) => a.id), ...(repo.parts ?? []).map((p) => p.id)];
  if (kind === 'module') ids.push(...repo.features.filter((f) => f.kind === 'module').map((f) => f.module));
  return new Set(ids);
}

function whereOf(kind, P) {
  return {
    capability: 'a capability lives in capabilities/<slug>.md',
    feature: `a feature lives in ${P.dir}/<${P.one}>/<slug>.md, or ${P.dir}/<${P.one}>/<part>/<slug>.md`,
    module: `a module lives in ${P.dir}/<${P.one}>/modules/<Module>.md`,
    strategy: 'a strategy page lives in strategy/<area>/<slug>.md',
  }[kind];
}
function consumerKindOf(kind, P) {
  return {
    capability: 'a person in people/',
    feature: `a person, a ${P.one} or a part of one`,
    module: `a person, a ${P.one}, a part of one or a module`,
    strategy: 'a person in people/',
  }[kind];
}

// ---------- check ----------

/** A page's errors, and the warnings it is allowed: a page marked unchecked: true has musts still to be given a check. */
export function checkFeature(feature, repo) {
  const s = settingsOfRepo(repo);
  const P = s.P;
  const errors = [];
  const warnings = [];
  const err = (line, message) => errors.push({ path: feature.path, line, message });
  const warn = (line, message) => warnings.push({ path: feature.path, line, message });
  const { data } = feature;

  if (feature.yamlError) err(1, `front matter does not read: ${feature.yamlError}`);
  for (const field of ['title', 'description', 'key', 'kind']) if (!data[field]) err(1, `front matter has no ${field}`);
  if (!feature.kind) {
    const kinds = ['capability', 'feature', 'module', ...(s.strategy ? ['strategy'] : [])].map(s.written);
    err(1, `kind must be one of ${kinds.join(', ')}`);
    return { errors, warnings };
  }
  if (featureKindOfPath(feature.path, s.config) !== feature.kind) err(1, whereOf(feature.kind, P));
  if (feature.kind === 'module' && feature.module) {
    if (!MODULE.test(feature.module)) err(1, `module "${feature.module}" is named as the code names it: capitals and letters, like ScoreBoard`);
    if (data.title && data.title !== feature.module) err(1, `a module's title is its name, ${feature.module}`);
  }
  if (feature.product && !repo.products.find((a) => a.id === feature.product)?.path) err(1, `${P.one} ${feature.product} has no README.md`);
  if (feature.area && !repo.areas.find((a) => a.id === feature.area)?.path) err(1, `strategy area ${feature.area} has no README.md`);
  if (data.key && !KEY.test(data.key)) err(1, `key "${data.key}" must be 2-8 capitals or digits, starting with a capital`);

  const known = consumerIds(repo, feature.kind);
  if (!Array.isArray(data.consumers) || data.consumers.length === 0) err(1, 'front matter names no consumers');
  for (const c of data.consumers ?? []) {
    if (known.has(c)) continue;
    if (feature.kind === 'module' && MODULE.test(c)) continue; // a module with no page yet: checkRepo warns
    err(1, `unknown consumer "${c}" (${consumerKindOf(feature.kind, P)})`);
  }
  const productIds = new Set(repo.products.map((a) => a.id));
  for (const a of data[P.many] ?? []) if (!productIds.has(a)) err(1, `unknown ${P.one} "${a}" (see ${P.dir}/)`);
  const retired = new Set(data.retired ?? []);

  const names = feature.sections.map((x) => x.name);
  const expected = s.SECTIONS[feature.kind];
  if (names.join('|') !== expected.join('|')) {
    err(1, `sections must be, in order: ${expected.join(', ')} (found: ${names.join(', ') || 'none'})`);
  }
  for (const x of feature.sections) {
    if (!x.lines.some((l) => l.text.trim() !== '')) err(x.line, `section "${x.name}" is empty: write "None."`);
  }

  for (const m of feature.malformed) err(m.line, 'not a requirement line: - **KEY-R1** (must · source) Statement.');
  // A stub names a page that is to be written up: its place in the overview, its goal and its consumers, with no
  // requirement yet. Once it has one, it is a page like any other.
  if (data.stub !== undefined && data.stub !== true) err(1, 'stub is true, or left out');
  if (data.unchecked !== undefined && data.unchecked !== true) err(1, 'unchecked is true, or left out');
  if (data.stub && feature.requirements.length) err(1, 'a stub has no requirements: remove "stub: true" now it has them');
  if (!data.stub && feature.requirements.length === 0) err(1, 'no requirements (a page still to be written up is "stub: true")');
  const seen = new Set();
  for (const r of feature.requirements) {
    if (r.key !== data.key) err(r.line, `${r.id} does not carry the page's key ${data.key}`);
    if (r.letter !== 'R') err(r.line, `${r.id}: a requirement's id is KEY-R<n>`);
    if (seen.has(r.id)) err(r.line, `${r.id} is used twice`);
    if (retired.has(r.id)) err(r.line, `${r.id} is retired and never reused`);
    seen.add(r.id);
    if (!PRIORITIES.includes(r.priority)) err(r.line, `${r.id}: priority must be one of ${PRIORITIES.join(', ')}`);
    if (!SOURCES.includes(r.source)) err(r.line, `${r.id}: source must be one of ${SOURCES.join(', ')}`);
    if (s.config.assumptionNeedsIssue && r.source === 'assumption' && !r.issue) err(r.line, `${r.id}: an assumption names the issue that asks for the decision, e.g. (should · assumption #123)`);
  }

  const covered = new Set();
  for (const v of feature.validation) {
    if (!s.WAYS.includes(v.way)) err(v.line, `unknown way "${v.way}": one of ${s.WAYS.join(', ')}`);
    if (!v.check) err(v.line, 'the check is empty');
    if (v.way === 'metric' && v.check && !METRIC.test(v.check)) err(v.line, `a metric check reads "Channel / Metric >= number", optionally after "<area>: " (found "${v.check}")`);
    for (const id of v.reqs) {
      if (id === 'all') feature.requirements.forEach((r) => covered.add(r.id));
      else if (!seen.has(id)) err(v.line, `validates ${id}, which this page does not have`);
      else covered.add(id);
    }
  }
  // Proof requests: each has an id of the page's key, a subject, what it shows and a kind; a picture row names it.
  if (data.proof !== undefined && !Array.isArray(data.proof)) err(1, 'proof is a list of requests');
  const proofIds = new Set();
  for (const p of feature.proof) {
    const id = p.id || '(no id)';
    const m = PROOF_ID.exec(p.id);
    if (!m) err(1, `proof ${id}: an id is KEY-P<n>`);
    else if (m[1] !== data.key) err(1, `proof ${id} does not carry the page's key ${data.key}`);
    if (proofIds.has(p.id)) err(1, `proof ${id} is used twice`);
    if (retired.has(p.id)) err(1, `proof ${id} is retired and never reused`);
    proofIds.add(p.id);
    if (!PROOF_KINDS.includes(p.kind)) err(1, `proof ${id}: kind is one of ${PROOF_KINDS.join(', ')}`);
    if (!SUBJECT.test(p.subject)) err(1, `proof ${id}: subject reads "<kind>:<name>", the kind one of ${SUBJECT_KINDS.join(', ')}`);
    if (!p.show.trim()) err(1, `proof ${id}: say what it shows (show:)`);
    if (p.unknownFields) err(1, `proof ${id}: unknown field ${p.unknownFields.join(', ')} (known: ${PROOF_FIELDS.join(', ')})`);
    for (const x of notMadeYet(p)) warn(1, `proof ${id}: this version of prove cannot make ${x}, so it fails until it can`);
    if (!p.product) err(1, `proof ${id}: name its ${P.one} (product:), since the page is no ${P.one}'s`);
    else if (!productIds.has(p.product)) err(1, `proof ${id}: unknown ${P.one} "${p.product}" (see ${P.dir}/)`);
  }
  const cited = new Set();
  for (const v of feature.validation) {
    if (!PROOF_ID.test(v.check)) continue;
    if (v.way !== 'picture') err(v.line, `${v.check} is a proof: its way is picture`);
    else if (!proofIds.has(v.check)) err(v.line, `picture ${v.check} names no proof this page asks for`);
    cited.add(v.check);
  }
  for (const id of proofIds) if (PROOF_ID.test(id) && !cited.has(id)) warn(1, `proof ${id} is asked for, and no picture row checks with it`);

  // Run requests: each has an id of the page's key, a subject (a name, or a kind's every subject with *), what it shows
  // and the outcome it must end in; an autoplay row names it.
  if (data.play !== undefined && !Array.isArray(data.play)) err(1, 'play is a list of requests');
  const playIds = new Set();
  for (const p of feature.play) {
    const id = p.id || '(no id)';
    const m = PLAY_ID.exec(p.id);
    if (!m) err(1, `run ${id}: an id is KEY-A<n>`);
    else if (m[1] !== data.key) err(1, `run ${id} does not carry the page's key ${data.key}`);
    if (playIds.has(p.id)) err(1, `run ${id} is used twice`);
    if (retired.has(p.id)) err(1, `run ${id} is retired and never reused`);
    playIds.add(p.id);
    if (!SUBJECT.test(p.subject)) err(1, `run ${id}: subject reads "<kind>:<name>" or "<kind>:*", the kind one of ${SUBJECT_KINDS.join(', ')}`);
    if (!p.show.trim()) err(1, `run ${id}: say what it plays and what must hold (show:)`);
    if (!PLAY_OUTCOMES.includes(p.outcome) && !(p.outcome === '' && (p.expect?.rate || p.expect?.median || p.expect?.mean))) err(1, `run ${id}: outcome is one of ${PLAY_OUTCOMES.join(', ')}`);
    if (p.driver !== undefined && !PLAY_DRIVERS.includes(p.driver)) err(1, `run ${id}: driver is one of ${PLAY_DRIVERS.join(', ')}, or left to the ${P.one}`);
    if (p.outcome === 'reach' && !p.settings.state) err(1, `run ${id}: an outcome of reach names the state (settings: { state: … })`);
    if (p.unknownFields) err(1, `run ${id}: unknown field ${p.unknownFields.join(', ')} (known: ${PLAY_FIELDS.join(', ')})`);
    for (const x of notMadeYet(p)) warn(1, `run ${id}: this version of prove cannot make ${x}, so it fails until it can`);
    if (!p.product) err(1, `run ${id}: name its ${P.one} (product:), since the page is no ${P.one}'s`);
    else if (!productIds.has(p.product)) err(1, `run ${id}: unknown ${P.one} "${p.product}" (see ${P.dir}/)`);
  }
  const played = new Set();
  for (const v of feature.validation) {
    if (!PLAY_ID.test(v.check)) continue;
    if (v.way !== 'autoplay') err(v.line, `${v.check} is a run: its way is autoplay`);
    else if (!playIds.has(v.check)) err(v.line, `autoplay ${v.check} names no run this page asks for`);
    played.add(v.check);
  }
  for (const id of playIds) if (PLAY_ID.test(id) && !played.has(id)) warn(1, `run ${id} is asked for, and no autoplay row checks with it`);

  const unchecked = feature.requirements.filter((r) => r.priority === 'must' && !covered.has(r.id));
  if (data.unchecked) {
    if (unchecked.length) warn(1, `${unchecked.length} must(s) with no check yet (unchecked: true)`);
    else err(1, 'every must has a check: remove "unchecked: true"');
  } else {
    for (const r of unchecked) err(r.line, `${r.id} is a must with no check in "How it is validated"`);
  }
  return { errors, warnings };
}

export function checkLinks(root, relPath, text) {
  const errors = [];
  const dir = path.posix.dirname(relPath);
  let inFence = false;
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^```/.test(line)) inFence = !inFence;
    if (inFence) return;
    const targets = [...line.matchAll(/\]\(([^)\s]+)\)/g), ...line.matchAll(/\bsrc="([^"]+)"/g)].map((m) => m[1]);
    for (const target of targets) {
      if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
      let file = target.split('#')[0];
      try { file = decodeURI(file); } catch { /* left as written */ }
      const resolved = file.startsWith('/')
        ? path.join(root, 'mockups', file) // a site-absolute link is a mockup: mockups/ is served at the root
        : path.join(root, dir, file);
      if (!fs.existsSync(resolved)) errors.push({ path: relPath, line: i + 1, message: `broken link: ${target}` });
    }
  });
  return errors;
}

export function checkMockups(root) {
  const warnings = [];
  const dir = path.join(root, 'mockups');
  if (!fs.existsSync(dir)) return warnings;
  for (const file of fs.readdirSync(dir, { recursive: true })) {
    const rel = toPosix(path.join('mockups', String(file)));
    if (!rel.endsWith('.html') || rel.startsWith('mockups/_shared/')) continue;
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const raw = text.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? [];
    if (raw.length) warnings.push({ path: rel, line: 0, message: `${raw.length} raw colour value(s): draw with brand/tokens.json` });
    if (!text.includes('_shared/tokens.css')) warnings.push({ path: rel, line: 0, message: 'does not link /_shared/tokens.css' });
  }
  return warnings;
}

/**
 * Every person and every capability belongs to exactly one audience, and an audience with anyone or anything in it
 * opens on its overview. A customer is a person page that names its personas: people of its own audience who are not
 * customers themselves. Nothing is checked where the studio names no audiences.
 */
export function checkAudiences(repo) {
  const errors = [];
  const { AUDIENCES } = settingsOfRepo(repo);
  const byId = new Map(repo.people.map((p) => [p.id, p]));
  if (AUDIENCES.length) {
    const named = AUDIENCES.length === 1 ? `audience: ${AUDIENCES[0]}` : `audience: ${AUDIENCES.slice(0, -1).join(', ')} or ${AUDIENCES.at(-1)}`;
    const members = [...repo.people, ...repo.features.filter((f) => f.kind === 'capability')];
    for (const page of members) {
      const a = page.data.audience;
      if (Array.isArray(a)) errors.push({ path: page.path, line: 1, message: `belongs to exactly one audience, not ${a.length}: ${named}` });
      else if (!a) errors.push({ path: page.path, line: 1, message: `belongs to no audience: ${named}` });
      else if (!AUDIENCES.includes(a)) errors.push({ path: page.path, line: 1, message: `unknown audience "${a}": ${named}` });
    }
    for (const audience of repo.audiences ?? []) {
      if (!audience.path && members.some((m) => m.data.audience === audience.id)) {
        errors.push({ path: audience.id, line: 0, message: `audience "${audience.id}" opens on an overview: ${audience.id}/README.md` });
      }
    }
  }
  for (const customer of repo.people.filter((p) => p.data.personas !== undefined)) {
    const err = (message) => errors.push({ path: customer.path, line: 1, message });
    if (!Array.isArray(customer.data.personas) || customer.data.personas.length === 0) {
      err('personas is a list of the people in people/ who use what the customer buys');
      continue;
    }
    for (const id of customer.data.personas) {
      const persona = byId.get(id);
      if (!persona) err(`unknown persona "${id}" (see people/)`);
      else if (persona.data.personas !== undefined) err(`persona "${id}" is a customer itself`);
      else if (AUDIENCES.length && persona.data.audience !== customer.data.audience) err(`persona "${id}" is in audience "${persona.data.audience}", not "${customer.data.audience}"`);
    }
  }
  return errors;
}

/**
 * The modules and the tests the code repository holds, against the pages: a module naming a module with no page, a
 * product with modules and no list of them, and a validation row naming a test the code repository does not have.
 */
function checkModulesAndTests(repo, root) {
  const errors = [];
  const warnings = [];
  const s = settingsOfRepo(repo);
  const modules = repo.features.filter((f) => f.kind === 'module');
  const names = new Set(modules.map((f) => f.module));
  for (const f of modules) {
    for (const c of f.data.consumers ?? []) {
      if (MODULE.test(c) && !names.has(c)) warnings.push({ path: f.path, line: 1, message: `consumer ${c} is a module with no page` });
    }
  }
  for (const product of repo.products.filter((a) => a.path)) {
    if (!modules.some((f) => f.product === product.id)) continue;
    if (!fs.readFileSync(path.join(root, product.path), 'utf8').includes('<!-- features:modules:start -->')) {
      errors.push({ path: product.path, line: 0, message: `a ${s.P.one} with modules lists them: add a <!-- features:modules:start --> ... <!-- features:modules:end --> block` });
    }
  }
  // A row whose way the code repository's tests settle, and whose check reads as one of its tests' names, names one.
  const checked = s.config.tests?.checkRows ?? {};
  if (repo.tests) {
    for (const f of repo.features.filter((x) => !x.data.stub)) {
      for (const v of f.validation) {
        if (!(v.way in checked) || !v.check.startsWith(checked[v.way])) continue;
        const kinds = Object.entries(s.TEST_KINDS).filter(([, k]) => k.way === v.way).map(([id]) => id);
        if (!repo.tests.tests.some((t) => kinds.includes(t.kind) && rowNamesTest(v.check, t, s.TEST_KINDS))) {
          warnings.push({ path: f.path, line: v.line, message: `${v.check}: no such test at ${repo.tests.ref} (${TESTS_JSON})` });
        }
      }
    }
  }
  return { errors, warnings };
}

export function checkRepo(root) {
  const repo = loadRepo(root);
  const s = settingsOfRepo(repo);
  const P = s.P;
  const errors = [];
  const warnings = [];
  const keys = new Map();
  const gameProducts = new Set(repo.products.filter((a) => a.data.layout === 'game').map((a) => a.id));
  for (const a of repo.products) {
    if (a.path && a.data.layout !== undefined && !LAYOUTS.includes(a.data.layout)) errors.push({ path: a.path, line: 1, message: `layout is one of ${LAYOUTS.join(', ')}, or left out` });
  }
  for (const f of repo.features) {
    if (f.data.aspect !== undefined && !ASPECTS.includes(f.data.aspect)) errors.push({ path: f.path, line: 1, message: `aspect is one of ${ASPECTS.join(', ')}` });
    else if (f.data.aspect === undefined && gameProducts.has(f.product) && f.kind === 'feature') errors.push({ path: f.path, line: 1, message: `a feature of a game names its aspect: one of ${ASPECTS.join(', ')}` });
    if (f.kind === 'feature' && !gameProducts.has(f.product)) {
      const product = repo.products.find((a) => a.id === f.product);
      const grouping = groupingOf(product, product?.parts.find((x) => x.id === f.part));
      const ids = grouping ? Object.keys(grouping.titles) : [];
      if (grouping && !ids.includes(f.data.section)) errors.push({ path: f.path, line: 1, message: `section is one of ${ids.join(', ')}, as the overview names them` });
      else if (!grouping && f.data.section !== undefined) errors.push({ path: f.path, line: 1, message: 'section is named only where the overview names sections' });
    }
    const found = checkFeature(f, repo);
    errors.push(...found.errors);
    warnings.push(...found.warnings);
    if (f.data.key) {
      if (keys.has(f.data.key)) errors.push({ path: f.path, line: 1, message: `key ${f.data.key} is also ${keys.get(f.data.key)}'s` });
      else keys.set(f.data.key, f.path);
    }
  }
  // Lookbook: the screens each product supports, named on its overview (screens:), and the screens a request asks for.
  const screensOf = new Map();
  for (const a of repo.products.filter((x) => x.path && x.data.screens !== undefined)) {
    const found = readScreens(a.data.screens);
    for (const problem of found.problems) errors.push({ path: a.path, line: 1, message: problem });
    screensOf.set(a.id, { path: a.path, names: new Set(found.screens.map((x) => x.name)) });
  }
  const requested = new Set();
  for (const f of repo.features) {
    for (const p of f.proof) {
      requested.add(p.id);
      const asked = p.settings.screens;
      if (asked === undefined) continue;
      const theirs = screensOf.get(p.product);
      if (!theirs) errors.push({ path: f.path, line: 1, message: `proof ${p.id} asks for screens, and ${p.product} names none it supports (screens:)` });
      else if (asked !== 'supported') {
        const names = Array.isArray(asked) ? asked : [asked];
        for (const n of names) if (!theirs.names.has(String(n))) errors.push({ path: f.path, line: 1, message: `proof ${p.id}: ${p.product} supports no screen "${n}" (supported, or names from ${theirs.path})` });
      }
    }
  }
  const people = new Set(repo.people.map((p) => p.id));
  const usersOf = (page) => {
    for (const u of page.data.users ?? []) if (!people.has(u)) errors.push({ path: page.path, line: 1, message: `unknown user "${u}" (see people/)` });
  };
  for (const product of repo.products) {
    if (!product.path) {
      errors.push({ path: `${P.dir}/${product.id}`, line: 0, message: `a ${P.one} folder has a README.md` });
      continue;
    }
    if (!SLUG.test(product.id)) errors.push({ path: product.path, line: 1, message: `${P.one} folder "${product.id}" must be kebab-case` });
    usersOf(product);
    if (!s.GROUPS.includes(s.groupOf(product))) {
      errors.push({ path: product.path, line: 1, message: `group is one of ${s.GROUPS.join(', ')}${s.config.defaultGroup ? `, or left out for ${s.config.defaultGroup}` : ''}` });
    }
  }
  const productIds = new Set(repo.products.map((a) => a.id));
  const partIds = new Map();
  for (const part of repo.parts) {
    const where = `${P.dir}/${part.product}/${part.id}`;
    if (!part.path) {
      errors.push({ path: where, line: 0, message: `a part of a ${P.one} has a README.md` });
      continue;
    }
    if (!SLUG.test(part.id)) errors.push({ path: part.path, line: 1, message: `part folder "${part.id}" must be kebab-case` });
    if (productIds.has(part.id)) errors.push({ path: part.path, line: 1, message: `part "${part.id}" has the name of a ${P.one}` });
    if (partIds.has(part.id)) errors.push({ path: part.path, line: 1, message: `part "${part.id}" is also ${partIds.get(part.id)}` });
    else partIds.set(part.id, where);
    usersOf(part);
  }
  for (const area of repo.areas) {
    if (!area.path) errors.push({ path: `strategy/${area.id}`, line: 0, message: 'a strategy area has a README.md' });
    else if (!SLUG.test(area.id)) errors.push({ path: area.path, line: 1, message: `strategy area "${area.id}" must be kebab-case` });
  }
  // Every section of the site opens on an overview that lists what is in it.
  for (const entry of s.SITE_ROOTS.filter((e) => !e.endsWith('.md'))) {
    if (fs.existsSync(path.join(root, entry)) && !fs.existsSync(path.join(root, entry, 'README.md'))) {
      errors.push({ path: entry, line: 0, message: 'a section of the site has a README.md: its overview' });
    }
  }
  for (const page of listSitePages(root, s.config)) {
    const text = fs.readFileSync(path.join(root, page), 'utf8');
    errors.push(...checkLinks(root, page, text));
    // A cited proof, outside code: a page may write about the markup without citing anything.
    let inFence = false;
    text.split(/\r?\n/).forEach((line, i) => {
      if (/^```/.test(line)) inFence = !inFence;
      if (inFence) return;
      for (const m of line.replace(/`[^`]*`/g, '').matchAll(/data-proof="([^"]*)"/g)) {
        if (!requested.has(m[1])) errors.push({ path: page, line: i + 1, message: `cites proof ${m[1]}, which no page asks for` });
      }
    });
    if (featureKindOfPath(page, s.config)) continue; // a feature's front matter is checked with it
    const front = parseFrontmatter(text);
    if (front.yamlError) errors.push({ path: page, line: 1, message: `front matter does not read: ${front.yamlError}` });
    else if (!front.data.title) errors.push({ path: page, line: 1, message: 'front matter has no title' });
  }
  errors.push(...checkAudiences(repo));
  const code = checkModulesAndTests(repo, root);
  errors.push(...code.errors);
  warnings.push(...code.warnings);
  warnings.push(...checkMockups(root));
  return { repo, errors, warnings };
}

// ---------- test runs ----------
//
// Results are never kept in this repository. A run's reports are on S3 or in a local results folder; the pages say
// where each state goes, and the site fills the states in the browser from the latest runs (match.mjs, which the CLI
// uses too).

export {
  countStates, latestResult, loadLatest, matchRun, readReport, requirementStatus, requirementTags, resultsOfRuns,
  suiteOfReport, updateLatest,
} from './match.mjs';

/** Every report under a run folder, each with its suite, and the folder's run.json, read from disk. */
export function readRunFolder(dir) {
  const tests = [];
  const reports = [];
  let meta = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.json')) continue;
      const json = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
      const file = toPosix(path.relative(dir, p));
      if (file === 'run.json') { meta = json; continue; }
      const read = readReport(json);
      if (!read) continue;
      reports.push({ suite: suiteOfReport(file), file, tests: read.length });
      tests.push(...read);
    }
  };
  walk(dir);
  return { meta, reports, tests };
}

/** What requirements.json holds: each page's requirements and validation rows, all the browser needs to match. */
export function requirementsIndex(repo) {
  return {
    prefix: settingsOfRepo(repo).prefix,
    // The screens each product supports, for Lookbook to capture a request's set on.
    screens: Object.fromEntries(repo.products.filter((a) => a.path && a.data.screens !== undefined).map((a) => [a.id, readScreens(a.data.screens).screens])),
    // The measurable rules of each product's look: the `look:` block of its brand page, brand/<product>.md.
    looks: Object.fromEntries(repo.products.flatMap((a) => {
      const file = repo.root && path.join(repo.root, 'brand', `${a.id}.md`);
      const look = file && fs.existsSync(file) ? parseFrontmatter(fs.readFileSync(file, 'utf8')).data.look : null;
      return look ? [[a.id, look]] : [];
    })),
    features: repo.features.map((f) => ({
      path: f.path,
      route: routeForPath(f.path),
      key: f.data.key,
      title: f.data.title,
      kind: f.kind,
      product: f.product,
      part: f.part,
      module: f.module,
      area: f.area,
      requirements: f.requirements.map(({ id, priority, text }) => ({ id, priority, text })),
      validation: f.validation.map(({ reqs, way, check }) => ({ reqs, way, check })),
      proof: f.proof.map((p) => ({
        ...p,
        reqs: f.validation.filter((v) => v.check === p.id).flatMap((v) => (v.reqs.includes('all') ? f.requirements.map((r) => r.id) : v.reqs)),
      })),
      play: f.play.map((p) => ({
        ...p,
        reqs: f.validation.filter((v) => v.check === p.id).flatMap((v) => (v.reqs.includes('all') ? f.requirements.map((r) => r.id) : v.reqs)),
      })),
    })),
  };
}

// ---------- metrics ----------
//
// A metric check is settled by the marketing's own readings: marketing/<area>/analytics.json in the monorepo, each
// reading {date, channel, metric, value}. `proofbook metrics` reads the latest reading of each metric a page
// names and writes a run whose report gives each check pass or fail, like any test run.

/**
 * The marketing folder an area's readings are in, where it is not the area's own name. A metric check's prefix may
 * also name any marketing folder directly ("video: YouTube / Subscribers >= 1000").
 */
export const MARKETING_AREAS = SITE_CONFIG.marketingAreas;

/** A metric check read: its area (or null for the page's own), channel, metric, comparison and target. */
export function parseMetric(check) {
  const m = METRIC.exec(check);
  if (!m) return null;
  return { area: m[1] ?? null, channel: m[2].trim(), metric: m[3].trim(), op: m[4], target: Number(m[5]) };
}

const COMPARE = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b, '=': (a, b) => a === b };

/** The latest reading of a channel's metric, by date, matched without regard to case. */
export function latestReading(readings, channel, metric) {
  const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b).trim().toLowerCase();
  return (readings ?? [])
    .filter((r) => same(r.channel, channel) && same(r.metric, metric) && typeof r.value === 'number')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] ?? null;
}

/**
 * Every metric row's result as a proofbook-test-report/v1: one test per check, named by the check as the page writes
 * it. `readingsOf(area)` gives an area's readings, or null when it has none. A check with no reading is skipped.
 */
export function metricsReport(repo, readingsOf) {
  const tests = [];
  for (const f of repo.features) {
    for (const row of f.validation.filter((v) => v.way === 'metric')) {
      const m = parseMetric(row.check);
      if (!m) continue;
      const area = m.area ?? f.area ?? f.product;
      const readings = readingsOf(area);
      const reading = readings ? latestReading(readings, m.channel, m.metric) : null;
      const reqs = row.reqs.includes('all') ? f.requirements.map((r) => r.id) : row.reqs;
      const outcome = reading ? (COMPARE[m.op](reading.value, m.target) ? 'pass' : 'fail') : 'skip';
      const detail = reading ? `${reading.date}: ${reading.value} (target ${m.op} ${m.target})` : `no reading of ${m.channel} / ${m.metric} in ${area}`;
      tests.push({ name: row.check, outcome, requirements: reqs, detail });
    }
  }
  return { format: `${settingsOfRepo(repo).prefix}-test-report/v1`, tests };
}

// ---------- generated blocks ----------

export function replaceBlock(text, name, content) {
  const start = `<!-- features:${name}:start -->`;
  const end = `<!-- features:${name}:end -->`;
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a < 0 || b < a) throw new Error(`no ${start} ... ${end} block`);
  return `${text.slice(0, a + start.length)}\n${content.trim()}\n${text.slice(b)}`;
}

const escapeCell = (s) => String(s).replace(/\|/g, '\\|');
const escapeAttr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const link = (from, to, text) => `[${escapeCell(text ?? path.posix.basename(to, '.md'))}](${path.posix.relative(path.posix.dirname(from), to)})`;

/** Where the site writes the states of a set of pages: their counts, filled in the browser. */
export const statesCell = (features, prefix = SITE.prefix) => `<span class="${prefix}-counts" data-features="${escapeAttr(features.map((f) => f.path).join(' '))}"></span>`;
/** Where the site writes one requirement's state. */
export const stateCell = (id, prefix = SITE.prefix) => `<span class="${prefix}-state" data-req="${escapeAttr(id)}"></span>`;

/** A page's requirement count, or that it is a stub still to be written up. */
const requirementsCell = (f) => (f.data.stub ? 'stub' : String(f.requirements.length));

/**
 * Every generated block in the repository, by page and block name. `index` writes them all, so a page's block is
 * never left behind when a page moves. A block holds structure only, never a result.
 */
export function renderBlocks(repo) {
  const s = settingsOfRepo(repo);
  const P = s.P;
  const Many = P.many.replace(/^./, (c) => c.toUpperCase());
  const blocks = {};
  const put = (page, name, content) => ((blocks[page] ??= {})[name] = content);
  const statesOf = (list) => (list.some((f) => !f.data.stub) ? statesCell(list.filter((f) => !f.data.stub), s.prefix) : '—');
  // A list of pages as a table, linked from the page `from`.
  const featureTable = (from, features, emptyText, heading = '| Feature | What it does | Requirements | States |') => {
    if (features.length === 0) return emptyText;
    return [
      heading,
      '|---|---|---|---|',
      ...features.map((f) => `| ${link(from, f.path, f.data.title)} | ${escapeCell(f.data.description ?? '')} | ${requirementsCell(f)} | ${statesOf([f])} |`),
    ].join('\n');
  };
  // Features under their aspects or sections, a table each, in the order the grouping names them.
  const groupedTables = (from, features, emptyText, grouping) => {
    if (!grouping) return featureTable(from, features, emptyText);
    if (features.length === 0) return emptyText;
    return Object.entries(grouping.titles)
      .map(([x, title]) => [title, features.filter((f) => f.data[grouping.field] === x)])
      .filter(([, list]) => list.length)
      .map(([title, list]) => [`#### ${title}`, '', featureTable(from, list, '')].join('\n'))
      .join('\n\n');
  };

  const capabilities = repo.features.filter((f) => f.kind === 'capability');
  const features = repo.features.filter((f) => f.kind === 'feature');
  const strategy = repo.features.filter((f) => f.kind === 'strategy');
  const productTitle = (id) => repo.products.find((a) => a.id === id)?.data.title ?? id;
  const products = repo.products.filter((a) => a.path);
  const audiences = (repo.audiences ?? []).filter((a) => a.path);
  // What a person uses: the products, and the parts of one, that name them among their users. A customer uses
  // nothing itself; its personas do, so a customer is listed with what its personas do and use.
  const personas = (p) => (p.data.personas ?? []).map((id) => repo.people.find((x) => x.id === id)).filter(Boolean);
  const usesOwn = (p) => [...products, ...repo.parts.filter((x) => x.path)].filter((a) => (a.data.users ?? []).includes(p.id));
  const uses = (p) => (p.data.personas ? [...new Set(personas(p).flatMap(usesOwn))] : usesOwn(p));
  const consumedBy = (list, p) => (p.data.personas
    ? list.filter((f) => personas(p).some((x) => (f.data.consumers ?? []).includes(x.id)))
    : list.filter((f) => (f.data.consumers ?? []).includes(p.id)));
  const usedList = (from, p) => uses(p).map((a) => link(from, a.path, a.data.title)).join(', ');
  const peopleTable = (from, people, heading = 'Person') => [
    `| ${heading} | Who | ${Many} they use | Features |${s.strategy ? ' Strategy pages |' : ''}`,
    `|---|---|---|---|${s.strategy ? '---|' : ''}`,
    ...people.map((p) => `| ${link(from, p.path, p.data.title)} | ${escapeCell(p.data.description ?? '')} | ${usedList(from, p) || '—'} | ${consumedBy([...capabilities, ...features], p).length} |${s.strategy ? ` ${consumedBy(strategy, p).length} |` : ''}`),
  ].join('\n');
  const capabilityTable = (from, caps) => (caps.length === 0 ? 'None written up yet.' : [
    `| Capability | Who | ${Many} | Requirements | States |`,
    '|---|---|---|---|---|',
    ...caps.map((f) => `| ${link(from, f.path, f.data.title)} | ${(f.data.consumers ?? []).join(', ')} | ${(f.data[P.many] ?? []).map(productTitle).join(', ') || '—'} | ${requirementsCell(f)} | ${statesOf([f])} |`),
  ].join('\n'));
  // An audience's people, its customers first and then the people who use what they buy.
  const inAudience = (id) => repo.people.filter((p) => p.data.audience === id).sort((a, b) => Number(!a.data.personas) - Number(!b.data.personas));
  const byAudience = (from, render) => audiences.map((a) => [`### ${link(from, a.path, a.data.title)}`, '', render(a)].join('\n')).join('\n\n');

  // People: who does what, by audience where the studio names audiences.
  put('people/README.md', 'people', audiences.length
    ? byAudience('people/README.md', (a) => peopleTable('people/README.md', inAudience(a.id)))
    : peopleTable('people/README.md', repo.people));
  for (const p of repo.people) {
    if (p.data.personas) {
      put(p.path, 'person', [peopleTable(p.path, personas(p), 'Persona'), '', `**The ${P.many} its personas use:** ${usedList(p.path, p) || 'none written up yet'}.`].join('\n'));
      continue;
    }
    const theirs = consumedBy([...capabilities, ...features], p);
    const byProduct = [...new Set(theirs.map((f) => f.product ?? 'capabilities'))];
    put(p.path, 'person', [
      `**The ${P.many} they use:** ${usedList(p.path, p) || 'none written up yet'}.`,
      '',
      '### What they can do',
      '',
      theirs.length === 0 ? 'Nothing is written up for them yet.' : byProduct.map((id) => [
        `**${id === 'capabilities' ? 'Capabilities' : productTitle(id)}**`,
        '',
        featureTable(p.path, theirs.filter((f) => (f.product ?? 'capabilities') === id), ''),
      ].join('\n')).join('\n\n'),
      ...(s.strategy ? ['', '### How the marketing reaches them', '', featureTable(p.path, consumedBy(strategy, p), 'No strategy page names them yet.', '| Strategy page | What it achieves | Requirements | States |')] : []),
    ].join('\n'));
  }

  // Capabilities, by audience where the studio names audiences.
  put('capabilities/README.md', 'capabilities', capabilities.length === 0 ? 'None written up yet.'
    : audiences.length
      ? byAudience('capabilities/README.md', (a) => capabilityTable('capabilities/README.md', capabilities.filter((f) => f.data.audience === a.id)))
      : capabilityTable('capabilities/README.md', capabilities));

  // Each audience's overview: who is in it, what they do and the products they use.
  for (const a of audiences) {
    const people = inAudience(a.id);
    const used = [...new Set(people.flatMap(uses))];
    put(a.path, 'audience', [
      '### Who they are',
      '',
      people.length ? peopleTable(a.path, people) : 'No one is written up yet.',
      '',
      '### What they do',
      '',
      capabilityTable(a.path, capabilities.filter((f) => f.data.audience === a.id)),
      '',
      `### The ${P.many} they use`,
      '',
      used.length ? used.map((x) => `- ${link(a.path, x.path, x.data.title)}: ${x.data.description ?? ''}`).join('\n') : 'None written up yet.',
    ].join('\n'));
  }

  // Products: each one and its features, by group.
  const overviewPath = `${P.dir}/README.md`;
  const productTable = (list) => [
    `| ${P.one.replace(/^./, (c) => c.toUpperCase())} | What it is | Used by | Features | States |`,
    '|---|---|---|---|---|',
    ...list.map((a) => {
      const own = features.filter((f) => f.product === a.id);
      const users = [...new Set([...(a.data.users ?? []), ...a.parts.flatMap((x) => x.data.users ?? [])])];
      return `| ${link(overviewPath, a.path, a.data.title)} | ${escapeCell(a.data.description ?? '')} | ${users.join(', ') || '—'} | ${own.length} | ${own.length ? statesOf(own) : '—'} |`;
    }),
  ].join('\n');
  put(overviewPath, P.many, s.GROUPS
    .map((g) => [g, products.filter((a) => s.groupOf(a) === g)])
    .filter(([, list]) => list.length)
    .map(([g, list]) => [`### ${s.GROUP_TITLES[g]}`, '', ...(s.config.groupNotes?.[g] ? [s.config.groupNotes[g], ''] : []), productTable(list)].join('\n'))
    .join('\n\n') || 'None written up yet.');
  for (const a of products) {
    const own = features.filter((f) => f.product === a.id && !f.part);
    const parts = a.parts.filter((x) => x.path);
    for (const part of parts) {
      put(part.path, 'part', groupedTables(part.path, features.filter((f) => f.product === a.id && f.part === part.id), 'None written up yet.', groupingOf(a, part)));
    }
    const modules = repo.features.filter((f) => f.product === a.id && f.kind === 'module');
    if (modules.length) put(a.path, 'modules', featureTable(a.path, modules, '', '| Module | What it provides | Requirements | States |'));
    if (modules.length && repo.tests && (a.body ?? '').includes('<!-- features:module-map:start -->')) put(a.path, 'module-map', renderModuleMap(repo, a, modules));
    const presents = capabilities.filter((f) => (f.data[P.many] ?? []).includes(a.id));
    const area = repo.areas.find((x) => x.id === a.id && x.path);
    put(a.path, P.one, [
      '### Its features',
      '',
      groupedTables(a.path, own, 'None written up yet.', groupingOf(a)),
      ...(parts.length ? ['', '### Its parts', '', '| Part | What it is | Used by | Features | States |', '|---|---|---|---|---|',
        ...parts.map((x) => {
          const its = features.filter((f) => f.product === a.id && f.part === x.id);
          return `| ${link(a.path, x.path, x.data.title)} | ${escapeCell(x.data.description ?? '')} | ${(x.data.users ?? []).join(', ') || '—'} | ${its.length} | ${its.length ? statesOf(its) : '—'} |`;
        })] : []),
      ...(presents.length ? ['', '### The capabilities it presents', '', presents.map((f) => `- ${link(a.path, f.path, f.data.title)}: ${f.data.description ?? ''}`).join('\n')] : []),
      ...(s.strategy ? ['', '### Its marketing strategy', '', area ? `${link(a.path, area.path, area.data.title)}: ${strategy.filter((f) => f.area === a.id).length} pages.` : 'Not written up yet.'] : []),
      ...(s.config.brandPerProduct ? ['', '### Its brand', '', repo.root && fs.existsSync(path.join(repo.root, 'brand', `${a.id}.md`)) ? link(a.path, `brand/${a.id}.md`, `${a.data.title}'s brand`) : 'Not written up yet.'] : []),
    ].join('\n'));
  }

  // Strategy: every area, then each area's pages.
  const areas = repo.areas.filter((x) => x.path);
  if (s.strategy && areas.length) {
    const studioWide = s.config.studioWideAreas;
    const areaTable = (list) => [
      '| Area | What it is for | Pages | Requirements | States |',
      '|---|---|---|---|---|',
      ...list.map((x) => {
        const its = strategy.filter((f) => f.area === x.id);
        return `| ${link('strategy/README.md', x.path, x.data.title)} | ${escapeCell(x.data.description ?? '')} | ${its.length} | ${its.reduce((n, f) => n + f.requirements.length, 0)} | ${its.length ? statesOf(its) : '—'} |`;
      }),
    ].join('\n');
    // The studio-wide areas first, then the products' areas in the order of their products' groups.
    const groupRank = (x) => s.GROUPS.indexOf(s.groupOf(products.find((a) => a.id === x.id) ?? { data: {} }));
    const wide = areas.filter((x) => studioWide.includes(x.id));
    const byProduct = areas.filter((x) => !studioWide.includes(x.id)).sort((a, b) => groupRank(a) - groupRank(b));
    put('strategy/README.md', 'strategy', [
      ...(wide.length ? ['### Studio-wide', '', areaTable(wide)] : []),
      ...(byProduct.length ? [`### By ${P.one}`, '', areaTable(byProduct)] : []),
    ].join('\n\n').replace(/\n\n\n/g, '\n\n'));
    for (const x of areas) {
      put(x.path, 'area', featureTable(x.path, strategy.filter((f) => f.area === x.id), 'None written up yet.', '| Strategy page | What it achieves | Requirements | States |'));
    }
  }

  put('validation/status.md', 'status', renderStatus(repo));
  const tool = products.find((a) => a.id === s.config.proofTool);
  if (tool) put(tool.path, 'proofs', renderProofs(repo, tool.path));
  const ground = products.find((a) => a.id === s.config.playTool);
  if (ground) put(ground.path, 'plays', renderPlays(repo, ground.path));
  return blocks;
}

/**
 * A product's modules as layers, each above what it builds on, and a table of each one's place and tests: read from
 * the modules and tests the code repository holds, as validation/tests.json has them.
 */
export function renderModuleMap(repo, product, modules) {
  const s = settingsOfRepo(repo);
  const names = new Set(modules.map((f) => f.module));
  const codeNames = new Set(repo.tests.modules.map((m) => m.name));
  // A tests.json written before programs and declarations were read: a Programs folder is a program, every module declared.
  const all = repo.tests.modules.filter((m) => names.has(m.name))
    .map((m) => ({ ...m, program: m.program ?? isProgramDir(m.dir ?? ''), declared: m.declared ?? true }));
  const undeclared = all.filter((m) => !m.declared).map((m) => m.name);
  const known = all.filter((m) => m.declared).map((m) => ({
    ...m,
    outside: m.deps.filter((d) => !names.has(d) && codeNames.has(d)),
    deps: m.deps.filter((d) => names.has(d) && !undeclared.includes(d)),
  }));
  const loaded = known.filter((m) => !m.program);
  const programs = known.filter((m) => m.program);
  const { layer, direct } = moduleLayers(known);
  const top = Math.max(0, ...loaded.map((m) => layer.get(m.name)));
  const outside = [...new Set(known.flatMap((m) => m.outside))].sort();
  const assigned = assignTests(repo.features, repo.tests, s.TEST_KINDS);
  const page = (name) => modules.find((f) => f.module === name);
  const graph = ['```mermaid', 'flowchart BT'];
  for (let l = 0; l <= top; l++) {
    const at = loaded.filter((m) => layer.get(m.name) === l).map((m) => m.name);
    if (!at.length) continue;
    graph.push(`  subgraph L${l}["${l === 0 ? 'Layer 0: builds on no other module' : `Layer ${l}`}"]`, ...at.map((n) => `    ${n}`), '  end');
  }
  if (programs.length) graph.push('  subgraph Programs["Programs: executables of their own, built on the modules"]', ...programs.map((m) => `    ${m.name}`), '  end');
  if (outside.length) graph.push(`  subgraph Outside["${s.config.modules.outside}"]`, ...outside.map((n) => `    ${n}`), '  end');
  for (const m of known) for (const d of direct.get(m.name)) graph.push(`  ${m.name} --> ${d}`);
  for (const m of known) for (const d of m.outside) graph.push(`  ${m.name} -.-> ${d}`);
  graph.push('```');
  const builtOnBy = (name) => known.filter((m) => m.deps.includes(name)).map((m) => m.name);
  const kinds = Object.entries(s.TEST_KINDS);
  const count = (f, kind) => {
    const n = assigned.get(f.path)?.[kind]?.length ?? 0;
    return n ? link(product.path, testPagePath(f.path, kind, s.TEST_KINDS), String(n)) : '—';
  };
  const where = (m) => (m.program ? 'program' : String(layer.get(m.name)));
  const order = (m) => (m.program ? top + 1 : layer.get(m.name));
  const table = [
    `| Layer | Module | Builds on | Built on by | Outside |${kinds.map(([, k]) => ` ${k.column} |`).join('')}`,
    `|---|---|---|---|---|${kinds.map(() => '---|').join('')}`,
    ...[...known].sort((x, y) => order(x) - order(y) || x.name.localeCompare(y.name)).map((m) => {
      const f = page(m.name);
      const list = (l) => l.map((n) => link(product.path, page(n).path, n)).join(', ') || '—';
      return `| ${where(m)} | ${link(product.path, f.path, m.name)} | ${list(direct.get(m.name))} | ${list(builtOnBy(m.name))} | ${m.outside.join(', ') || '—'} |${kinds.map(([id]) => ` ${count(f, id)} |`).join('')}`;
    }),
  ];
  const missing = modules.filter((f) => !all.some((m) => m.name === f.module)).map((f) => f.module);
  const from = repo.tests.modulesFrom ? ` Read from ${repo.tests.modulesFrom}` : ' Read from the code repository';
  return [
    graph.join('\n'),
    '',
    `An arrow points from a module to one it builds on; one it reaches only through another is left out. A dotted arrow points to a module outside the ${s.P.one}.${from} at ${repo.tests.label ?? repo.tests.ref} (commit \`${repo.tests.commit.slice(0, 10)}\`).`,
    '',
    table.join('\n'),
    ...(undeclared.length ? ['', `In the code repository but declared by nothing that loads it: ${undeclared.join(', ')}.`] : []),
    ...(missing.length ? ['', `Not found in the code repository: ${missing.join(', ')}.`] : []),
  ].join('\n');
}

/** Every run the pages ask for, by product: what the Proving ground is asked to play. */
export function renderPlays(repo, from) {
  const { prefix } = settingsOfRepo(repo);
  const asking = repo.features.filter((f) => f.play.length);
  if (!asking.length) return 'No page asks for a run yet.';
  const title = (id) => repo.products.find((a) => a.id === id)?.data.title ?? id;
  const all = asking.flatMap((f) => f.play.map((p) => ({ f, p })));
  const byProduct = [...new Set(all.map(({ p }) => p.product))].sort((a, b) => title(a).localeCompare(title(b)));
  return byProduct.map((id) => [
    `#### ${title(id)}`,
    '',
    '| Run | What it plays | Subject | Outcome | Asked for by | State |',
    '|---|---|---|---|---|---|',
    ...all.filter(({ p }) => p.product === id).map(({ f, p }) => {
      const reqs = f.validation.filter((v) => v.check === p.id).flatMap((v) => v.reqs);
      return `| ${p.id} | ${escapeCell(p.show)} | \`${escapeCell(p.subject)}\` | ${p.outcome} | ${link(from, f.path, f.data.title)} | ${reqs.length ? reqs.map((r) => stateCell(r, prefix)).join(' ') : '—'} |`;
    }),
  ].join('\n')).join('\n\n');
}

/** Every proof the pages ask for, by product: what Lookbook is asked to make. */
export function renderProofs(repo, from) {
  const { prefix } = settingsOfRepo(repo);
  const asking = repo.features.filter((f) => f.proof.length);
  if (!asking.length) return 'No page asks for proof yet.';
  const title = (id) => repo.products.find((a) => a.id === id)?.data.title ?? id;
  const all = asking.flatMap((f) => f.proof.map((p) => ({ f, p })));
  const byProduct = [...new Set(all.map(({ p }) => p.product))].sort((a, b) => title(a).localeCompare(title(b)));
  return byProduct.map((id) => [
    `#### ${title(id)}`,
    '',
    '| Proof | What it shows | Subject | Kind | Asked for by | State |',
    '|---|---|---|---|---|---|',
    ...all.filter(({ p }) => p.product === id).map(({ f, p }) => {
      const reqs = f.validation.filter((v) => v.check === p.id).flatMap((v) => v.reqs);
      return `| ${p.id} | ${escapeCell(p.show)} | \`${escapeCell(p.subject)}\` | ${p.kind} | ${link(from, f.path, f.data.title)} | ${reqs.length ? reqs.map((r) => stateCell(r, prefix)).join(' ') : '—'} |`;
    }),
  ].join('\n')).join('\n\n');
}

/** Where a page lies, in words: "Capability", "Shoplist", "Shoplist · The web app", "Shoplist module", "Strategy · Shoplist". */
export function placeOf(repo, f) {
  if (f.kind === 'capability') return 'Capability';
  if (f.kind === 'strategy') return `Strategy · ${repo.areas.find((a) => a.id === f.area)?.data.title ?? f.area}`;
  const product = repo.products.find((a) => a.id === f.product)?.data.title ?? f.product;
  if (f.kind === 'module') return `${product} module`;
  return f.part ? `${product} · ${repo.parts.find((x) => x.product === f.product && x.id === f.part)?.data.title ?? f.part}` : product;
}

/** The status page: every requirement and its checks, with a place for its state and for the runs read. */
export function renderStatus(repo) {
  const { prefix } = settingsOfRepo(repo);
  const out = [`<div class="${prefix}-runs not-content" data-${prefix}-runs></div>`, ''];
  for (const f of repo.features.filter((x) => !x.data.stub)) {
    out.push(`### ${link('validation/status.md', f.path, f.data.title)} · ${placeOf(repo, f)}`, '');
    out.push('| Req | Priority | Checks | State |', '|---|---|---|---|');
    for (const r of f.requirements) {
      const checks = f.validation.filter((v) => v.reqs.includes(r.id) || v.reqs.includes('all'));
      const text = checks.map((c) => `${c.way}: ${escapeCell(c.way === 'unit test' ? `\`${c.check}\`` : c.check)}`).join('<br>') || '—';
      out.push(`| ${r.id} | ${r.priority} | ${text} | ${stateCell(r.id, prefix)} |`);
    }
    out.push('');
  }
  const stubs = repo.features.filter((x) => x.data.stub);
  if (stubs.length) {
    out.push('### Still to be written up', '', `${stubs.length} pages hold a place, a goal and consumers, and no requirement yet:`, '');
    out.push(stubs.map((f) => link('validation/status.md', f.path, f.data.title)).join(' · '), '');
  }
  return out.join('\n');
}

// ---------- tokens ----------

export function tokensCss(tokens, prefix = SITE.prefix) {
  const lines = [':root {'];
  for (const [name, value] of Object.entries(tokens.color ?? {})) lines.push(`  --${prefix}-color-${name}: ${value};`);
  for (const [role, colour] of Object.entries(tokens.role ?? {})) {
    if (!tokens.color?.[colour]) throw new Error(`role ${role} names unknown colour ${colour}`);
    lines.push(`  --${prefix}-${role}: var(--${prefix}-color-${colour});`);
  }
  for (const [name, value] of Object.entries(tokens.font ?? {})) lines.push(`  --${prefix}-font-${name}: ${value};`);
  for (const [name, t] of Object.entries(tokens.type ?? {})) {
    lines.push(`  --${prefix}-type-${name}-size: ${t.size};`, `  --${prefix}-type-${name}-line: ${t.line};`, `  --${prefix}-type-${name}-weight: ${t.weight};`);
  }
  lines.push('}');
  return `/* Written from brand/tokens.json by \`proofbook tokens\`. Do not edit. */\n${lines.join('\n')}\n`;
}

// ---------- a new page ----------

/**
 * Where a new page goes: `capability <slug>`, `feature <product>/[<part>/]<slug>` (the feature named as the studio
 * names it), `module <product>/<Module>` or `strategy <area>/<slug>`.
 */
export function pathForNew(kind, name, config = SITE_CONFIG) {
  const s = settingsOf(config);
  const P = s.P;
  const segments = String(name).split('/');
  const slugOk = (x) => SLUG.test(x) && x.length <= 40;
  const k = kindOfData(kind, s);
  if (k === 'capability') {
    if (segments.length !== 1 || !slugOk(name)) throw new Error('slug must be kebab-case, at most 40 characters');
    return `capabilities/${name}.md`;
  }
  if (k === 'feature') {
    if (segments.includes('modules')) throw new Error(`modules/ holds modules: new module <${P.one}>/<Module>`);
    if (segments.length < 2 || segments.length > 3 || !segments.every(slugOk)) {
      throw new Error(`a feature is named <${P.one}>/<slug> or <${P.one}>/<part>/<slug>, all kebab-case, the slug at most 40 characters`);
    }
    return `${P.dir}/${segments.join('/')}.md`;
  }
  if (k === 'module') {
    const [product, module, extra] = segments;
    if (!product || !module || extra !== undefined) throw new Error(`a module is named <${P.one}>/<Module>`);
    if (!SLUG.test(product)) throw new Error(`the ${P.one} must be kebab-case`);
    if (!MODULE.test(module) || module.length > 60) throw new Error('a module is named as the code names it, like ScoreBoard');
    return `${P.dir}/${product}/modules/${module}.md`;
  }
  if (k === 'strategy') {
    if (segments.length !== 2 || !segments.every(slugOk)) throw new Error('a strategy page is named <area>/<slug>, both kebab-case');
    return `strategy/${segments.join('/')}.md`;
  }
  throw new Error(`kind must be one of ${['capability', 'feature', 'module', ...(s.strategy ? ['strategy'] : [])].map(s.written).join(', ')}`);
}

/** Where a module's README is in the code repository, which says how it is built; empty when the studio names none. */
export const moduleReadmeUrl = (module, config = SITE_CONFIG) => (config.modules?.readme ? config.modules.readme.replace('{module}', module) : '');

function templateOf(kind, slug, config) {
  const s = settingsOf(config);
  const audience = s.AUDIENCES.length ? `\naudience: ${s.AUDIENCES[0]}` : '';
  const readme = moduleReadmeUrl(slug, config);
  return {
    capability: {
      consumers: `[${config.newPage.consumer}]`,
      extra: `${audience}\n${s.P.many}: []`,
      goal: 'What changes for the person when this works, and why it matters to them.',
      who: 'Who relies on it, in which situation, and what goes wrong for them without it.',
      how: `What the person sees and relies on, in the present tense, whichever ${s.P.one} shows it.`,
    },
    feature: {
      consumers: `[${config.newPage.consumer}]`,
      extra: '',
      goal: 'What changes for whoever uses it when this works, and why it matters.',
      who: 'Who relies on it, in which situation, and what goes wrong for them without it.',
      how: "What they see and rely on, in the present tense. Link the code's own spec for how it is built.",
    },
    module: {
      consumers: `[${config.newPage.moduleConsumer}]`,
      extra: '',
      goal: 'The one problem this module solves, and what the code that builds on it can count on.',
      who: 'The modules and products that build on it, and what each takes from it.',
      how: `The contract other code relies on, by role, in the present tense.${readme ? ` How it is built is [its README](${readme}).` : ''}`,
    },
    strategy: {
      consumers: '[follower]',
      extra: '',
      goal: 'What the marketing must achieve here, and why it matters.',
      who: 'Who it reaches, where they already are, and what they want from us.',
      how: 'How it is done, in the present tense: the channels, the message, the rhythm. Dated plans link in from marketing/.',
    },
  }[kind];
}

// A feature carries the version of its product it last changed in (structure.md, "The version of a product"): a new
// one is written with the version its product's overview names, where the studio keeps versions.
export function scaffold(kind, name, key, title, version = '1.0.0', config = SITE_CONFIG) {
  const s = settingsOf(config);
  const rel = pathForNew(kind, name, config);
  if (!KEY.test(key)) throw new Error('key must be 2-8 capitals or digits, starting with a capital');
  const k = kindOfData(kind, s);
  const slug = path.posix.basename(rel, '.md');
  const heading = k === 'module' ? slug : title ?? slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const t = templateOf(k, slug, config);
  const versionLine = k === 'feature' && config.featureVersions ? `\nversion: ${version ?? '1.0.0'}` : '';
  const sections = {
    Goal: t.goal,
    [s.KINDS[k].who]: t.who,
    [s.KINDS[k].how]: t.how,
    Requirements: `- **${key}-R1** (should · owner) The first thing that must be true.`,
    'Not part of it': 'None.',
    Decisions: 'None.',
    'How it is validated': '| Req | Way | Check |\n|---|---|---|',
  };
  const body = s.SECTIONS[k].map((name2) => `## ${name2}\n\n${sections[name2]}`).join('\n\n');
  const text = `---
title: ${JSON.stringify(heading)}
description: "One sentence: what it does, and for whom."
key: ${key}
kind: ${s.written(k)}${versionLine}
consumers: ${t.consumers}${t.extra}
retired: []
---

${body}
`;
  return { path: rel, text };
}
