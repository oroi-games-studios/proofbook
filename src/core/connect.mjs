// Connects to an extension, checks what it says about itself, and calls it with a time limit.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { METHODS, PROTOCOL, REQUIRED } from './extension.mjs';

const CALL_LIMIT = 60_000;
const SDK = fileURLToPath(new URL('../../sdk', import.meta.url)); // helpers for extensions in other languages

class ExtensionError extends Error {
  constructor(name, method, { code, message }) {
    super(code === 'refused' ? message : `${name}: ${method} failed: ${message}`);
    this.code = code;
    this.refused = code === 'refused';
  }
}

const within = (promise, ms, what) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(`${what} did not answer within ${ms / 1000} s`), { code: 'timeout' })), ms); }),
  ]).finally(() => clearTimeout(timer));
};

/** An extension in this process: a module whose default export is the extension, or a function that gives it. */
async function moduleTransport(spec, root) {
  const loaded = await import(pathToFileURL(path.resolve(root, spec.module)).href);
  const extension = typeof loaded.default === 'function' ? await loaded.default({ root }) : loaded.default;
  if (!extension) throw new Error(`${spec.module} has no default export: export the extension`);
  return {
    has: (m) => typeof extension[m] === 'function',
    call: async (method, params) => {
      if (typeof extension[method] !== 'function') throw Object.assign(new Error(`no method ${method}`), { code: 'no-method' });
      // Through JSON, as over a line, so a module never passes what another language's extension could not.
      const result = await extension[method](JSON.parse(JSON.stringify(params)));
      return result === undefined ? null : JSON.parse(JSON.stringify(result));
    },
    close: async () => {},
  };
}

/** An extension in a program of its own, over standard input and output, or a local socket (`transport: "socket"`). */
async function commandTransport(spec, root) {
  const [command, ...args] = spec.command;
  const bySocket = spec.transport === 'socket';
  const token = crypto.randomBytes(16).toString('hex');
  const server = bySocket ? net.createServer() : null;
  if (server) await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  const child = spawn(command, args, {
    cwd: path.resolve(root, spec.cwd ?? '.'),
    env: { ...process.env, PROOFBOOK_SDK: SDK, ...spec.env, ...(server ? { PROOFBOOK_PORT: String(server.address().port), PROOFBOOK_TOKEN: token } : {}) },
    stdio: [bySocket ? 'ignore' : 'pipe', bySocket ? 'ignore' : 'pipe', 'pipe'],
  });
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-4000); });
  const waiting = new Map();
  let gone = null;
  const stopAll = (why) => {
    gone = why;
    for (const { no } of waiting.values()) no(Object.assign(new Error(why), { code: 'gone' }));
    waiting.clear();
  };
  const ended = new Promise((ok) => {
    child.once('error', (e) => { stopAll(`${command} did not start: ${e.message}`); ok(); });
    child.once('exit', (code) => { stopAll(`${command} ended (${code})${log ? `: ${log.trim().split('\n').slice(-3).join(' | ')}` : ''}`); ok(); });
  });
  const onLine = (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { stopAll(`${command} wrote a line that is no message: ${line.slice(0, 120)} (write logs to standard error)`); child.kill(); return; }
    const w = waiting.get(message.id);
    if (!w) return;
    waiting.delete(message.id);
    if (message.error) w.no(Object.assign(new Error(message.error.message), { code: message.error.code }));
    else w.ok(message.result ?? null);
  };
  let out = child.stdin;
  let socket = null;
  if (server) {
    try {
      socket = await within(new Promise((ok, no) => {
        ended.then(() => no(new Error(gone)));
        server.on('connection', (s) => {
          let known = false;
          const lines = readline.createInterface({ input: s });
          s.on('error', () => {});
          lines.on('line', (line) => {
            if (known) { onLine(line); return; }
            let hello = {};
            try { hello = JSON.parse(line); } catch { /* not ours */ }
            if (hello.token !== token) { s.destroy(); return; }
            known = true;
            ok(s);
          });
        });
      }), spec.startWithin ?? CALL_LIMIT, command);
    } catch (e) {
      child.kill();
      server.close();
      throw e;
    }
    out = socket;
  } else {
    child.stdin.on('error', () => {});
    readline.createInterface({ input: child.stdout }).on('line', onLine);
  }
  let next = 1;
  return {
    has: null,
    call: (method, params) => new Promise((ok, no) => {
      if (gone) { no(Object.assign(new Error(gone), { code: 'gone' })); return; }
      const id = next++;
      waiting.set(id, { ok, no });
      out.write(`${JSON.stringify({ id, method, params })}\n`);
    }),
    close: async () => {
      socket?.end();
      if (!bySocket) child.stdin.end();
      await within(ended, 3000, command).catch(() => child.kill());
      server?.close();
    },
  };
}

/** Connects, greets and reads the subject list. `spec` is one entry of a product's `extensions`. */
export async function connect(spec, { root, product, limit = CALL_LIMIT }) {
  const transport = spec.extension
    ? { has: (m) => typeof spec.extension[m] === 'function', call: async (m, p) => (await spec.extension[m]?.(p)) ?? null, close: async () => {} }
    : spec.module ? await moduleTransport(spec, root) : await commandTransport(spec, root);
  let name = spec.module ?? spec.command?.join(' ') ?? 'the extension';
  const call = async (method, params = {}, ms = limit) => {
    if (!METHODS.includes(method)) throw new Error(`no method ${method}`);
    try {
      return await within(transport.call(method, params), ms, `${name}: ${method}`);
    } catch (e) {
      throw new ExtensionError(name, method, e);
    }
  };
  const close = async () => {
    await call('shutdown', {}, 5000).catch(() => {});
    await transport.close();
  };
  try {
    if (transport.has) {
      const missing = REQUIRED.filter((m) => !transport.has(m));
      if (missing.length) throw new Error(`${name} answers no ${missing.join(', ')}`);
    }
    const hello = await call('hello', { protocol: PROTOCOL, product, root });
    if (hello?.protocol !== PROTOCOL) throw new Error(`${name} speaks protocol ${hello?.protocol ?? '(none)'}, and this core speaks ${PROTOCOL}`);
    if (!hello.name || !hello.version) throw new Error(`${name}: hello names the extension and its version`);
    name = hello.name;
    const subjects = await call('subjects');
    if (!Array.isArray(subjects)) throw new Error(`${name}: subjects is a list`);
    return { hello, subjects: subjects.map(readSubject), call, close, spec };
  } catch (e) {
    await close();
    throw e;
  }
}

function readSubject(s) {
  if (!s?.kind || !s?.name) throw new Error(`a subject has a kind and a name: ${JSON.stringify(s)}`);
  return {
    captures: false, drivers: [], states: [], settings: {}, events: [], sources: [], group: null, test: false, ...s, id: `${s.kind}:${s.name}`,
  };
}

/** What every call that moves a subject answers with, checked and with what it left out filled in. */
export function readState(s, name = 'the extension') {
  if (!s || typeof s.hash !== 'string' || !s.hash) throw new Error(`${name} gave a state with no hash`);
  const list = (k) => {
    if (s[k] !== undefined && !Array.isArray(s[k])) throw new Error(`${name}: a state's ${k} is a list`);
    return s[k] ?? [];
  };
  return { hash: s.hash, holds: list('holds'), outcome: s.outcome ?? null, events: list('events'), errors: list('errors').map(String), view: s.view ?? null };
}
