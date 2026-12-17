// The web kit: everything a web product's extension needs that is the same for every web product. It serves or starts
// the app, opens it in a browser whose clock, randomness and network are held still, sends it input, pictures it and
// reads its layout. A product's own extension names its screens, flows and states, and nothing more.
//
//   import { webExtension } from '@oroi-games-studios/proofbook/kit-web';
//   export default webExtension({ name, version, app: { dir: 'app' }, subjects: { 'screen:list': { … } } });

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PROTOCOL, Refused, defineExtension } from '../core/extension.mjs';
import { readFaces, readLayout, readOffered, readWhole } from './page.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const PLANTED = '/__planted/';
const DEFAULT_SCREEN = { name: 'default', width: 1280, height: 720, scale: 100 };
const START_TIME = '2030-01-15T10:00:00Z';
const SETTLE = 500; // the product's clock moves on this many milliseconds after each input
const ACTION = 2000; // how long an input may look for its element

/** Serves a folder of built files, and the planted pages of the extension beside it. */
async function serveFolder(dir, planted) {
  const server = http.createServer((req, res) => {
    const asked = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const [base, rel] = planted && asked.startsWith(PLANTED) ? [planted, asked.slice(PLANTED.length)] : [dir, asked.slice(1)];
    let file = path.resolve(base, rel);
    if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    // An address with no file of its own is the app's to answer, as a single-page app's host does.
    if (!fs.existsSync(file) && !path.extname(file)) file = path.join(base, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }) };
}

async function startCommand({ command, url, cwd = '.' }, root) {
  const child = spawn(command[0], command.slice(1), { cwd: path.resolve(root, cwd), stdio: 'ignore', detached: process.platform !== 'win32' });
  let gone = null;
  child.once('error', (e) => { gone = e.message; });
  child.once('exit', (code) => { gone ??= `it ended (${code})`; });
  const close = async () => { try { if (process.platform === 'win32') child.kill(); else process.kill(-child.pid); } catch { /* gone already */ } };
  for (let i = 0; i < 240 && !gone; i += 1) {
    if (await fetch(url).then((r) => r.status < 500, () => false)) return { url: url.replace(/\/$/, ''), close };
    await new Promise((ok) => { setTimeout(ok, 250); });
  }
  await close();
  throw new Error(`the app did not start (${command.join(' ')}): ${gone ?? `nothing answered at ${url}`}`);
}

