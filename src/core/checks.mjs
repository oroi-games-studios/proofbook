// Lookbook's checks: what is measured on a picture. Each gives { rule, pass, detail, boxes } or, where nothing can be
// measured, an entry for a person to review. A rule that was not measured is never reported as passed.

import fs from 'node:fs';
import { PNG } from 'pngjs';

export const readPng = (file) => PNG.sync.read(fs.readFileSync(file));
const hexOf = (v) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(v));
  if (!m) throw new Error(`"${v}" is no colour: write #rrggbb`);
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const percent = (v) => (typeof v === 'number' ? v : Number(String(v).replace('%', '')) / 100);
const round = (n) => Math.round(n * 100) / 100;
const sizeOf = (text) => /^(\d+)x(\d+)$/.exec(String(text))?.slice(1).map(Number);

/** Every colour of a picture with how many pixels it has and where the first one is. */
function coloursOf(png) {
  const colours = new Map();
  for (let i = 0, p = 0; i < png.data.length; i += 4, p += 1) {
    const key = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2];
    const c = colours.get(key);
    if (c) c.n += 1; else colours.set(key, { n: 1, at: p });
  }
  return colours;
}
const rgb = (key) => [key >> 16, (key >> 8) & 255, key & 255];
const hex = (key) => `#${key.toString(16).padStart(6, '0')}`;

/** How far a colour is from the line between two others: a blend of the two, as an edge is drawn, is on it. */
function fromBlend(c, a, b) {
  const ab = b.map((v, i) => v - a[i]);
  const length = ab.reduce((s, v) => s + v * v, 0);
  const t = length ? Math.max(0, Math.min(1, c.reduce((s, v, i) => s + (v - a[i]) * ab[i], 0) / length)) : 0;
  return Math.hypot(...c.map((v, i) => v - (a[i] + t * ab[i])));
}

function palette(png, look, colours) {
  const exact = look.pixelGrid !== undefined;
  const allowed = look.palette.map(hexOf);
  const share = percent(look.paletteOutside ?? (exact ? 0 : 0.01));
  const total = png.width * png.height;
  let outside = 0;
  let worst = null;
  for (const [key, { n, at }] of colours) {
    const c = rgb(key);
    const inside = allowed.some((a) => Math.hypot(...c.map((v, i) => v - a[i])) <= (exact ? 0 : 3))
      || (!exact && allowed.some((a, i) => allowed.slice(i + 1).some((b) => fromBlend(c, a, b) <= 6)));
    if (inside) continue;
    outside += n;
    if (!worst || n > worst.n) worst = { n, key, at };
  }
  const pass = outside / total <= share;
  return {
    rule: 'palette', pass, detail: pass ? `${round((outside / total) * 100)}% outside the palette` : `${round((outside / total) * 100)}% of the picture is outside the palette (at most ${round(share * 100)}%), most of it ${hex(worst.key)}`,
    boxes: pass ? [] : [boxOfColour(png, worst.key)],
  };
}

function boxOfColour(png, key) {
  let [x0, y0, x1, y1] = [png.width, png.height, 0, 0];
  for (let i = 0, p = 0; i < png.data.length; i += 4, p += 1) {
    if (((png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2]) !== key) continue;
    const x = p % png.width;
    const y = (p / png.width) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

function pixelGrid(png, { size, scale }) {
  const [w, h] = sizeOf(size) ?? [];
  if (png.width !== w * scale || png.height !== h * scale) return { rule: 'pixel grid', pass: false, detail: `the picture is ${png.width}x${png.height}, and a ${size} grid at ${scale}x is ${w * scale}x${h * scale}`, boxes: [] };
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const i = (y * png.width + x) * 4;
      const o = ((y - (y % scale)) * png.width + (x - (x % scale))) * 4;
      if (png.data[i] !== png.data[o] || png.data[i + 1] !== png.data[o + 1] || png.data[i + 2] !== png.data[o + 2]) {
        const [bx, by] = [x - (x % scale), y - (y % scale)];
        return { rule: 'pixel grid', pass: false, detail: `the art pixel at ${bx / scale},${by / scale} is not one colour`, boxes: [{ x: bx, y: by, width: scale, height: scale }] };
      }
    }
  }
  return { rule: 'pixel grid', pass: true, detail: `every art pixel is a whole ${scale}x block`, boxes: [] };
}

