// What an extension is, and how a program written in JavaScript offers one.
//
// An extension is an object of async methods (docs/protocol.md lists them). The core calls it in the same process when
// proofbook.config.json names a module, or over a line of JSON per message when it names a command, so an extension may
// be written in any language. Both ways carry the same calls.

import net from 'node:net';
import readline from 'node:readline';

export const PROTOCOL = 1;
/** Every extension answers these. */
export const REQUIRED = ['hello', 'subjects', 'start', 'end'];
/** And these, where its hello or its subject list says that it can. */
export const OPTIONAL = ['inputs', 'apply', 'copy', 'capture', 'layout', 'line', 'script', 'shutdown'];
export const METHODS = [...REQUIRED, ...OPTIONAL];

/** An error the extension means: the input is not allowed, the subject is not known. Any other error is a crash. */
export class Refused extends Error {
  constructor(message) {
    super(message);
    this.name = 'Refused';
    this.code = 'refused';
  }
}

/** Checks an extension written in JavaScript has what every extension needs, and returns it. */
export function defineExtension(extension) {
  const missing = REQUIRED.filter((m) => typeof extension[m] !== 'function');
  if (missing.length) throw new Error(`an extension answers ${REQUIRED.join(', ')}: this one has no ${missing.join(', ')}`);
  return extension;
}

/** Serves an extension over standard input and output, or over the socket the core names in PROOFBOOK_PORT. */
export function serveExtension(extension) {
  const port = process.env.PROOFBOOK_PORT;
  const socket = port ? net.connect(Number(port), '127.0.0.1') : null;
  const out = socket ?? process.stdout;
  if (socket) socket.write(`${JSON.stringify({ token: process.env.PROOFBOOK_TOKEN })}\n`);
  let queue = Promise.resolve();
  readline.createInterface({ input: socket ?? process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    const { id, method, params } = JSON.parse(line);
    queue = queue.then(async () => {
      let reply;
      try {
        if (!METHODS.includes(method) || typeof extension[method] !== 'function') throw Object.assign(new Error(`no method ${method}`), { code: 'no-method' });
        reply = { id, result: (await extension[method](params ?? {})) ?? null };
      } catch (e) {
        reply = { id, error: { code: e.code ?? 'crash', message: e.message } };
      }
      out.write(`${JSON.stringify(reply)}\n`);
      if (method === 'shutdown') socket?.end();
    });
  });
}
