// The pages as a site: `export default defineSite()` in an astro.config.mjs beside the pages is all a repository writes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import remarkFeatures from './remark-features.mjs';
import { resultsRoute } from './results-route.mjs';
import { canvasRoute } from './canvas-route.mjs';
import { REPO_ROOT, SITE_CONFIG, contentIdForPath, groupingOf, loadRepo, settingsOf, tokensCss } from '../docs/lib.mjs';
import { resultsSource } from '../docs/s3.mjs';
import { testPagePath } from '../docs/tests.mjs';

// The sidebar is built from the folders and each page's front matter, so a new product, part, module, audience,
// strategy area or page needs no change here. What is one team's (its names, its groups, its sections, its colours)
// is read from site.config.json.
const ROOT = REPO_ROOT;
const HERE = pathToFileURL(`${ROOT}/`);
const repo = loadRepo(ROOT);
const S = settingsOf(SITE_CONFIG);
const P = S.P;
const products = repo.products.filter((a) => a.path);
const slug = (page) => ({ slug: contentIdForPath(page.path) });

// A page with generated test pages (unit tests, …) is a group: the page, then its test pages.
const testPages = (page) => Object.keys(S.TEST_KINDS).map((kind) => testPagePath(page.path, kind, S.TEST_KINDS))
  .filter((rel) => fs.existsSync(new URL(rel, HERE)));
const pageItem = (page) => {
  const tests = testPages(page);
  return tests.length ? { label: page.data.title, collapsed: true, items: [slug(page), ...tests.map((rel) => ({ slug: contentIdForPath(rel) }))] } : slug(page);
};

// A product's overview and its pages, each part in a group of its own under the part's title, and its modules under
// "Modules". A game lists its features under the five aspects, and a product that names sections under those.
function productItems(a) {
  const parts = a.parts.filter((p) => p.path);
  const modules = repo.features.filter((f) => f.product === a.id && f.kind === 'module');
  const tested = repo.features.some((f) => f.product === a.id && testPages(f).length);
  if (!parts.length && !modules.length && !tested && !groupingOf(a)) return [{ autogenerate: { directory: `${P.dir}/${a.id}` } }];
  const of = (part) => repo.features.filter((f) => f.product === a.id && f.kind === 'feature' && f.part === part);
  const features = (part) => {
    const grouping = groupingOf(a, part && parts.find((p) => p.id === part));
    if (!grouping) return of(part).map(pageItem);
    return Object.entries(grouping.titles)
      .map(([x, label]) => ({ label, collapsed: true, items: of(part).filter((f) => f.data[grouping.field] === x).map(pageItem) }))
      .filter((g) => g.items.length);
  };
  return [
    slug(a),
    ...features(null),
    ...parts.map((p) => ({ label: p.data.title, collapsed: true, items: [slug(p), ...features(p.id)] })),
    ...(modules.length ? [{ label: 'Modules', collapsed: true, items: modules.map(pageItem) }] : []),
  ];
}
const productGroup = (group) => products
  .filter((a) => S.groupOf(a) === group)
  .map((a) => ({ label: a.data.title, collapsed: true, items: productItems(a) }));