async function openBrowser() {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { throw new Error('the web kit drives a browser with Playwright: npm install --save-dev playwright, then npx playwright install chromium'); }
  const channel = process.env.PROOFBOOK_BROWSER; // "chrome", "msedge": a browser installed on this machine
  return chromium.launch({ ...(channel ? { channel } : {}), args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'] });
}

/** The element an input names: a selector, or { role, name }, { label }, { text }, { testId }. */
function locate(page, target) {
  if (typeof target === 'string') return page.locator(target);
  if (target?.role) return page.getByRole(target.role, { name: target.name, exact: true });
  if (target?.label) return page.getByLabel(target.label, { exact: true });
  if (target?.text) return page.getByText(target.text, { exact: true });
  if (target?.testId) return page.getByTestId(target.testId);
  throw new Refused(`no element is named by ${JSON.stringify(target)}`);
}

const INPUTS = {
  click: (page, target) => locate(page, target).click({ timeout: ACTION }),
  fill: (page, [target, text]) => locate(page, target).fill(text, { timeout: ACTION }),
  select: (page, [target, value]) => locate(page, target).selectOption(value, { timeout: ACTION }),
  press: (page, key) => page.keyboard.press(key),
  goto: (page, where, url) => page.goto(new URL(where, url).href),
  reload: (page) => page.reload(),
  wait: async () => {}, // the settling after it moves the product's clock on by `ms`
};

/**
 * An extension for one web product.
 *
 *   name, version   the extension's
 *   app             { dir } a folder of built files; { command, url } a server to start; or { url } one that runs
 *   planted         a folder of pages with faults planted in them, served under /__planted/ and never in the app
 *   settings        what a request may set on every subject: { language: ['en', 'fr'], scheme: ['light', 'dark'] }
 *   prepare         async ({ page, context, settings }) => …, before a subject opens: its data, its stand-ins
 *   allow           addresses outside the app a page may reach; every other is refused, and is an error
 *   subjects        by "<kind>:<name>": { path, states, script, settings, random, sources, group, test, outcome }
 *     states        by name: { set: async (page) => …, holds: async (page) => true or false }, or the holds alone
 *     script        the steps of a flow: [{ step, do: { click: … }, see: '<state>' }]
 *     random        true, or { words: ['milk'] }: random input may play it
 *     outcome       async (page) => 'win' | 'lose' | 'complete' | null, for a subject that ends by itself
 */
export function webExtension(product) {
  const { name, version, app, subjects, prepare, allow = [], settings: shared = {} } = product;
  for (const [field, value] of Object.entries({ name, version, app, subjects })) if (!value) throw new Error(`webExtension: name the ${field}`);
  let root = process.cwd();
  let site = null;
  let browser = null;
  let next = 1;
  const sessions = new Map();
  const statesOf = (s) => Object.entries(s.states ?? {}).map(([state, v]) => [state, typeof v === 'function' ? { holds: v } : v]);
  const sessionOf = (id) => sessions.get(id) ?? (() => { throw new Refused(`no session ${id}`); })();

  /** Lets the app finish what an input began: its requests answered, its timers run, on a clock that only we move. */
  async function settle(s, ms = SETTLE) {
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; s.waiting.size && i < 200; i += 1) await new Promise((ok) => { setTimeout(ok, 25); });
      await s.page.clock.runFor(round ? 50 : ms);
    }
    if (s.waiting.size) s.errors.push(`no answer within 5 s from ${[...s.waiting][0].url()}`);
  }

  async function stateOf(s) {
    const holds = [];
    for (const [state, { holds: test }] of statesOf(s.subject)) if (await test(s.page)) holds.push(state);
    const whole = await s.page.evaluate(readWhole);
    const errors = s.errors.splice(0);
    const outcome = s.subject.outcome ? await s.subject.outcome(s.page) : null;
    return { hash: crypto.createHash('sha256').update(whole).digest('hex').slice(0, 16), holds, outcome, errors, events: [], view: new URL(s.page.url()).pathname };
  }

  return defineExtension({
    async hello({ root: where }) {
      root = where;
      const planted = product.planted && path.resolve(root, product.planted);
      if (app.dir) {
        const dir = path.resolve(root, app.dir);
        if (!fs.existsSync(dir)) throw new Error(`no app at ${dir}: build it first`);
        site = await serveFolder(dir, planted);
      } else site = app.command ? await startCommand(app, root) : { url: app.url.replace(/\/$/, ''), close: async () => {} };
      browser = await openBrowser();
      return { protocol: PROTOCOL, name, version, engine: { name: 'Chromium', version: browser.version() }, reads: ['layout', 'faces'] };
    },

    async subjects() {
      return Object.entries(subjects).map(([id, s]) => {
        const [kind, ...rest] = id.split(':');
        return {
          kind, name: rest.join(':'), captures: s.captures ?? true, states: statesOf(s).map(([state]) => state), settings: { ...shared, ...s.settings },
          drivers: [...(s.script ? ['script'] : []), ...(s.random ? ['random'] : [])], sources: s.sources ?? [], group: s.group ?? null, test: s.test ?? false,
        };
      });
    },

    async start({ subject: id, settings = {}, screen, seed, purpose }) {
      const subject = subjects[id];
      if (!subject) throw new Refused(`no subject ${id}`);
      const size = screen ?? DEFAULT_SCREEN;
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, reducedMotion: 'reduce', timezoneId: 'UTC',
        locale: settings.language ?? 'en', colorScheme: settings.scheme ?? 'light', serviceWorkers: 'block',
      });
      const page = await context.newPage();
      const s = { id: `s${next++}`, page, context, subject, settings, seed, errors: [], waiting: new Set() };
      sessions.set(s.id, s);
      try {
        page.setDefaultTimeout(10_000);
        await page.route('**/*', (route) => {
          const url = route.request().url();
          if (url.startsWith(`${site.url}/`) || /^(data|blob):/.test(url) || allow.some((a) => url.startsWith(a))) return route.fallback();
          s.errors.push(`the page asked ${new URL(url).origin}, outside the app: give it a stand-in in prepare, or allow it`);
          return route.abort();
        });
        page.on('request', (r) => { if (r.resourceType() !== 'eventsource' && r.resourceType() !== 'websocket') s.waiting.add(r); });
        page.on('requestfinished', (r) => s.waiting.delete(r));
        page.on('requestfailed', (r) => s.waiting.delete(r));
        page.on('pageerror', (e) => s.errors.push(`the page threw: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource: net::ERR_FAILED')) s.errors.push(`the page logged: ${m.text()}`); });
        await page.clock.install({ time: new Date(START_TIME) });
        await page.addInitScript((n) => {
          let a = n >>> 0;
          Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
          let ids = 0;
          Object.defineProperty(crypto, 'randomUUID', { value: () => `00000000-0000-4000-8000-${String(ids++).padStart(12, '0')}` });
        }, seed ?? 1);
        if (size.scale && size.scale !== 100) await page.addInitScript((p) => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${p}%`; }), size.scale);
        if (prepare) await prepare({ page, context, settings, seed, url: site.url });
        await page.goto(new URL(subject.path ?? '/', `${site.url}/`).href);
        await page.clock.pauseAt(new Date(new Date(START_TIME).getTime() + 60_000));
        await page.evaluate(() => document.fonts.ready.then(() => null));
        await settle(s);
        if (settings.state !== undefined) {
          const found = statesOf(subject).find(([state]) => state === settings.state)?.[1];
          if (!found) throw new Refused(`${id} has no state "${settings.state}"`);
          // A state with no way to set it is one a flow reaches: a run may end there, and a picture cannot open on it.
          if (!found.set && purpose === 'capture') throw new Refused(`${id}: nothing sets out the state "${settings.state}": give it a set`);
          if (found.set && purpose === 'capture') { await found.set(page); await settle(s); }
        }
        return { session: s.id, state: await stateOf(s) };
      } catch (e) {
        sessions.delete(s.id);
        await context.close();
        throw e;
      }
    },

    async inputs({ session }) {
      const s = sessionOf(session);
      return { inputs: await s.page.evaluate(readOffered, s.subject.random?.words ?? ['milk']) };
    },

    async apply({ session, input }) {
      const s = sessionOf(session);
      const [kind, ...more] = Object.keys(input ?? {});
      if (!Object.hasOwn(INPUTS, kind ?? '') || more.length) throw new Refused(`${JSON.stringify(input)} is no input: one of ${Object.keys(INPUTS).join(', ')}`);
      try {
        await INPUTS[kind](s.page, input[kind], `${site.url}/`);
      } catch (e) {
        if (e instanceof Refused || e.name === 'TimeoutError' || /strict mode/.test(e.message)) throw new Refused(`could not ${kind} ${JSON.stringify(input[kind])}: ${/strict mode/.test(e.message) ? 'more than one element answers to it' : 'it is not there, or cannot be used'}`);
        throw e;
      }
      await settle(s, kind === 'wait' ? Number(input.wait) : SETTLE);
      return { state: await stateOf(s) };
    },

    async script({ subject }) { return { steps: subjects[subject]?.script ?? [] }; },

    async capture({ session, file }) {
      const { page } = sessionOf(session);
      // Now and then Chromium cannot draw when asked, most of all on a machine with no graphics card. The page stands
      // still, so asking again gives the picture it would have given. Any other error is told as it is.
      for (let tries = 1; ; tries += 1) {
        try {
          await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
          return { pixelRatio: 1 };
        } catch (e) {
          if (tries === 4 || !/Unable to capture screenshot/.test(e.message)) throw e;
          await new Promise((ok) => { setTimeout(ok, 250 * tries); });
        }
      }
    },

    async layout({ session }) {
      const { page, context } = sessionOf(session);
      const layout = await page.evaluate(readLayout);
      const faces = await readFaces(page, context);
      for (const e of layout.elements) if (faces.has(e.id)) e.faces = faces.get(e.id);
      return layout;
    },

    async end({ session }) {
      const s = sessionOf(session);
      sessions.delete(session);
      await s.context.close();
    },

    async shutdown() {
      await browser?.close();
      await site?.close();
    },
  });
}