const LOOK_MEASURED = ['palette', 'paletteOutside', 'reserved', 'pixelGrid', 'transparency', 'faces'];

/** The checks of the pixels alone, which need nothing from the extension but the picture. */
export function pixelChecks(png, { look = {}, expected = null, allow = {} } = {}) {
  const checks = [];
  const review = [];
  if (expected) {
    const pass = png.width === expected.width && png.height === expected.height;
    checks.push({ rule: 'size', pass, detail: pass ? `${png.width}x${png.height}` : `the picture is ${png.width}x${png.height}, and the request asks for ${expected.width}x${expected.height}`, boxes: [] });
  }
  const colours = coloursOf(png);
  checks.push({ rule: 'not blank', pass: colours.size > 1, detail: colours.size > 1 ? `${colours.size} colours` : `the whole picture is ${hex([...colours.keys()][0])}`, boxes: [] });
  if (Array.isArray(look.palette)) checks.push(palette(png, look, colours));
  else if (look.palette !== undefined) review.push(`palette: not measured, "${JSON.stringify(look.palette)}" is no list of colours`);
  for (const r of look.reserved ?? []) {
    if (!r.hex || (allow.colours ?? []).includes(r.name)) continue;
    const [a, b, c] = hexOf(r.hex);
    const key = (a << 16) | (b << 8) | c;
    const n = colours.get(key)?.n ?? 0;
    checks.push({ rule: `reserved colour ${r.name}`, pass: !n, detail: n ? `${n} pixels of ${r.hex}, which this picture is not allowed` : 'not in the picture', boxes: n ? [boxOfColour(png, key)] : [] });
  }
  if (look.pixelGrid) checks.push(pixelGrid(png, look.pixelGrid));
  if (look.transparency === 'none') {
    let n = 0;
    for (let i = 3; i < png.data.length; i += 4) if (png.data[i] !== 0 && png.data[i] !== 255) n += 1;
    checks.push({ rule: 'transparency', pass: !n, detail: n ? `${n} half-transparent pixels` : 'none half transparent', boxes: [] });
  }
  for (const key of Object.keys(look).filter((k) => !LOOK_MEASURED.includes(k))) review.push(`${key}: not measured by this version`);
  return { checks, review };
}

const nameOf = (e) => e.text?.slice(0, 40) || e.name || e.id || e.kind;
const listed = (found) => found.slice(0, 3).map(nameOf).map((n) => `"${n}"`).join(', ') + (found.length > 3 ? ` and ${found.length - 3} more` : '');
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

function safeArea(safe) {
  if (typeof safe === 'number') return { top: safe, right: safe, bottom: safe, left: safe };
  return { top: 0, right: 0, bottom: 0, left: 0, ...safe };
}

