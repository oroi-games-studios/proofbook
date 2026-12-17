// What the web kit reads from a page. Each function but readFaces runs in the browser, so it uses nothing from outside.

/** Everything that makes up the page's state: what it shows, what is typed into it, and what it keeps. */
export function readWhole() {
  const fields = [...document.querySelectorAll('input, textarea, select')].map((e) => [e.value, e.checked ?? null]);
  const kept = (s) => Object.keys(s).sort().map((k) => [k, s.getItem(k)]);
  return JSON.stringify([location.pathname + location.search + location.hash, document.body.innerHTML, fields, kept(localStorage), kept(sessionStorage)]);
}

/** The inputs a person could give now: each control that is on the page, shown and enabled. */
export function readOffered(words) {
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.pointerEvents !== 'none' && !e.closest('[inert]');
  };
  const path = (e) => {
    const parts = [];
    for (let n = e; n && n !== document.documentElement; n = n.parentElement) {
      if (n.id) { parts.unshift(`#${CSS.escape(n.id)}`); return parts.join(' > '); }
      parts.unshift(`${n.tagName.toLowerCase()}:nth-child(${[...n.parentElement.children].indexOf(n) + 1})`);
    }
    return `html > ${parts.join(' > ')}`;
  };
  const inputs = [];
  for (const e of document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"]')) {
    if (!shown(e) || e.disabled || e.getAttribute('aria-disabled') === 'true') continue;
    const tag = e.tagName.toLowerCase();
    if (tag === 'a' && (e.origin !== location.origin || e.target === '_blank' || e.hasAttribute('download'))) continue;
    if (tag === 'select') for (const o of e.options) inputs.push({ select: [path(e), o.value] });
    else if (tag === 'textarea' || (tag === 'input' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'date', 'time', 'number'].includes(e.type))) for (const w of [...words, '']) inputs.push({ fill: [path(e), w] });
    else if (tag !== 'input' || ['checkbox', 'radio', 'button', 'submit', 'reset'].includes(e.type)) inputs.push({ click: path(e) });
  }
  return inputs;
}

/** Each piece of text, control and image that is drawn, with its box. Marks the text, for readFaces. */
export function readLayout() {
  const elements = [];
  const CONTROL = 'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"]';
  const ids = new Map();
  const idOf = (e) => { if (!ids.has(e)) ids.set(e, `e${ids.size + 1}`); return ids.get(e); };
  const box = (r) => ({ x: r.left, y: r.top, width: r.width, height: r.height });
  const drawn = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
  const root = document.scrollingElement;
  // The box an element is seen through, and the ways a person can scroll to the rest of it.
  const seen = (e) => {
    const view = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    const scroll = new Set();
    let cut = null;
    for (let n = e; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.position === 'fixed') return { view, scroll: [...scroll], cut, fixed: true };
      const r = n.getBoundingClientRect();
      for (const [axis, value, size, inner, a, b] of [['x', s.overflowX, n.scrollWidth, n.clientWidth, 'left', 'right'], ['y', s.overflowY, n.scrollHeight, n.clientHeight, 'top', 'bottom']]) {
        if (value === 'visible') continue;
        if (['auto', 'scroll'].includes(value) && size > inner + 1) scroll.add(axis);
        else if (['hidden', 'clip'].includes(value)) cut ??= n;
        view[a] = Math.max(view[a], r[a]);
        view[b] = Math.min(view[b], r[b]);
      }
    }
    if (root.scrollHeight > innerHeight + 1) scroll.add('y');
    return { view, scroll: [...scroll], cut };
  };
  const hiddenFromSight = (r) => r.width <= 1 || r.height <= 1; // text kept for screen readers alone
  for (const e of document.body.querySelectorAll('*')) {
    if (!drawn(e) || ['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT'].includes(e.tagName)) continue;
    const own = e.getBoundingClientRect();
    if (hiddenFromSight(own)) continue;
    const { view, scroll } = seen(e);
    const within = e.closest(CONTROL);
    const base = { name: e.getAttribute('data-testid') || e.id || undefined, role: e.getAttribute('role') || undefined, scroll };
    if (own.right <= view.left || own.left >= view.right || own.bottom <= view.top || own.top >= view.bottom) {
      if (scroll.length) continue; // scrolled out of its own box, not lost
    }
    if (e.matches(CONTROL)) elements.push({ ...base, id: idOf(e), kind: 'control', text: e.value && e.tagName !== 'BUTTON' ? (['checkbox', 'radio'].includes(e.type) ? undefined : e.value) : e.placeholder || undefined, box: box(own) });
    if (e.tagName === 'IMG') {
      const fit = getComputedStyle(e).objectFit;
      elements.push({ ...base, id: idOf(e), kind: 'image', box: box(own), ...(fit === 'fill' && e.naturalWidth ? { natural: { width: e.naturalWidth, height: e.naturalHeight } } : {}) });
    }
    const texts = [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!texts.length) continue;
    const range = document.createRange();
    range.setStartBefore(texts[0]);
    range.setEndAfter(texts.at(-1));
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const id = e === within ? `${idOf(e)}-text` : idOf(e);
    e.setAttribute('data-proofbook-text', id);
    // Cut off: drawn past an edge that hides it, with no way to scroll to the rest.
    const clipped = (!scroll.includes('x') && (r.left < view.left - 1 || r.right > view.right + 1)) || (!scroll.includes('y') && (r.top < view.top - 2 || r.bottom > view.bottom + 2));
    elements.push({
      ...base, id, kind: 'text', text: texts.map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim(), size: parseFloat(getComputedStyle(e).fontSize), clipped, box: box(r),
      ...(within ? { in: idOf(within) } : {}),
    });
  }
  return { elements };
}

/** The faces each marked text was really drawn in, as the browser chose them, letter by letter. Takes the marks off. */
export async function readFaces(page, context) {
  const faces = new Map();
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-proofbook-text]' });
    for (const nodeId of nodeIds) {
      const { attributes } = await cdp.send('DOM.getAttributes', { nodeId });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      faces.set(attributes[attributes.indexOf('data-proofbook-text') + 1], fonts.map((f) => f.familyName));
    }
  } finally {
    await cdp.detach();
    await page.evaluate(() => document.querySelectorAll('[data-proofbook-text]').forEach((e) => e.removeAttribute('data-proofbook-text')));
  }
  return faces;
}
