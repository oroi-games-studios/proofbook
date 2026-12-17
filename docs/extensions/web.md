# The web kit

For anything that runs in a browser. The kit serves your app, drives Chromium with
[Playwright](https://playwright.dev), holds the clock still, sends the input, takes the picture and reads the layout
and the fonts. You say what your product has.

```bash
npm install --save-dev github:oroi-games-studios/proofbook playwright
npx playwright install chromium
```

The [shoplist example](../../examples/shoplist/proof/extension.mjs) is a whole extension.

## The shape of it

```js
import { webExtension } from '@oroi-games-studios/proofbook/kit-web';

export default webExtension({
  name: 'shoplist-web',
  version: '1.0.0',
  app: { dir: 'dist' },
  planted: 'proof/planted',
  settings: { language: ['en', 'fr'], scheme: ['light', 'dark'] },
  prepare: async ({ page, settings, url }) => {},
  allow: [],
  subjects: {
    'screen:list': { path: '/', states: {}, sources: ['src'] },
  },
});
```

| Field | What it is |
|---|---|
| `app` | `{ dir }`: a folder of built files. `{ command, url, cwd }`: a server to start, and where it answers. `{ url }`: one that already runs |
| `planted` | A folder of pages with planted faults, served at `/__planted/`. Only with `app.dir` |
| `settings` | What a request may set on any subject. `language` and `scheme` are handled for you. Any other is yours, in `prepare` |
| `prepare` | Runs before a subject opens: sign in, put data in place, stand in for a service |
| `allow` | Addresses outside your app that a page may reach |
| `subjects` | By `<kind>:<name>` |

A built app (`dir`) is steadier than a development server, which may rewrite pages and reload them. Prefer it.

## A subject

```js
export const subjects = {
  'flow:add-and-keep': {
    path: '/',
    sources: ['src'],
    states: {
      empty: { set: async (page) => {}, holds: async (page) => page.getByText('Nothing to buy').isVisible() },
      'milk-listed': async (page) => (await page.locator('li').allTextContents()).includes('Milk'),
    },
    script: [
      { step: 'Types milk', do: { fill: [{ label: 'What do you need?' }, 'Milk'] } },
      { step: 'Adds it', do: { click: { role: 'button', name: 'Add' } }, see: 'milk-listed' },
      { step: 'Closes the app and opens it', do: { reload: true }, see: 'milk-listed' },
    ],
    random: { words: ['milk', 'a very long thing to buy'] },
  },
};
```

| Field | What it is |
|---|---|
| `path` | Where it opens |
| `states` | Each a `holds` alone, or `{ set, holds }` where a picture may open on it. Both are given Playwright's `page` |
| `script` | The steps of a flow. Gives the subject the `script` driver |
| `random` | `true`, or the words to type. Gives it the `random` driver |
| `outcome` | `async (page) => …`, giving `'win'`, `'lose'`, `'complete'` or `null`, for a browser game |
| `settings`, `sources`, `group`, `test`, `captures` | As in [the protocol](../protocol.md#subjects) |

The kit has no `solver`, since a web page cannot be copied half way through. If your game's rules run without the
browser, give them [an extension of their own](any-language.md) with a solver, under subject names of its own.

### `holds` is asked after every input

So it must not wait, and must not fail. Use `count()`, `isVisible()` and `allTextContents()`, which answer at once.
`textContent()` on something that is not there waits, then throws. So does a locator that matches two things. For
anything longer than a line, `page.evaluate` is the safest.

## The inputs

| Input | What it does |
|---|---|
| `{ click: target }` | Presses it |
| `{ fill: [target, text] }` | Types in it, replacing what was there |
| `{ select: [target, value] }` | Chooses from a list |
| `{ press: 'Enter' }` | Presses a key |
| `{ goto: '/about' }` | Opens an address in the app |
| `{ reload: true }` | Opens the page afresh. What the browser keeps is kept |
| `{ wait: 3000 }` | Moves the product's clock on by that many milliseconds, at once |

A target is `{ role, name }`, `{ label }`, `{ text }`, `{ testId }`, or a selector. Prefer the first two. They find
what a person finds, and a button nobody can name fails your flow, as it should.

A target that is not there within two seconds, or that matches two things, fails the step.

## What is held still

| What | How |
|---|---|
| The clock | It starts on 15 January 2030 at 10:00 UTC, and moves half a second after each input. A timer fires when the clock gets there, never by waiting |
| `Math.random`, `crypto.randomUUID` | Follow from the seed |
| Motion | `prefers-reduced-motion` is on, and animations are finished before a picture |
| The network | Only your app's own address answers. A request to any other fails the run, and names it |
| Storage | Each session has a new browser profile |
| Service workers | Blocked |

Anything the page throws or logs as an error fails the run.

## Standing in for a service

```js
prepare: async ({ page, settings }) => {
  await page.route('https://api.example.com/prices', (route) => route.fulfill({ json: { milk: 2.1 } }));
},
```

A stand-in shows how your app behaves when the service behaves. Add one that fails, under a setting of its own, and
ask for a picture of what the person then sees:

```js
settings: { prices: ['up', 'down'] },
prepare: async ({ page, settings }) => {
  await page.route('https://api.example.com/prices', (route) => (
    settings.prices === 'down' ? route.fulfill({ status: 404 }) : route.fulfill({ json: { milk: 2.1 } })));
},
```

A browser logs an answer of 400 or more as an error of the page, and an error fails the run. So where your app is meant
to cope, have the stand-in answer in the body instead, or cut the request off with `route.abort()`.

## Signing in

Put a session in place with `prepare` (`context.addCookies(…)`, or a test account on a local server). Never write a
real password in an extension. Walk the sign-in itself in one flow of its own.

## The browser it uses

When Chromium says that it was unable to draw a picture, the kit asks up to three times more. It retries nothing else.

Chromium, as Playwright installs it. To use one already on the machine, set `PROOFBOOK_BROWSER=chrome` or `msedge`. The
fonts a machine has decide what text looks like, so make the pictures you keep on one kind of machine, and name the
font each one uses under [`faces`](../asking-for-pictures.md#your-look).