/** The checks of the interface, on the elements the extension reads from its layout. Boxes are in the screen's pixels. */
export function layoutChecks(layout, { screen, request = {}, look = {} }) {
  const { elements = [] } = layout;
  const checks = [];
  const add = (rule, found, words, good) => checks.push({ rule, pass: !found.length, detail: found.length ? `${words}: ${listed(found)}` : good, boxes: found.map((e) => e.box) });
  const free = request.allow?.offScreen ?? [];
  const isFree = (e) => [e.id, e.name, e.role].some((x) => x && free.includes(x));
  const texts = elements.filter((e) => e.kind === 'text');
  const used = elements.filter((e) => e.kind === 'text' || e.kind === 'control');
  const { width, height } = screen;
  add('off screen', elements.filter((e) => !isFree(e) && (
    (!e.scroll?.includes('x') && (e.box.x < -1 || e.box.x + e.box.width > width + 1))
    || (!e.scroll?.includes('y') && (e.box.y < -1 || e.box.y + e.box.height > height + 1)))), 'partly outside the picture', 'every element is inside the picture');
  if (screen.safe !== undefined) {
    const s = safeArea(screen.safe);
    add('safe area', used.filter((e) => !isFree(e) && (e.box.x < s.left || e.box.x + e.box.width > width - s.right
      || (!e.scroll?.includes('y') && (e.box.y < s.top || e.box.y + e.box.height > height - s.bottom)))), 'outside the safe area', 'text and controls are inside the safe area');
  }
  const over = [];
  used.forEach((a, i) => used.slice(i + 1).forEach((b) => {
    if (a.kind === 'control' && b.kind === 'control') return;
    if (a.in === b.id || b.in === a.id || (a.in && a.in === b.in && a.box.y === b.box.y && a.text === b.text)) return;
    const w = Math.min(a.box.x + a.box.width, b.box.x + b.box.width) - Math.max(a.box.x, b.box.x);
    const h = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
    if (w > 2 && h > 2) over.push(a, b);
  }));
  add('overlap', [...new Set(over)], 'drawn over each other', 'no text or control overlaps another');
  add('cut off', texts.filter((e) => e.clipped), 'text is cut off', 'no text is cut off');
  if (screen.minText !== undefined) add('too small', texts.filter((e) => e.size !== undefined && e.size < screen.minText), `text smaller than ${screen.minText} px`, `no text under ${screen.minText} px`);
  add('stretched', elements.filter((e) => e.kind === 'image' && e.natural?.width && Math.abs((e.box.width / e.box.height) / (e.natural.width / e.natural.height) - 1) > 0.02), 'drawn at a ratio it was not made for', 'no image is stretched');
  const all = squash(elements.filter((e) => e.text).map((e) => e.text).join(' '));
  for (const t of [].concat(request.text ?? [])) {
    const pass = elements.some((e) => e.text && squash(e.text).includes(squash(t))) || all.includes(squash(t));
    checks.push({ rule: `shows "${t}"`, pass, detail: pass ? 'on screen' : 'not on screen', boxes: [] });
  }
  for (const t of [].concat(request.notText ?? [])) {
    const found = elements.filter((e) => e.text && squash(e.text).includes(squash(t)));
    checks.push({ rule: `does not show "${t}"`, pass: !found.length && !all.includes(squash(t)), detail: found.length ? 'on screen' : 'not on screen', boxes: found.map((e) => e.box) });
  }
  const review = [];
  if (look.faces) {
    if (texts.some((e) => e.faces)) {
      add('type', texts.filter((e) => (e.faces ?? []).some((f) => !look.faces.includes(f))), `drawn in another face than ${look.faces.join(', ')}`, `every text is in ${look.faces.join(', ')}`);
    } else if (texts.length) review.push('type: not measured, the extension cannot read the faces text is drawn in');
  }
  return { checks, review };
}

/** Draws a frame round each box on a copy of the picture. `ratio` is the picture's pixels to one of the screen's. */
export function markPicture(png, boxes, ratio, file) {
  const out = new PNG({ width: png.width, height: png.height });
  png.data.copy(out.data);
  const dot = (x, y) => {
    if (x < 0 || y < 0 || x >= out.width || y >= out.height) return;
    const i = (y * out.width + x) * 4;
    [out.data[i], out.data[i + 1], out.data[i + 2], out.data[i + 3]] = [230, 0, 120, 255];
  };
  const clamp = (v, most) => Math.max(0, Math.min(most - 1, Math.round(v)));
  for (const b of boxes) {
    const [x0, y0] = [clamp(b.x * ratio - 3, out.width), clamp(b.y * ratio - 3, out.height)];
    const [x1, y1] = [clamp((b.x + b.width) * ratio + 3, out.width), clamp((b.y + b.height) * ratio + 3, out.height)];
    for (let t = 0; t < 3; t += 1) {
      for (let x = x0; x <= x1; x += 1) { dot(x, y0 + t); dot(x, y1 - t); }
      for (let y = y0; y <= y1; y += 1) { dot(x0 + t, y); dot(x1 - t, y); }
    }
  }
  fs.writeFileSync(file, PNG.sync.write(out));
}

/** A smaller copy for a page, at most 960 px wide, each pixel the mean of those it stands for. */
export function smallPicture(png, file, most = 960) {
  const by = Math.ceil(png.width / most);
  const [w, h] = [Math.floor(png.width / by), Math.floor(png.height / by)];
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let c = 0; c < 4; c += 1) {
    let sum = 0;
    for (let dy = 0; dy < by; dy += 1) for (let dx = 0; dx < by; dx += 1) sum += png.data[((y * by + dy) * png.width + x * by + dx) * 4 + c];
    out.data[(y * w + x) * 4 + c] = Math.round(sum / (by * by));
  }
  fs.writeFileSync(file, PNG.sync.write(out));
}
