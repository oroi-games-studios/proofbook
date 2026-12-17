// Lookbook: pictures one subject for one request, on each screen and in each language or scheme it asks for, and
// checks what was drawn.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readState } from './connect.mjs';
import { layoutChecks, markPicture, pixelChecks, readPng, smallPicture } from './checks.mjs';
import { seedOf } from './random.mjs';

const DEFAULT_SCREEN = { name: 'default', width: 1280, height: 720, scale: 100 };
const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '-');

/** The screens a request is pictured on: those it names, every one the product supports, its resolution, or a default. */
export function screensOf(request, screens = []) {
  const { screens: asked, resolution } = request.settings ?? {};
  if (asked === 'supported') {
    if (!screens.length) throw new Error(`${request.product} names no screens (screens: on its overview)`);
    return screens;
  }
  if (asked !== undefined) {
    return [].concat(asked).map((n) => screens.find((s) => s.name === n) ?? (() => { throw new Error(`${request.product} supports no screen "${n}"`); })());
  }
  if (resolution !== undefined) {
    const m = /^(\d+)x(\d+)$/.exec(String(resolution));
    if (!m) throw new Error(`resolution "${resolution}" reads <width>x<height>`);
    return [{ name: String(resolution), width: Number(m[1]), height: Number(m[2]), scale: 100 }];
  }
  return [screens[0] ?? DEFAULT_SCREEN];
}

/** Every setting given as a list makes a capture for each value. */
export function settingsSets(settings) {
  const { screens, resolution, ...rest } = settings ?? {};
  return Object.entries(rest).reduce((sets, [k, v]) => (Array.isArray(v) ? sets.flatMap((s) => v.map((x) => ({ ...s, [k]: x }))) : sets.map((s) => ({ ...s, [k]: v }))), [{}]);
}

async function captureOne(extension, request, subject, { screen, settings, name, dir, look }) {
  const capture = { name, screen: screen.name, settings, checks: [], review: [], files: [] };
  const check = (rule, pass, detail) => capture.checks.push({ rule, pass, detail });
  const file = path.join(dir, `${name}.png`);
  let session = null;
  try {
    const seed = request.settings?.seed ?? seedOf(request.fingerprint);
    const answer = await extension.call('start', { subject: subject.id, settings, screen, seed, purpose: 'capture' });
    session = answer?.session;
    if (!session) throw new Error(`${extension.hello.name}: start gives a session`);
    const state = readState(answer.state, extension.hello.name);
    if (state.errors.length) check('no error', false, state.errors[0]);
    if (settings.state !== undefined) check(`state ${settings.state}`, state.holds.includes(settings.state), state.holds.includes(settings.state) ? 'reached' : `the subject is not in the state "${settings.state}"`);
    else capture.review.push('the moment: the request names no state, so nothing measures that the picture shows it');
    const shot = await extension.call('capture', { session, file, screen });
    if (!fs.existsSync(file)) throw new Error(`${extension.hello.name}: capture wrote no picture`);
    const ratio = shot?.pixelRatio ?? 1;
    const png = readPng(file);
    const found = pixelChecks(png, { look, allow: request.allow, expected: { width: Math.round(screen.width * ratio), height: Math.round(screen.height * ratio) } });
    const needsLayout = request.text !== undefined || request.notText !== undefined;
    let interfaceChecks = { checks: [], review: [] };
    if (extension.hello.reads?.includes('layout')) {
      interfaceChecks = layoutChecks(await extension.call('layout', { session }), { screen, request, look });
    } else {
      if (needsLayout) check('text', false, `${extension.hello.name} cannot read the words on screen`);
      interfaceChecks.review.push('off screen, safe area, overlap, cut off, too small, stretched, type: not measured, the extension cannot read the layout');
    }
    const boxes = [];
    for (const [r, set] of [[1, found], [ratio, interfaceChecks]]) {
      for (const { boxes: marks = [], ...c } of set.checks) {
        capture.checks.push(c);
        if (!c.pass) boxes.push(...marks.map((b) => (r === 1 ? b : { x: b.x * r, y: b.y * r, width: b.width * r, height: b.height * r })));
      }
      capture.review.push(...set.review);
    }
    smallPicture(png, path.join(dir, `${name}.small.png`));
    if (boxes.length) markPicture(png, boxes, 1, path.join(dir, `${name}.marked.png`));
    for (const suffix of ['', '.small', '.marked']) {
      const f = path.join(dir, `${name}${suffix}.png`);
      if (!fs.existsSync(f)) continue;
      const bytes = fs.readFileSync(f);
      const size = suffix === '.small' ? readPng(f) : png;
      capture.files.push({ file: path.basename(f), bytes: bytes.length, width: size.width, height: size.height, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
    }
  } catch (e) {
    check('captured', false, e.message.split('\n')[0]);
  } finally {
    if (session) await extension.call('end', { session }).catch(() => {});
  }
  capture.pass = capture.checks.every((c) => c.pass);
  return capture;
}

/** Every capture one subject needs for one request. */
export async function pictureSubject(extension, request, subject, { dir, screens, look = {} }) {
  fs.mkdirSync(dir, { recursive: true });
  const captures = [];
  for (const screen of screensOf(request, screens)) {
    for (const settings of settingsSets(request.settings)) {
      const { seed, state, count, group, ...told } = settings;
      const moment = Array.isArray(request.settings?.state) ? [state] : [];
      const name = [subject.name, screen.name, ...moment, ...Object.values(told)].map(safeName).join('_');
      captures.push({ subject: subject.id, ...await captureOne(extension, request, subject, { screen, settings, name, dir, look }) });
    }
  }
  return captures;
}