// Who the site serves: by audience where the pages name audiences, each opening on its overview, then its people and
// its capabilities; otherwise the people and the capabilities.
const audiences = repo.audiences.filter((a) => a.path);
const overviewOf = (dir) => {
  const file = new URL(`./${dir}/README.md`, HERE);
  if (!fs.existsSync(file)) return null;
  const title = /^title:\s*(.+)$/m.exec(fs.readFileSync(file, 'utf8'))?.[1].trim().replace(/^["']|["']$/g, '');
  return { label: title ?? dir, link: `/${dir}/` };
};
const peopleSections = audiences.length
  ? audiences.map((a) => {
    const people = repo.people.filter((p) => p.data.audience === a.id).sort((x, y) => Number(!x.data.personas) - Number(!y.data.personas));
    const capabilities = repo.features.filter((f) => f.kind === 'capability' && f.data.audience === a.id);
    return {
      label: a.data.title,
      items: [
        { label: 'Overview', slug: contentIdForPath(a.path) },
        ...people.map(slug),
        ...(capabilities.length ? [{ label: 'What they do', collapsed: true, items: capabilities.map(slug) }] : []),
      ],
    };
  })
  : [{
    label: 'What people do',
    items: [
      { label: 'People', collapsed: true, items: [{ autogenerate: { directory: 'people' } }] },
      ...(fs.existsSync(path.join(ROOT, 'capabilities')) ? [{ label: 'Capabilities', collapsed: true, items: [{ autogenerate: { directory: 'capabilities' } }] }] : []),
    ],
  }];

// The marketing strategy: the areas that feed every product, then each product's area under its product's group.
const areas = repo.areas.filter((x) => x.path);
const areaItem = (x) => ({ label: x.data.title, collapsed: true, items: [{ autogenerate: { directory: `strategy/${x.id}` } }] });
const strategySection = S.strategy && areas.length ? [{
  label: 'Marketing strategy',
  items: [
    { label: 'The strategy', link: '/strategy/' },
    {
      label: 'Studio-wide',
      items: SITE_CONFIG.studioWideAreas.map((id) => areas.find((x) => x.id === id)).filter(Boolean).map(areaItem),
    },
    ...S.SOLD_GROUPS.map((g) => ({
      label: S.GROUP_TITLES[g],
      items: areas.filter((x) => !SITE_CONFIG.studioWideAreas.includes(x.id) && S.groupOf(products.find((a) => a.id === x.id) ?? { data: {} }) === g).map(areaItem),
    })).filter((g) => g.items.length),
  ],
}] : [];

// The repository's own brand/tokens.json, or the plain one this package holds.
const own = new URL('./brand/tokens.json', HERE);
const tokensFile = fs.existsSync(own) ? own : new URL('./tokens.json', import.meta.url);
// Every folder of the site is under a section: those site.config.json names, then any other, titled by its overview.
const placed = ['people', 'capabilities', P.dir, 'strategy', ...S.AUDIENCES];
const named = SITE_CONFIG.sidebar.sections ?? [];
const sections = [...named, ...S.SITE_ROOTS
  .filter((dir) => !dir.endsWith('.md') && !placed.includes(dir) && !named.some((x) => x.dir === dir) && fs.existsSync(path.join(ROOT, dir)))
  .map((dir) => ({ dir, label: overviewOf(dir)?.label ?? dir }))];

const tokens = JSON.parse(fs.readFileSync(tokensFile, 'utf8'));
// Diagrams are drawn in the brand's colours, named in site.config.json and read from the tokens.
const colours = Object.entries(SITE_CONFIG.mermaid ?? {}).map(([variable, name]) => `${variable}: '${tokens.color?.[name] ?? name}'`).join(', ');
const mermaid = `import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
mermaid.initialize({ startOnLoad: true, theme: 'base', themeVariables: {
  fontFamily: ${JSON.stringify(tokens.font?.body ?? 'sans-serif')}, fontSize: '15px'${colours ? `, ${colours}` : ''} } });`;

/** Copies the newest run of each suite into a built site, so that a site with no server shows the states too. */
const withResults = {
  name: 'proofbook-built-results',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const { dir: from } = resultsSource(ROOT);
      if (!from || !fs.existsSync(path.join(from, 'latest.json'))) return;
      const to = path.join(fileURLToPath(dir), 'results');
      const { suites } = JSON.parse(fs.readFileSync(path.join(from, 'latest.json'), 'utf8'));
      // An entry carried over from an earlier run keeps its pictures there.
      const runs = new Set(Object.values(suites));
      for (const run of [...runs]) for (const { file } of JSON.parse(fs.readFileSync(path.join(from, run, 'run.json'), 'utf8')).reports) {
        for (const t of JSON.parse(fs.readFileSync(path.join(from, run, file), 'utf8')).tests) if (t.from?.run) runs.add(t.from.run);
      }
      for (const run of runs) fs.cpSync(path.join(from, run), path.join(to, run), { recursive: true });
      fs.cpSync(path.join(from, 'latest.json'), path.join(to, 'latest.json'));
    },
  },
};

/** /requirements.json: what a page matches the newest runs against, in the browser. */
const requirementsRoute = {
  name: 'proofbook-requirements',
  hooks: { 'astro:config:setup': ({ injectRoute }) => injectRoute({ pattern: '/requirements.json', entrypoint: fileURLToPath(new URL('./requirements.json.js', import.meta.url)) }) },
};

/**
 * The site of the pages. Starlight's plugins are written in TypeScript, which Node does not read inside a package, so
 * the astro.config.mjs beside the pages imports them and passes them in. `results: true` puts the newest results and their pictures into the built site: leave it out
 * where the site is public and the product is not.
 */
