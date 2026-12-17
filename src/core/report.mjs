// One page for a person to read: each request, its result, the pictures, and what is left for them to judge.
import fs from 'node:fs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function writeHtmlReport(file, meta, made) {
  const card = ({ request, result }) => {
    const captures = result.results.flatMap((r) => r.captures ?? []);
    const shots = captures.map((c) => {
      const pick = (end) => c.files.find((f) => f.file.endsWith(end))?.file;
      const shown = pick('.marked.png') ?? pick('.small.png');
      const full = c.files[0]?.file;
      return `<figure>${shown ? `<a href="artifacts/${request.id}/${esc(full)}"><img src="artifacts/${request.id}/${esc(shown)}" alt="${esc(`${request.show} (${c.screen})`)}"></a>` : ''}<figcaption>${esc(c.subject)}, ${esc(c.screen)}<ul>${c.checks.map((k) => `<li class="${k.pass ? 'pass' : 'fail'}">${esc(k.rule)}: ${esc(k.detail)}</li>`).join('')}${c.review.map((r) => `<li class="review">for you to judge: ${esc(r)}</li>`).join('')}</ul></figcaption></figure>`;
    }).join('');
    const failed = result.results.filter((r) => !r.pass && r.inputs);
    const runs = failed.map((r) => `<p>${esc(r.subject)}: ${esc(r.detail)}. Play it again: <code>proofbook replay ${esc(meta.run)} ${request.id}${request.subject.includes('*') ? ` ${esc(r.subject)}` : ''}</code></p>${r.picture ? `<img src="artifacts/${request.id}/${esc(r.picture)}" alt="The screen as it failed">` : ''}`).join('');
    return `<section><h2 class="${result.pass ? 'pass' : 'fail'}">${request.id}: ${result.pass ? 'pass' : 'fail'}</h2><p>${esc(request.show)}</p><p>${esc(result.detail)}</p>${runs}<div class="shots">${shots}</div></section>`;
  };
  fs.writeFileSync(file, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(meta.product)} ${esc(meta.version ?? '')}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:70rem;margin:2rem auto;padding:0 1rem;color:#1c1c1c}section{border-top:1px solid #ccc;padding:1rem 0}h2{font-size:1.1rem}.pass{color:#1d6b35}.fail{color:#a3201a}.review{color:#6b5300}.shots{display:flex;flex-wrap:wrap;gap:1rem}figure{margin:0;max-width:30rem}img{max-width:100%;border:1px solid #ccc}ul{padding-left:1.2rem;font-size:.85rem}</style>
<h1>${esc(meta.product)} ${esc(meta.version ?? '')}</h1><p>${esc(meta.date)}, commit ${esc(meta.commit?.slice(0, 10) ?? 'unknown')}${meta.dirty ? ', with uncommitted changes' : ''}</p>${made.map(card).join('')}</html>\n`);
}
