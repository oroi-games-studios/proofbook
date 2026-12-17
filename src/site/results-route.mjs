// /results/ on the dev server: the test runs on S3 (or a local folder), read with the developer's own AWS profile.
// A hosted site serves the same path from CloudFront onto the same S3 prefix, so a page reads results one way
// wherever it runs. Only a GET of a plain path under the results root is answered: a .json anywhere under it, or a
// .png under a run's artifacts. Nothing is written.

import { resultsBytesGetter, resultsGetter, resultsSource, safePicturePath, safeResultsPath } from '../docs/s3.mjs';

const FRESH_MS = { 'latest.json': 15_000 };
const KEEP_MS = 10 * 60_000; // a run's files never change once published
const PICTURE_CACHE_BYTES = 128 * 1024 * 1024; // the pictures kept in memory, the oldest dropped first
const PICTURE_MAX_AGE = 365 * 24 * 60 * 60; // a published run's pictures never change: the browser keeps them

const missing = (e) => /\(404\)|Not Found|does not exist|ENOENT/i.test(e.message);

/**
 * A connect middleware for /results/. Tests inject `getter`, which gives a .json file's JSON, and `getBytes`, which
 * gives a picture's bytes; both read the results source otherwise.
 */
export function resultsMiddleware(root, getter = null, getBytes = null) {
  const source = getter && getBytes ? null : resultsSource(root);
  const getJson = getter ?? resultsGetter(source);
  const bytes = getBytes ?? resultsBytesGetter(source);
  const cache = new Map();
  const pictures = new Map();
  let pictureBytes = 0;
  const keepPicture = (rel, buf) => {
    if (buf.length > PICTURE_CACHE_BYTES) return;
    pictures.set(rel, buf);
    pictureBytes += buf.length;
    for (const [k, v] of pictures) {
      if (pictureBytes <= PICTURE_CACHE_BYTES) break;
      pictures.delete(k);
      pictureBytes -= v.length;
    }
  };
  return async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/results/')) return next();
    let asked;
    try {
      asked = decodeURIComponent(url.pathname.slice('/results/'.length));
    } catch {
      asked = '';
    }
    const rel = safeResultsPath(asked);
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET' || !rel) return send(400, { error: 'not a results file' });

    if (rel.endsWith('.png')) {
      if (!safePicturePath(rel)) return send(400, { error: "not a picture of a run's artifacts" });
      const sendPicture = (buf) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('Cache-Control', `public, max-age=${PICTURE_MAX_AGE}, immutable`);
        res.end(buf);
      };
      const kept = pictures.get(rel);
      if (kept) return sendPicture(kept);
      try {
        const buf = await bytes(rel);
        keepPicture(rel, buf);
        return sendPicture(buf);
      } catch (e) {
        return send(missing(e) ? 404 : 502, { error: e.message.split('\n')[0] });
      }
    }

    if (!rel.endsWith('.json')) return send(400, { error: 'not a results file' });
    const hit = cache.get(rel);
    if (hit && Date.now() - hit.at < (FRESH_MS[rel] ?? KEEP_MS)) return send(200, hit.json);
    try {
      const json = await getJson(rel);
      cache.set(rel, { at: Date.now(), json });
      return send(200, json);
    } catch (e) {
      return send(missing(e) ? 404 : 502, { error: e.message.split('\n')[0] });
    }
  };
}

/** The Astro integration that mounts it on the dev server. */
export function resultsRoute(root) {
  return {
    name: 'proofbook-results',
    hooks: {
      'astro:server:setup': ({ server }) => server.middlewares.use(resultsMiddleware(root)),
    },
  };
}
