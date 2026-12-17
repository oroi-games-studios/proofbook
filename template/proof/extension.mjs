// This product's extension: what it can show and play, and how to tell which state it is in.
// A web product starts from the web kit, as here. For anything else, see docs/extensions/any-language.md.

import { webExtension } from '@oroi-games-studios/proofbook/kit-web';

export default webExtension({
  name: 'my-product-web',
  version: '0.1.0',
  app: { dir: 'app' }, // or { command: ['npm', 'run', 'dev'], url: 'http://localhost:5173' }
  planted: 'proof/planted',
  subjects: {
    'screen:home': {
      path: '/',
      sources: ['app'],
      states: {
        greeted: { set: async () => {}, holds: async (page) => page.getByRole('heading', { name: 'Hello' }).isVisible() },
      },
    },
    // A page with a fault planted in it, to show that the checks find it.
    'screen:planted-cut-off': { path: '/__planted/cut-off.html', test: true },
  },
});
