// Shoplist's extension. It says what Shoplist has: its screens, its flows, and how to tell which state each is in.
// Everything else (the browser, the input, the pictures, the judging) is the web kit's and the core's.

import { webExtension } from '@oroi-games-studios/proofbook/kit-web';

const THREE = [{ name: 'Milk', done: false }, { name: 'Bread', done: true }, { name: 'Coffee', done: false }];
const keep = (items) => async (page) => {
  await page.evaluate((x) => localStorage.setItem('items', JSON.stringify(x)), items);
  await page.reload();
};
const names = (page) => page.locator('#list label').allTextContents();

const states = {
  empty: { set: keep([]), holds: async (page) => (await names(page)).length === 0 && page.locator('#empty').isVisible() },
  'three-things': { set: keep(THREE), holds: async (page) => (await names(page)).join() === 'Milk,Bread,Coffee' },
  'milk-listed': async (page) => (await names(page)).includes('Milk'),
  // The browser ticks a box by itself, whether or not the app took any notice. The line through the word is the app's.
  'milk-ticked': (page) => page.evaluate(() => {
    const label = [...document.querySelectorAll('#list label')].find((l) => l.textContent === 'Milk');
    return Boolean(label?.control.checked) && getComputedStyle(label).textDecorationLine === 'line-through';
  }),
  'an-empty-line': async (page) => (await names(page)).some((n) => !n.trim()),
};

const add = (name) => [
  { step: `Types ${name}`, do: { fill: [{ label: 'What do you need?' }, name] } },
  { step: `Adds ${name}`, do: { click: { role: 'button', name: 'Add' } }, see: 'milk-listed' },
];

export default webExtension({
  name: 'shoplist-web',
  version: '1.0.0',
  app: { dir: 'app' },
  planted: 'proof/planted',
  settings: { language: ['en', 'fr'], scheme: ['light', 'dark'] },
  subjects: {
    'screen:list': { path: '/', states, random: { words: ['milk', 'a very long thing to buy that needs more than one line'] }, sources: ['app'] },

    'flow:add-and-keep': {
      path: '/', states, sources: ['app'],
      script: [...add('Milk'), { step: 'Closes the app and opens it again', do: { reload: true }, see: 'milk-listed' }],
    },

    // A take-back is proved by using what was put back, not only by seeing it there.
    'flow:remove-and-put-back': {
      path: '/', states, sources: ['app'],
      script: [
        ...add('Milk'),
        { step: 'Removes it', do: { click: { role: 'button', name: 'Remove Milk' } }, see: 'empty' },
        { step: 'Puts it back', do: { click: { role: 'button', name: 'Put it back' } }, see: 'milk-listed' },
        { step: 'Ticks it', do: { click: { role: 'checkbox', name: 'Milk' } }, see: 'milk-ticked' },
      ],
    },

    // Test subjects: faults planted to show that the checks find them. No sweep (screen:*) reaches them.
    'screen:planted-faults': { path: '/__planted/faults.html', test: true },
    'screen:planted-error': { path: '/__planted/error.html', test: true, random: true },
    'flow:planted-forgets': {
      path: '/__planted/forgets.html', test: true,
      states: { 'milk-listed': async (page) => page.getByText('Milk', { exact: true }).isVisible() },
      script: [{ step: 'Adds milk', do: { click: 'button' }, see: 'milk-listed' }, { step: 'Opens it again', do: { reload: true }, see: 'milk-listed' }],
    },
  },
});
