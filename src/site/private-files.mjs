// The questions, proposals, research notes and boards lie beside the pages, in the folder a dev server runs in, and it
// hands out a file of that folder to whoever asks for it by its path. These it never does. The canvas alone shows them,
// and only on the computer the pages are kept on (canvas-route.mjs).
//
// Vite's own list of files it does not serve is not enough: a request that asks for a file as a script or a style is
// answered by the plugin that reads such files, and that one looks at no list. So a request is refused by which file
// it leads to, in whatever form it is written, and no plugin is given such a file to read.

import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE_DIRS } from '../docs/cards.mjs';
import { readSiteConfig, settingsOf } from '../docs/lib.mjs';

/** The folders kept from everyone here. One that a site names among its pages is published by the site itself. */
const privateDirs = (root) => { const { SITE_ROOTS } = settingsOf(readSiteConfig(root)); return PRIVATE_DIRS.filter((d) => !SITE_ROOTS.includes(d)); };

/** Vite's list of what it serves nobody by its own address: its usual one, and these folders. */
export function neverServed(root) {
  const plain = path.resolve(root).split(path.sep).join('/').replace(/[()[\]{}!*+@?|\\]/g, '?');
  return ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', ...privateDirs(root).flatMap((d) => [`${plain}/${d}`, `${plain}/${d}/**`])];
}

/** Where a path leads once every link in it is followed and every name is spelt as the disk has it, there or not. */
function realPath(file) {
  let at = file;
  let rest = '';
  for (;;) {
    try { return path.join(fs.realpathSync.native(at), rest); } catch { /* not there: its folder may be */ }
    if (path.dirname(at) === at) return file;
    rest = path.join(path.basename(at), rest);
    at = path.dirname(at);
  }
}
const spelt = process.platform === 'darwin' ? (p) => p.toLowerCase() : (p) => p; // path.relative does it on Windows
function isIn(dir, file) {
  const to = path.relative(spelt(dir), spelt(file));
  return to !== '..' && !to.startsWith(`..${path.sep}`) && !path.isAbsolute(to);
}

/** Says of a file's path whether it leads into one of these folders. It answers the same for one that is not there. */
export function privateFile(root) {
  const base = path.resolve(root);
  const dirs = privateDirs(root).flatMap((d) => [path.join(base, d), path.join(realPath(base), d)]);
  return (file) => {
    const full = path.resolve(base, file);
    // A share of this computer is another way to its own folders, which nothing here goes by.
    if (process.platform === 'win32' && /^[\\/]{2}/.test(full) && !/^[\\/]{2}/.test(base)) return true;
    const real = realPath(full);
    return dirs.some((d) => isIn(d, full) || isIn(d, real) || isIn(realPath(d), real));
  };
}

/** Every file an address may lead to: by its path from the site's root, by its full path, or named in its query. */
export function filesAsked(root, address) {
  const [at, ...query] = String(address).split('?');
  const found = new Set();
  for (let words of [at, ...new URLSearchParams(query.join('?')).values()]) {
    for (let i = 0; i < 4; i++) {
      // What stands before the path: another site's name, and Vite's own marks for a file or a module by its path.
      const file = words.replace(/\\/g, '/').replace(/^[a-z][a-z0-9+.-]+:\/\/[^/]*/i, '').replace(/^.*\/@(?:fs|id)\//, '/').replace(/^\/?(?:__x00__|\0)/, '/').replace(/\0/g, '');
      found.add(path.join(root, file));
      const full = file.replace(/^\/+(?=[a-z]:)/i, '');
      if (path.isAbsolute(full)) found.add(path.resolve(full));
      let plain = words;
      try { plain = decodeURIComponent(words); } catch { /* as it is written */ }
      if (plain === words) break;
      words = plain;
    }
  }
  return [...found];
}

/** The Vite plugin that keeps these folders from everyone. */
export function privateFiles(root) {
  const isPrivate = privateFile(root);
  const leadsThere = (address) => filesAsked(root, address).some(isPrivate);
  // The mockups are served from the site's root, so one of them may lie under a folder of the same name.
  const drawn = path.join(root, 'mockups');
  const isMockup = (at) => { const file = path.join(drawn, at); return isIn(drawn, file) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true; };
  /** Whether the canvas answers for an address itself, and says there who may have what. */
  const isCanvas = (at) => at === '/canvas' || at.startsWith('/canvas/');
  const isElsewhere = (address) => { try { const at = new URL(address, 'http://localhost').pathname; return isCanvas(at) || isMockup(decodeURIComponent(at)); } catch { return false; } };
  return {
    name: 'proofbook-private-files',
    enforce: 'pre',
    config: () => ({ server: { fs: { deny: neverServed(root) } } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const address = req.originalUrl ?? req.url;
        if (!leadsThere(address) || isElsewhere(address)) return next();
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end('There is no such page.');
      });
    },
    // The one place every file passes that a plugin is asked to read, however it was asked for.
    load(id) {
      if (leadsThere(id)) throw new Error('This file is shown on the canvas alone.');
      return null;
    },
  };
}
