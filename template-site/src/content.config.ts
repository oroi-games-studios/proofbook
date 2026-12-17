// The site's pages are the Markdown beside it. README.md is a folder's first page.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { SITE_ROOTS, contentIdForPath } from '@oroi-games-studios/proofbook/docs';

const pattern = SITE_ROOTS.map((entry: string) => (entry.endsWith('.md') ? entry : `${entry}/**/*.md`));

export const collections = {
  docs: defineCollection({
    loader: glob({ base: '.', pattern, generateId: ({ entry }) => contentIdForPath(entry) }),
    schema: docsSchema(),
  }),
};