export function defineSite({ topics: starlightSidebarTopics, plugins = [], results = false } = {}) {
  if (!starlightSidebarTopics) throw new Error("defineSite: pass the sidebar's plugin, as template-site/astro.config.mjs does: { topics: starlightSidebarTopics }");
  const tokensOut = path.join(ROOT, '.astro', 'proofbook-tokens.css');
  fs.mkdirSync(path.dirname(tokensOut), { recursive: true });
  fs.writeFileSync(tokensOut, tokensCss(tokens, S.prefix));
  // The site's own stylesheet, src/styles/site.css, or the plain one this package holds, its classes given the prefix.
  const cssOwn = path.join(ROOT, 'src', 'styles', 'site.css');
  const cssOut = path.join(ROOT, '.astro', 'proofbook-site.css');
  if (!fs.existsSync(cssOwn)) fs.writeFileSync(cssOut, fs.readFileSync(new URL('./site.css', import.meta.url), 'utf8').replaceAll('proofbook-', `${S.prefix}-`));
  return defineConfig({
  // mockups/ is served at the site's root: mockups/<product>/x.html is /<product>/x.html.
  ...(fs.existsSync(path.join(ROOT, 'mockups')) ? { publicDir: './mockups' } : {}),
  markdown: { remarkPlugins: [remarkFeatures] },
  integrations: [
    // /results/ on the dev server: the runs pages read their states from (validation/source.json).
    resultsRoute(ROOT),
    requirementsRoute,
    // /canvas/: the same pages laid out as cards on boards.
    canvasRoute(ROOT),
    ...(results ? [withResults] : []),
    starlight({
      // The site's own name and what it lists come from site.config.json.
      title: SITE_CONFIG.title,
      description: SITE_CONFIG.description,
      components: { Footer: fileURLToPath(new URL('./Footer.astro', import.meta.url)) },
      customCss: [fs.existsSync(cssOwn) ? cssOwn : cssOut, tokensOut],
      head: [
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
        ...(SITE_CONFIG.fonts ? [{ tag: 'link', attrs: { rel: 'stylesheet', href: SITE_CONFIG.fonts } }] : []),
        { tag: 'meta', attrs: { name: 'proofbook-prefix', content: S.prefix } },
        { tag: 'script', attrs: { type: 'module' }, content: mermaid },
      ],
      plugins: [
        // Each section of the site (structure.md) is a topic: a tab at the top of the sidebar, with a sidebar of its own
        // beneath it, so a reader sees one section at a time. A page no sidebar lists still opens under its section.
        starlightSidebarTopics(
          [
            {
              id: 'start', label: 'Start here', icon: 'open-book', link: '/',
              items: [
                { label: SITE_CONFIG.sidebar.home, link: '/' },
                ...(fs.existsSync(path.join(ROOT, 'structure.md')) ? [{ label: 'How this site is organised', link: '/structure/' }] : []),
                ...(fs.existsSync(path.join(ROOT, 'glossary.md')) ? [{ label: 'Glossary', link: '/glossary/' }] : []),
              ],
            },
            {
              id: 'people', label: 'What people do', icon: 'heart', link: '/people/',
              items: audiences.length
                ? [...[overviewOf('people'), overviewOf('capabilities')].filter(Boolean), ...peopleSections]
                : peopleSections[0].items.map(({ collapsed, ...x }) => x),
            },
            // Every page has a way to the canvas. It is a page of its own, so it has no sidebar beneath it.
            { label: 'The canvas', icon: 'seti:image', link: '/canvas/' },
            // The groups that are sold, a heading each; then the others.
            {
              id: 'products', label: P.title, icon: 'puzzle', link: `/${P.dir}/`,
              items: [
                { label: `All ${P.many}`, link: `/${P.dir}/` },
                ...S.SOLD_GROUPS.filter((g) => productGroup(g).length).map((g) => ({ label: S.GROUP_TITLES[g], items: productGroup(g) })),
                ...S.GROUPS.filter((g) => !S.SOLD_GROUPS.includes(g) && productGroup(g).length)
                  .map((g) => ({ label: S.GROUP_TITLES[g], collapsed: true, items: productGroup(g) })),
              ],
            },
            ...strategySection.map((x) => ({ id: 'strategy', label: x.label, icon: 'rocket', link: '/strategy/', items: x.items })),
            ...sections.map((x) => ({
              id: x.dir, label: x.label, icon: x.icon ?? 'document', link: `/${x.dir}/`, items: [{ autogenerate: { directory: x.dir } }],
            })),
          ],
          {
            topics: {
              people: ['/people/**', '/capabilities/**'],
              products: [`/${P.dir}/**`],
              ...(strategySection.length ? { strategy: ['/strategy/**'] } : {}),
              ...Object.fromEntries(sections.map((x) => [x.dir, [`/${x.dir}/**`]])),
            },
          },
        ),
        ...plugins,
      ],
    }),
  ],
});
}
